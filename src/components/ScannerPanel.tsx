"use client";

import { useRef, useState } from "react";
import {
  Camera,
  Mic,
  Square,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Info,
} from "lucide-react";
import {
  ArtifactSlotSchema,
  ArtifactStatKeySchema,
  type ArtifactSlot,
  type ArtifactStatKey,
} from "@/lib/schemas/good-firestore";
import type {
  HitlArtifactDraft,
  HitlCharacterDraft,
  HitlExtractionDraft,
  HitlMaterialDraft,
  HitlWeaponDraft,
} from "@/lib/schemas/api";
import {
  ARTIFACT_MAX_LEVEL_BY_RARITY,
  SLOT_LABELS_PT,
  STAT_LABELS_PT,
  minAscensionForLevel,
} from "@/lib/shared/good-key";
import type { DirtyStateDocs, FullAccountState } from "@/lib/shared/account-state";
import { apiFetch } from "@/lib/client/api-client";
import {
  fileToBase64,
  preprocessScreenshotFile,
  type ProcessedImageResult,
} from "@/lib/client/image-preprocess";
import type { ClientAccountPayload } from "@/lib/client/types";
import { CatalogPicker } from "./CatalogPicker";
import { GameIcon } from "./GameIcon";

interface ScannerPanelProps {
  rawState: FullAccountState;
  canAccessAccount: boolean;
  onPersistState: (
    nextState: FullAccountState,
    dirtyDocs: DirtyStateDocs
  ) => Promise<ClientAccountPayload>;
}

interface AudioAttachment {
  fileName: string;
  mimeType:
    | "audio/webm"
    | "audio/mp3"
    | "audio/mpeg"
    | "audio/wav"
    | "audio/ogg"
    | "audio/mp4"
    | "audio/m4a"
    | "audio/aac";
  base64: string;
  previewUrl: string;
}

