"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Search, ShieldCheck, AlertTriangle, CheckCircle2 } from "lucide-react";
import type {
  FirestoreProfileDoc,
  FirestoreRosterDoc,
  GoodArtifact,
} from "@/lib/schemas/good-firestore";
import type { AccountMutation } from "@/lib/schemas/api";
import type { DirtyStateDocs, FullAccountState } from "@/lib/shared/account-state";
import { ApiClientError, apiFetch } from "@/lib/client/api-client";
import type { ClientAccountPayload } from "@/lib/client/types";

interface EnkaInfoPreview {
  uid: string;
  server: string;
  ttl: number;
  nickname: string;
  adventureRank: number;
  worldLevel: number;
  signature: string;
  showcaseCount: number;
}

interface EnkaSyncResponse {
  ok: boolean;
  showcaseHidden: boolean;
  ttlSeconds: number;
  nextEnkaFetchAt: number;
  summary: {
    updatedCharacters: string[];
    addedCharacters: string[];
    syncedWeaponsCount: number;
    syncedArtifactsCount: number;
  };
  warnings: string[];
  nextProfile: FirestoreProfileDoc;
  nextRoster: FirestoreRosterDoc;
  nextArtifacts: Record<string, GoodArtifact>;
}

interface EnkaSyncPanelProps {
  rawState: FullAccountState;
  account: ClientAccountPayload;
  canAccessAccount: boolean;
  onMutateAccount: (mutation: AccountMutation) => Promise<ClientAccountPayload>;
  onPersistState: (
    nextState: FullAccountState,
    dirtyDocs: DirtyStateDocs
  ) => Promise<ClientAccountPayload>;
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function EnkaSyncPanel({
  rawState,
  account,
  canAccessAccount,
  onMutateAccount,
  onPersistState,
}: EnkaSyncPanelProps) {
  const [uidDraft, setUidDraft] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [checkingInfo, setCheckingInfo] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);

