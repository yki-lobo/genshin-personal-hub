"use client";

import { useRef, useState } from "react";
import { Download, Upload, FileJson, X } from "lucide-react";
import type { DirtyStateDocs, FullAccountState } from "@/lib/shared/account-state";
import { apiFetch, downloadPostFile } from "@/lib/client/api-client";
import type { ClientAccountPayload } from "@/lib/client/types";

interface DryRunResponse {
  ok: boolean;
  dryRun: true;
  version: number;
  source: string;
  importedCounts: {
    characters: number;
    weapons: number;
    artifacts: number;
    materials: number;
  };
  currentCounts: {
    characters: number;
    weapons: number;
    artifacts: number;
    materials: number;
  };
}

interface CommitImportResponse {
  ok: boolean;
  dryRun: false;
  mode: "merge" | "replace";
  nextState: FullAccountState;
  dirtyDocs: DirtyStateDocs;
  account: ClientAccountPayload;
}

interface GoodInteropBarProps {
  rawState: FullAccountState;
  canAccessAccount: boolean;
  onPersistState: (
    nextState: FullAccountState,
    dirtyDocs: DirtyStateDocs
  ) => Promise<ClientAccountPayload>;
}

export function GoodInteropBar({
  rawState,
  canAccessAccount,
  onPersistState,
}: GoodInteropBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pendingPayload, setPendingPayload] = useState<unknown>(null);
  const [preview, setPreview] = useState<DryRunResponse | null>(null);

  async function handleExport(target: "full" | "seelie") {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const fileName =
        target === "seelie"
          ? "seelie-materials.good.json"
          : "genshin-personal-hub.good.json";
      await downloadPostFile(
        "/api/good/export",
        { target, accountState: rawState },
        fileName
      );
      setSuccessMsg(`Arquivo ${fileName} exportado com sucesso.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao exportar arquivo GOOD."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const text = await file.text();
      const json = JSON.parse(text) as unknown;
      const res = await apiFetch<DryRunResponse>("/api/good/import", {
        method: "POST",
        body: JSON.stringify({
          payload: json,
          mode: "merge",
          dryRun: true,
          currentState: rawState,
        }),
      });
      setPendingPayload(json);
      setPreview(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Arquivo JSON inválido ou fora do padrão GOOD."
      );
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleCommitImport(mode: "merge" | "replace") {
    if (!pendingPayload) return;
    if (!canAccessAccount) {
      setErrorMsg(
        "Entre com sua conta Google antes de salvar a importação GOOD no Firestore."
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<CommitImportResponse>("/api/good/import", {
        method: "POST",
        body: JSON.stringify({
          payload: pendingPayload,
          mode,
          dryRun: false,
          currentState: rawState,
        }),
      });
      await onPersistState(res.nextState, res.dirtyDocs);
      setPreview(null);
      setPendingPayload(null);
      setSuccessMsg(
        mode === "merge"
          ? "Importação GOOD mesclada e salva no Firestore."
          : "Importação GOOD aplicada (substituição salva no Firestore)."
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao importar arquivo GOOD."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <FileJson className="h-4 w-4 text-amber-400" />
            Interoperabilidade GOOD v2/v3 (Genshin Optimizer & SEELIE.me)
          </h3>
          <p className="text-xs text-slate-400">
            Exporte tudo para o Genshin Optimizer, apenas{" "}
            <code className="text-slate-300">materials</code> para o SEELIE.me ou
            importe backups `.good.json`.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport("full")}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" />
            Exportar GOOD Completo (.json)
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport("seelie")}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            Exportar Inventário para SEELIE.me (.json)
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-white disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Importar GOOD (.json)
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
          />
        </div>
      </div>

      {errorMsg && (
        <div className="mt-2 rounded border border-rose-800 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="mt-2 rounded border border-emerald-800 bg-emerald-950/50 px-3 py-2 text-xs text-emerald-200">
          {successMsg}
        </div>
      )}

      {preview && (
        <div className="mt-3 rounded-md border border-amber-700/70 bg-slate-950 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-amber-300">
                Pré-visualização da Importação GOOD (v{preview.version} ·{" "}
                {preview.source})
              </h4>
              <p className="mt-0.5 text-xs text-slate-400">
                Arquivo validado com Zod. Escolha como deseja aplicar à sua conta:
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setPendingPayload(null);
              }}
              className="rounded p-1 text-slate-400 hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded border border-slate-800 bg-slate-900 p-2">
              <div className="text-slate-400">Personagens</div>
              <div className="font-semibold text-slate-100">
                +{preview.importedCounts.characters}{" "}
                <span className="font-normal text-slate-500">
                  (atual: {preview.currentCounts.characters})
                </span>
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-900 p-2">
              <div className="text-slate-400">Armas</div>
              <div className="font-semibold text-slate-100">
                +{preview.importedCounts.weapons}{" "}
                <span className="font-normal text-slate-500">
                  (atual: {preview.currentCounts.weapons})
                </span>
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-900 p-2">
              <div className="text-slate-400">Artefatos</div>
              <div className="font-semibold text-slate-100">
                +{preview.importedCounts.artifacts}{" "}
                <span className="font-normal text-slate-500">
                  (atual: {preview.currentCounts.artifacts})
                </span>
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-900 p-2">
              <div className="text-slate-400">Materiais</div>
              <div className="font-semibold text-slate-100">
                +{preview.importedCounts.materials}{" "}
                <span className="font-normal text-slate-500">
                  (atual: {preview.currentCounts.materials})
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !canAccessAccount}
              onClick={() => handleCommitImport("merge")}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Mesclar (Merge — preserva existentes)
            </button>
            <button
              type="button"
              disabled={busy || !canAccessAccount}
              onClick={() => handleCommitImport("replace")}
              className="rounded-md border border-rose-700 bg-rose-900/60 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-800 disabled:opacity-50"
            >
              Substituir Tudo (sobrescreve inventário)
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