export function ScannerPanel({
  rawState,
  canAccessAccount,
  onPersistState,
}: ScannerPanelProps) {
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const [images, setImages] = useState<ProcessedImageResult[]>([]);
  const [selectedPreviewIdx, setSelectedPreviewIdx] = useState(0);
  const [audio, setAudio] = useState<AudioAttachment | null>(null);
  const [recording, setRecording] = useState(false);
  const [notes, setNotes] = useState("");

  const [extracting, setExtracting] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<HitlExtractionDraft | null>(null);

  async function handleSelectImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    const remainingSlots = 5 - images.length;
    if (remainingSlots <= 0) {
      setErrorMsg("Limite de 5 prints por análise atingido.");
      return;
    }

    const picked = Array.from(files).slice(0, remainingSlots);
    try {
      const processed = await Promise.all(
        picked.map((f) => preprocessScreenshotFile(f))
      );
      setImages((prev) => [...prev, ...processed]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao pré-processar imagem."
      );
    } finally {
      if (imgInputRef.current) imgInputRef.current.value = "";
    }
  }

  async function handleAudioFile(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    try {
      const base64 = await fileToBase64(file);
      const mime = (file.type || "audio/mp3") as AudioAttachment["mimeType"];
      setAudio({
        fileName: file.name,
        mimeType: mime,
        base64,
        previewUrl: URL.createObjectURL(file),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao carregar arquivo de áudio."
      );
    } finally {
      if (audioInputRef.current) audioInputRef.current.value = "";
    }
  }

  async function toggleRecording() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const file = new File([blob], "gravacao.webm", { type: "audio/webm" });
        const base64 = await fileToBase64(file);
        setAudio({
          fileName: "gravacao.webm",
          mimeType: "audio/webm",
          base64,
          previewUrl: URL.createObjectURL(blob),
        });
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setErrorMsg(
        "Não foi possível acessar o microfone. Você pode enviar um arquivo de áudio curto ou usar prints/texto."
      );
    }
  }

  async function handleExtract() {
    setErrorMsg(null);
    setSuccessMsg(null);
    setExtracting(true);
    try {
      const res = await apiFetch<{ ok: boolean; draft: HitlExtractionDraft }>(
        "/api/intake/extract",
        {
          method: "POST",
          body: JSON.stringify({
            images: images.map((img) => ({
              base64: img.base64,
              mimeType: img.mimeType,
              fileName: img.fileName,
            })),
            audio: audio
              ? {
                  base64: audio.base64,
                  mimeType: audio.mimeType,
                  fileName: audio.fileName,
                }
              : undefined,
            notes: notes.trim() || undefined,
            currentState: rawState,
          }),
        }
      );
      setDraft(res.draft);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Falha ao analisar anexos com o Gemini."
      );
    } finally {
      setExtracting(false);
    }
  }

  function updateCharDraft(idx: number, patch: Partial<HitlCharacterDraft>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const characters = [...prev.characters];
      characters[idx] = { ...characters[idx]!, ...patch };
      return { ...prev, characters };
    });
  }

  function updateWeaponDraft(idx: number, patch: Partial<HitlWeaponDraft>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const weapons = [...prev.weapons];
      weapons[idx] = { ...weapons[idx]!, ...patch };
      return { ...prev, weapons };
    });
  }

  function updateArtifactDraft(idx: number, patch: Partial<HitlArtifactDraft>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const artifacts = [...prev.artifacts];
      artifacts[idx] = { ...artifacts[idx]!, ...patch };
      return { ...prev, artifacts };
    });
  }

  function updateMaterialDraft(idx: number, patch: Partial<HitlMaterialDraft>) {
    setDraft((prev) => {
      if (!prev) return prev;
      const materials = [...prev.materials];
      materials[idx] = { ...materials[idx]!, ...patch };
      return { ...prev, materials };
    });
  }

  const hasBlockingIssues = draft
    ? draft.characters.some((c) => c.include && (!c.resolvedKey || c.blockingErrors.length > 0)) ||
      draft.weapons.some((w) => w.include && (!w.resolvedKey || w.blockingErrors.length > 0)) ||
      draft.artifacts.some((a) => a.include && (!a.resolvedSetKey || a.blockingErrors.length > 0)) ||
      draft.materials.some((m) => m.include && (!m.resolvedKey || m.blockingErrors.length > 0))
    : false;

  const selectedCount = draft
    ? draft.characters.filter((c) => c.include).length +
      draft.weapons.filter((w) => w.include).length +
      draft.artifacts.filter((a) => a.include).length +
      draft.materials.filter((m) => m.include).length
    : 0;

  async function handleConfirmAndSave() {
    if (!draft) return;
    if (!canAccessAccount) {
      setErrorMsg(
        "Entre com sua conta Google antes de salvar os itens confirmados no Firestore."
      );
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setCommitting(true);

    try {
      const payload = {
        characters: draft.characters
          .filter((c) => c.include && c.resolvedKey)
          .map((c) => ({
            key: c.resolvedKey!,
            level: c.level,
            ascension: Math.max(
              minAscensionForLevel(c.level, false),
              c.ascension
            ),
            constellation: c.constellation,
            talent: c.talent,
            source: "vision" as const,
          })),
        weapons: draft.weapons
          .filter((w) => w.include && w.resolvedKey)
          .map((w) => ({
            id: w.targetId,
            key: w.resolvedKey!,
            level: w.level,
            ascension: Math.max(
              minAscensionForLevel(w.level, true),
              w.ascension
            ),
            refinement: w.refinement,
            location: w.location,
            lock: w.lock,
            source: "vision" as const,
          })),
        artifacts: draft.artifacts
          .filter((a) => a.include && a.resolvedSetKey)
          .map((a) => ({
            id: a.targetId,
            setKey: a.resolvedSetKey!,
            slotKey: a.slotKey,
            level: Math.min(
              a.level,
              ARTIFACT_MAX_LEVEL_BY_RARITY[a.rarity] ?? 20
            ),
            rarity: a.rarity,
            mainStatKey:
              a.slotKey === "flower"
                ? ("hp" as const)
                : a.slotKey === "plume"
                  ? ("atk" as const)
                  : a.mainStatKey,
            location: a.location,
            lock: a.lock,
            substats: a.substats,
            source: "vision" as const,
          })),
        materials: draft.materials
          .filter((m) => m.include && m.resolvedKey)
          .map((m) => ({
            key: m.resolvedKey!,
            count: m.count,
          })),
        currentState: rawState,
      };

      const res = await apiFetch<{
        ok: boolean;
        committed: {
          characters: number;
          weapons: number;
          artifacts: number;
          materials: number;
        };
        nextState: FullAccountState;
        dirtyDocs: DirtyStateDocs;
      }>("/api/intake/commit", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      await onPersistState(res.nextState, res.dirtyDocs);
      setDraft(null);
      setSuccessMsg(
        `Salvo no Firestore após revisão HITL: ${res.committed.characters} personagem(ns), ${res.committed.weapons} arma(s), ${res.committed.artifacts} artefato(s) e ${res.committed.materials} material(is).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Falha ao gravar itens confirmados no Firestore."
      );
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Sparkles className="h-4 w-4 text-amber-400" />
              Scanner Inteligente Multimodal (Gemini Vision + HITL)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Envie de 1 a 5 prints (PT-BR ou EN), áudio curto ou notas. Nada é
              gravado automaticamente antes da sua conferência explícita.
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-md border border-sky-800/70 bg-sky-950/30 p-3 text-xs text-sky-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
          <div>
            <strong>Dica de precisão:</strong> prefira{" "}
            <strong>telas de detalhe com o nome por extenso</strong> (artefato
            individual, detalhes da arma ou ficha de talentos). Ícones de armas
            mudam visualmente após a 2ª ascensão (<code>_Awaken</code>) e grades
            compactas podem confundir raridade 4★ vs 5★. Capturas 4K são
            redimensionadas no navegador mantendo vírgulas e <code>%</code> nítidos.
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={images.length >= 5}
                onClick={() => imgInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-50"
              >
                <Camera className="h-4 w-4 text-amber-400" />
                Selecionar Prints ({images.length}/5)
              </button>
              <input
                ref={imgInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(e) => handleSelectImages(e.target.files)}
              />

              <button
                type="button"
                onClick={toggleRecording}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold ${
                  recording
                    ? "bg-rose-600 text-white"
                    : "border border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700"
                }`}
              >
                {recording ? (
                  <>
                    <Square className="h-3.5 w-3.5" /> Parar Gravação
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-emerald-400" /> Gravar Áudio
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-200 hover:bg-slate-700"
              >
                Enviar Áudio (.mp3/.wav)
              </button>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => handleAudioFile(e.target.files?.[0])}
              />
            </div>

            {images.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className={`relative rounded border p-1 ${
                      selectedPreviewIdx === i
                        ? "border-amber-500 bg-slate-800"
                        : "border-slate-700 bg-slate-950"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPreviewIdx(i)}
                      className="block text-left"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.previewUrl}
                        alt={img.fileName}
                        className="h-16 w-24 rounded object-cover"
                      />
                      <div className="mt-1 max-w-24 truncate text-[10px] text-slate-300">
                        {img.width}×{img.height} ({img.sizeKB} KB)
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImages((prev) => prev.filter((_, idx) => idx !== i));
                        setSelectedPreviewIdx(0);
                      }}
                      className="absolute -right-1.5 -top-1.5 rounded-full bg-slate-900 p-0.5 text-slate-300 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {audio && (
              <div className="flex items-center justify-between gap-2 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-emerald-300">
                    {audio.fileName}
                  </span>
                  <audio controls src={audio.previewUrl} className="h-7" />
                </div>
                <button
                  type="button"
                  onClick={() => setAudio(null)}
                  className="text-slate-400 hover:text-rose-400"
                >
                  Remover
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Texto livre opcional (ex.: 'Xiangling C4 Nv 80 com A Fisgada R5 Nv 90; 42 Livros da Liberdade dourados')..."
              className="w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />

            <button
              type="button"
              disabled={
                extracting ||
                (images.length === 0 && !audio && notes.trim().length === 0)
              }
              onClick={handleExtract}
              className="w-full rounded-md bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
            >
              {extracting
                ? "Analisando com Gemini Vision..."
                : "Analisar e Preparar Revisão HITL"}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded border border-rose-800 bg-rose-950/60 p-3 text-xs text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mt-3 flex items-center gap-2 rounded border border-emerald-800 bg-emerald-950/50 p-3 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}
      </section>

      {/* PAINEL HITL LADO A LADO */}
      {draft && (
        <section className="rounded-lg border border-amber-700/70 bg-slate-900/90 p-4">
          <div className="flex flex-col gap-2 border-b border-slate-800 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-amber-300">
                Revisão Obrigatória Human-in-the-Loop (HITL)
              </h3>
              <p className="text-xs text-slate-400">
                Modelo:{" "}
                <code>
                  {draft.modelUsed}
                  {draft.fallbackUsed ? " (fallback)" : ""}
                </code>
                {draft.retried ? " · retry automático" : ""} · Confiança:{" "}
                <strong className="uppercase">{draft.confidence}</strong> ·{" "}
                {selectedCount} item(ns) marcado(s) para salvar.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
              >
                Descartar
              </button>
              <button
                type="button"
                disabled={
                  committing || selectedCount === 0 || hasBlockingIssues
                }
                onClick={handleConfirmAndSave}
                className="rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
              >
                {committing ? "Salvando..." : "Confirmar e Salvar"}
              </button>
            </div>
          </div>

          {draft.globalWarnings.length > 0 && (
            <div className="mt-3 rounded border border-amber-700/70 bg-amber-950/40 p-3 text-xs text-amber-200">
              <strong>Avisos gerais do extrator:</strong>
              <ul className="mt-1 list-disc pl-4">
                {draft.globalWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {hasBlockingIssues && (
            <div className="mt-3 rounded border border-rose-800 bg-rose-950/50 p-3 text-xs text-rose-200">
              Existem itens marcados com nome ainda não resolvido no catálogo
              oficial. Selecione o item correto ou desmarque-o para liberar o
              salvamento.
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* COLUNA ESQUERDA: PRINT ORIGINAL */}
            <div className="lg:col-span-5">
              <div className="sticky top-4 space-y-2 rounded-md border border-slate-800 bg-slate-950 p-3">
                <div className="text-xs font-semibold text-slate-300">
                  Print Original para Conferência
                </div>
                {images[selectedPreviewIdx] ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={images[selectedPreviewIdx]!.previewUrl}
                      alt={images[selectedPreviewIdx]!.fileName}
                      className="max-h-[460px] w-full rounded border border-slate-800 object-contain"
                    />
                    {images.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {images.map((img, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setSelectedPreviewIdx(i)}
                            className={`rounded border px-2 py-1 text-[11px] ${
                              selectedPreviewIdx === i
                                ? "border-amber-500 bg-amber-950/40 text-amber-200"
                                : "border-slate-800 bg-slate-900 text-slate-400"
                            }`}
                          >
                            Print {i + 1}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    Extração realizada a partir de áudio/notas sem imagem.
                  </p>
                )}
              </div>
            </div>

            {/* COLUNA DIREITA: FORMULARIO EDITAVEL COM DIFF */}
            <div className="space-y-4 lg:col-span-7">
              {/* PERSONAGENS */}
              {draft.characters.map((c, idx) => (
                <div
                  key={c.draftId}
                  className={`rounded-md border p-3 text-xs ${
                    c.blockingErrors.length > 0
                      ? "border-rose-700 bg-rose-950/30"
                      : c.warnings.length > 0
                        ? "border-amber-700/70 bg-amber-950/20"
                        : "border-slate-800 bg-slate-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-semibold text-slate-100">
                      <input
                        type="checkbox"
                        checked={c.include}
                        onChange={(e) =>
                          updateCharDraft(idx, { include: e.target.checked })
                        }
                      />
                      <GameIcon
                        src={c.iconUrl}
                        alt={c.resolvedNamePt ?? c.rawName}
                        size={28}
                      />
                      <span>
                        Personagem: {c.resolvedNamePt ?? c.rawName}
                      </span>
                    </label>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        c.status === "update"
                          ? "bg-sky-900 text-sky-200"
                          : "bg-emerald-900 text-emerald-200"
                      }`}
                    >
                      {c.status === "update" ? "Atualizar" : "Novo"}
                    </span>
                  </div>

                  {c.existing && (
                    <div className="mt-1.5 text-[11px] text-sky-300">
                      Atual na conta: Nv.{c.existing.level} C
                      {c.existing.constellation} (Tal{" "}
                      {c.existing.talent.auto}/{c.existing.talent.skill}/
                      {c.existing.talent.burst})
                    </div>
                  )}

                  <div className="mt-2">
                    <CatalogPicker
                      type="characters"
                      value={c.resolvedKey}
                      placeholder="Corrigir personagem no catálogo..."
                      onSelect={(opt) =>
                        updateCharDraft(idx, {
                          resolvedKey: opt.goodKey,
                          resolvedNamePt: opt.namePt,
                          iconUrl: opt.iconUrl,
                          blockingErrors: [],
                        })
                      }
                    />
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Nível</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={c.level}
                        onChange={(e) =>
                          updateCharDraft(idx, {
                            level: Number(e.target.value),
                            ascension: Math.max(
                              minAscensionForLevel(Number(e.target.value), false),
                              c.ascension
                            ),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Ascensão</span>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={c.ascension}
                        onChange={(e) =>
                          updateCharDraft(idx, {
                            ascension: Number(e.target.value),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Const.</span>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={c.constellation}
                        onChange={(e) =>
                          updateCharDraft(idx, {
                            constellation: Number(e.target.value),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Auto</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={c.talent.auto}
                        onChange={(e) =>
                          updateCharDraft(idx, {
                            talent: {
                              ...c.talent,
                              auto: Number(e.target.value),
                            },
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Skill</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={c.talent.skill}
                        onChange={(e) =>
                          updateCharDraft(idx, {
                            talent: {
                              ...c.talent,
                              skill: Number(e.target.value),
                            },
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Burst</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={c.talent.burst}
                        onChange={(e) =>
                          updateCharDraft(idx, {
                            talent: {
                              ...c.talent,
                              burst: Number(e.target.value),
                            },
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                  </div>

                  {[...c.blockingErrors, ...c.warnings].map((msg, mi) => (
                    <div
                      key={mi}
                      className="mt-1.5 text-[11px] text-amber-300"
                    >
                      • {msg}
                    </div>
                  ))}
                </div>
              ))}

              {/* ARMAS */}
              {draft.weapons.map((w, idx) => (
                <div
                  key={w.draftId}
                  className={`rounded-md border p-3 text-xs ${
                    w.blockingErrors.length > 0
                      ? "border-rose-700 bg-rose-950/30"
                      : w.warnings.length > 0
                        ? "border-amber-700/70 bg-amber-950/20"
                        : "border-slate-800 bg-slate-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-semibold text-slate-100">
                      <input
                        type="checkbox"
                        checked={w.include}
                        onChange={(e) =>
                          updateWeaponDraft(idx, { include: e.target.checked })
                        }
                      />
                      <GameIcon
                        src={w.iconUrl}
                        alt={w.resolvedNamePt ?? w.rawName}
                        size={28}
                      />
                      <span>Arma: {w.resolvedNamePt ?? w.rawName}</span>
                    </label>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        w.status === "update"
                          ? "bg-sky-900 text-sky-200"
                          : "bg-emerald-900 text-emerald-200"
                      }`}
                    >
                      {w.status === "update" ? "Atualizar" : "Novo"}
                    </span>
                  </div>

                  <div className="mt-2">
                    <CatalogPicker
                      type="weapons"
                      value={w.resolvedKey}
                      placeholder="Corrigir arma no catálogo..."
                      onSelect={(opt) =>
                        updateWeaponDraft(idx, {
                          resolvedKey: opt.goodKey,
                          resolvedNamePt: opt.namePt,
                          iconUrl: opt.iconUrl,
                          blockingErrors: [],
                        })
                      }
                    />
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Nível</span>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={w.level}
                        onChange={(e) =>
                          updateWeaponDraft(idx, {
                            level: Number(e.target.value),
                            ascension: Math.max(
                              minAscensionForLevel(Number(e.target.value), true),
                              w.ascension
                            ),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Ascensão</span>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={w.ascension}
                        onChange={(e) =>
                          updateWeaponDraft(idx, {
                            ascension: Number(e.target.value),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Refino</span>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={w.refinement}
                        onChange={(e) =>
                          updateWeaponDraft(idx, {
                            refinement: Number(e.target.value),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">
                        Portador (key)
                      </span>
                      <input
                        type="text"
                        value={w.location}
                        onChange={(e) =>
                          updateWeaponDraft(idx, { location: e.target.value })
                        }
                        placeholder='"" (Mochila)'
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                  </div>

                  {[...w.blockingErrors, ...w.warnings].map((msg, mi) => (
                    <div
                      key={mi}
                      className="mt-1.5 text-[11px] text-amber-300"
                    >
                      • {msg}
                    </div>
                  ))}
                </div>
              ))}

              {/* ARTEFATOS */}
              {draft.artifacts.map((a, idx) => (
                <div
                  key={a.draftId}
                  className={`rounded-md border p-3 text-xs ${
                    a.blockingErrors.length > 0
                      ? "border-rose-700 bg-rose-950/30"
                      : a.warnings.length > 0
                        ? "border-amber-700/70 bg-amber-950/20"
                        : "border-slate-800 bg-slate-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-semibold text-slate-100">
                      <input
                        type="checkbox"
                        checked={a.include}
                        onChange={(e) =>
                          updateArtifactDraft(idx, {
                            include: e.target.checked,
                          })
                        }
                      />
                      <GameIcon
                        src={a.iconUrl}
                        alt={a.resolvedSetNamePt ?? a.rawSetName}
                        size={28}
                      />
                      <span>
                        Artefato: {a.resolvedSetNamePt ?? a.rawSetName} (
                        {SLOT_LABELS_PT[a.slotKey]})
                      </span>
                    </label>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        a.status === "update"
                          ? "bg-sky-900 text-sky-200"
                          : "bg-emerald-900 text-emerald-200"
                      }`}
                    >
                      {a.status === "update" ? "Atualizar" : "Novo"}
                    </span>
                  </div>

                  <div className="mt-2">
                    <CatalogPicker
                      type="artifacts"
                      value={a.resolvedSetKey}
                      placeholder="Corrigir conjunto no catálogo..."
                      onSelect={(opt) =>
                        updateArtifactDraft(idx, {
                          resolvedSetKey: opt.goodKey,
                          resolvedSetNamePt: opt.namePt,
                          iconUrl: opt.iconUrl,
                          blockingErrors: [],
                        })
                      }
                    />
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Slot</span>
                      <select
                        value={a.slotKey}
                        onChange={(e) => {
                          const s = e.target.value as ArtifactSlot;
                          updateArtifactDraft(idx, {
                            slotKey: s,
                            mainStatKey:
                              s === "flower"
                                ? "hp"
                                : s === "plume"
                                  ? "atk"
                                  : a.mainStatKey,
                          });
                        }}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      >
                        {ArtifactSlotSchema.options.map((slot) => (
                          <option key={slot} value={slot}>
                            {SLOT_LABELS_PT[slot]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Raridade</span>
                      <select
                        value={a.rarity}
                        onChange={(e) =>
                          updateArtifactDraft(idx, {
                            rarity: Number(e.target.value),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      >
                        {[5, 4, 3, 2, 1].map((r) => (
                          <option key={r} value={r}>
                            {r}★
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">Nível</span>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={a.level}
                        onChange={(e) =>
                          updateArtifactDraft(idx, {
                            level: Number(e.target.value),
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className="text-[10px] text-slate-400">
                        Principal
                      </span>
                      <select
                        value={a.mainStatKey}
                        onChange={(e) =>
                          updateArtifactDraft(idx, {
                            mainStatKey: e.target.value as ArtifactStatKey,
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                      >
                        {ArtifactStatKeySchema.options.map((st) => (
                          <option key={st} value={st}>
                            {STAT_LABELS_PT[st]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* SUBSTATUS EDITAVEIS */}
                  <div className="mt-2 space-y-1.5">
                    <div className="text-[10px] text-slate-400">Subatributos</div>
                    {a.substats.map((sub, si) => (
                      <div key={si} className="flex items-center gap-2">
                        <select
                          value={sub.key}
                          onChange={(e) => {
                            const nextSubs = [...a.substats];
                            nextSubs[si] = {
                              ...sub,
                              key: e.target.value as ArtifactStatKey,
                            };
                            updateArtifactDraft(idx, { substats: nextSubs });
                          }}
                          className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1"
                        >
                          {ArtifactStatKeySchema.options.map((st) => (
                            <option key={st} value={st}>
                              {STAT_LABELS_PT[st]}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          value={sub.value}
                          onChange={(e) => {
                            const nextSubs = [...a.substats];
                            nextSubs[si] = {
                              ...sub,
                              value: Number(e.target.value),
                            };
                            updateArtifactDraft(idx, { substats: nextSubs });
                          }}
                          className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono"
                        />
                      </div>
                    ))}
                  </div>

                  {[...a.blockingErrors, ...a.warnings].map((msg, mi) => (
                    <div
                      key={mi}
                      className="mt-1.5 text-[11px] text-amber-300"
                    >
                      • {msg}
                    </div>
                  ))}
                </div>
              ))}

              {/* MATERIAIS */}
              {draft.materials.map((m, idx) => (
                <div
                  key={m.draftId}
                  className={`rounded-md border p-3 text-xs ${
                    m.blockingErrors.length > 0
                      ? "border-rose-700 bg-rose-950/30"
                      : m.warnings.length > 0
                        ? "border-amber-700/70 bg-amber-950/20"
                        : "border-slate-800 bg-slate-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 font-semibold text-slate-100">
                      <input
                        type="checkbox"
                        checked={m.include}
                        onChange={(e) =>
                          updateMaterialDraft(idx, {
                            include: e.target.checked,
                          })
                        }
                      />
                      <GameIcon
                        src={m.iconUrl}
                        alt={m.resolvedNamePt ?? m.rawName}
                        size={28}
                      />
                      <span>Material: {m.resolvedNamePt ?? m.rawName}</span>
                    </label>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        m.status === "update"
                          ? "bg-sky-900 text-sky-200"
                          : "bg-emerald-900 text-emerald-200"
                      }`}
                    >
                      {m.status === "update"
                        ? `Atualizar (atual: ${m.existingCount})`
                        : "Novo"}
                    </span>
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <div className="sm:col-span-3">
                      <CatalogPicker
                        type="materials"
                        value={m.resolvedKey}
                        placeholder="Corrigir material no catálogo..."
                        onSelect={(opt) =>
                          updateMaterialDraft(idx, {
                            resolvedKey: opt.goodKey,
                            resolvedNamePt: opt.namePt,
                            iconUrl: opt.iconUrl,
                            blockingErrors: [],
                          })
                        }
                      />
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={m.count}
                      onChange={(e) =>
                        updateMaterialDraft(idx, {
                          count: Math.max(0, Math.floor(Number(e.target.value))),
                        })
                      }
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono"
                    />
                  </div>

                  {[...m.blockingErrors, ...m.warnings].map((msg, mi) => (
                    <div
                      key={mi}
                      className="mt-1.5 text-[11px] text-amber-300"
                    >
                      • {msg}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