  const [infoPreview, setInfoPreview] = useState<EnkaInfoPreview | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notesSavedMsg, setNotesSavedMsg] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{
    message: string;
    warnings: string[];
  } | null>(null);

  const uid = uidDraft ?? account.profile.uid ?? "";
  const notes = notesDraft ?? account.profile.notes ?? "";

  useEffect(() => {
    const target = account.profile.nextEnkaFetchAt;
    if (!target || target <= Date.now()) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [account.profile.nextEnkaFetchAt]);

  const cooldownRemainingMs =
    account.profile.nextEnkaFetchAt &&
    account.profile.uid === uid.trim() &&
    account.profile.nextEnkaFetchAt > nowMs
      ? account.profile.nextEnkaFetchAt - nowMs
      : 0;

  async function handleValidateUid() {
    setErrorMsg(null);
    setInfoPreview(null);
    setCheckingInfo(true);
    try {
      const data = await apiFetch<EnkaInfoPreview>(
        `/api/sync/enka/info?uid=${encodeURIComponent(uid.trim())}`
      );
      setInfoPreview(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao validar UID na Enka."
      );
    } finally {
      setCheckingInfo(false);
    }
  }

  async function handleSyncEnka() {
    if (!canAccessAccount) {
      setErrorMsg(
        "Entre com sua conta Google antes de sincronizar e salvar no Firestore."
      );
      return;
    }

    setErrorMsg(null);
    setSyncFeedback(null);
    setSyncing(true);
    try {
      const res = await apiFetch<EnkaSyncResponse>("/api/sync/enka", {
        method: "POST",
        body: JSON.stringify({
          uid: uid.trim(),
          currentProfile: rawState.profile,
          currentRoster: rawState.roster,
          currentArtifacts: rawState.artifacts,
        }),
      });

      const nextState: FullAccountState = {
        ...rawState,
        profile: res.nextProfile,
        roster: res.showcaseHidden ? rawState.roster : res.nextRoster,
        artifacts: res.showcaseHidden ? rawState.artifacts : res.nextArtifacts,
      };

      await onPersistState(nextState, {
        profile: true,
        roster: !res.showcaseHidden,
        artifacts: !res.showcaseHidden,
      });

      setUidDraft(null);

      const summaryParts: string[] = [];
      if (res.summary.addedCharacters.length > 0) {
        summaryParts.push(`${res.summary.addedCharacters.length} novos personagens`);
      }
      if (res.summary.updatedCharacters.length > 0) {
        summaryParts.push(
          `${res.summary.updatedCharacters.length} personagens atualizados`
        );
      }
      if (res.summary.syncedWeaponsCount > 0) {
        summaryParts.push(`${res.summary.syncedWeaponsCount} armas`);
      }
      if (res.summary.syncedArtifactsCount > 0) {
        summaryParts.push(`${res.summary.syncedArtifactsCount} artefatos`);
      }

      setSyncFeedback({
        message: res.showcaseHidden
          ? "Perfil básico atualizado (vitrine fechada no jogo)."
          : `Sincronização Enka concluída (merge não destrutivo): ${summaryParts.join(", ") || "sem alterações"}. Próxima consulta liberada em ${res.ttlSeconds}s.`,
        warnings: res.warnings,
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "cooldown_active") {
        setNowMs(Date.now());
      }
      setErrorMsg(
        err instanceof Error ? err.message : "Falha na sincronização Enka."
      );
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveNotes() {
    if (!canAccessAccount) {
      setErrorMsg(
        "Entre com sua conta Google antes de salvar notas em state/profile."
      );
      return;
    }

    setSavingNotes(true);
    setErrorMsg(null);
    setNotesSavedMsg(null);
    try {
      await onMutateAccount({
        action: "update_profile",
        patch: { notes },
      });
      setNotesDraft(null);
      setNotesSavedMsg("Notas salvas com sucesso no Firestore (state/profile).");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao salvar notas do perfil."
      );
    } finally {
      setSavingNotes(false);
    }
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Sincronização Pública Passiva (Enka.Network)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Lê apenas a vitrine pública por UID (até 8 personagens) e faz merge
            não destrutivo sem apagar seus dados manuais ou do Scanner.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span className="rounded bg-slate-800 px-2 py-1">
            Nick:{" "}
            <strong className="text-slate-100">
              {account.profile.nickname || "—"}
            </strong>
          </span>
          <span className="rounded bg-slate-800 px-2 py-1">
            AR <strong>{account.profile.adventureRank}</strong> · NM{" "}
            <strong>{account.profile.worldLevel}</strong>
          </span>
          <span className="rounded bg-slate-800 px-2 py-1">
            Servidor: <strong>{account.profile.server}</strong>
          </span>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          value={uid}
          onChange={(e) => setUidDraft(e.target.value)}
          placeholder="UID (9 dígitos iniciando em 6/7/8/9 ou 10 dígitos em 18...)"
          className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleValidateUid}
          disabled={checkingInfo || !uid.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          <Search className="h-4 w-4" />
          {checkingInfo ? "Validando..." : "Validar UID (?info)"}
        </button>
        <button
          type="button"
          onClick={handleSyncEnka}
          disabled={!canAccessAccount || syncing || !uid.trim() || cooldownRemainingMs > 0}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
          {cooldownRemainingMs > 0
            ? `Aguarde ${formatCountdown(cooldownRemainingMs)}`
            : syncing
              ? "Sincronizando..."
              : "Sincronizar Vitrine"}
        </button>
      </div>

      {infoPreview && (
        <div className="mt-3 rounded-md border border-sky-800/70 bg-sky-950/40 p-3 text-xs text-sky-100">
          <strong>Prévia Enka (?info):</strong> {infoPreview.nickname || "Sem nick"}{" "}
          · Servidor {infoPreview.server} · AR {infoPreview.adventureRank} (NM{" "}
          {infoPreview.worldLevel}) · {infoPreview.showcaseCount} personagem(ns)
          na vitrine · TTL {infoPreview.ttl}s.
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-md border border-rose-800 bg-rose-950/60 p-3 text-xs text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {syncFeedback && (
        <div className="mt-3 space-y-1.5 rounded-md border border-emerald-800/80 bg-emerald-950/40 p-3 text-xs text-emerald-100">
          <p>{syncFeedback.message}</p>
          {syncFeedback.warnings.map((w, i) => (
            <p key={i} className="text-amber-300">
              • {w}
            </p>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          value={notes}
          onChange={(e) => {
            setNotesDraft(e.target.value);
            if (notesSavedMsg) setNotesSavedMsg(null);
          }}
          placeholder="Notas pessoais da conta (ex.: foco Abismo 12, prioridade de resina, banner alvo)..."
          className="flex-1 rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-slate-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleSaveNotes}
          disabled={savingNotes || !canAccessAccount}
          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          {savingNotes ? "Salvando..." : "Salvar Notas"}
        </button>
      </div>

      {notesSavedMsg && (
        <div className="mt-2 flex items-center gap-1.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notesSavedMsg}</span>
        </div>
      )}
    </section>
  );
}
