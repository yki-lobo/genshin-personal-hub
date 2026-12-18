"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  LayoutGrid,
  Camera,
  CalendarCheck2,
  Bot,
  LogIn,
  LogOut,
  AlertCircle,
  Shield,
  ExternalLink,
} from "lucide-react";
import { apiFetch } from "@/lib/client/api-client";
import {
  FirebaseSignInError,
  isFirebaseClientConfigured,
  signInWithGoogleClient,
  signOutClient,
  subscribeAuthState,
} from "@/lib/client/firebase-client";
import type { ClientAccountPayload, HealthStatus } from "@/lib/client/types";
import { EnkaSyncPanel } from "./EnkaSyncPanel";
import { GoodInteropBar } from "./GoodInteropBar";
import { AccountTabs } from "./AccountTabs";
import { ScannerPanel } from "./ScannerPanel";
import { FarmPlannerPanel } from "./FarmPlannerPanel";
import { CoachChatPanel } from "./CoachChatPanel";

type MainTab = "account" | "scanner" | "planner" | "coach";

const EMPTY_ACCOUNT: ClientAccountPayload = {
  profile: {
    nickname: "",
    signature: "",
    adventureRank: 1,
    worldLevel: 0,
    server: "America",
    lastEnkaSync: null,
    nextEnkaFetchAt: null,
    notes: "",
    updatedAt: 0,
  },
  characters: [],
  weapons: [],
  artifacts: [],
  materials: [],
  goals: [],
  artifactBucketCount: 1,
  updatedAt: 0,
};

export function AppShell() {
  const [activeTab, setActiveTab] = useState<MainTab>("account");
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [account, setAccount] = useState<ClientAccountPayload>(EMPTY_ACCOUNT);
  const [loadingAccount, setLoadingAccount] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [needsStandaloneTab, setNeedsStandaloneTab] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<HealthStatus>("/api/health")
      .then((h) => {
        if (active) setHealth(h);
      })
      .catch(() => {
        if (active) setHealth(null);
      });

    const unsub = subscribeAuthState((u) => {
      if (!active) return;
      setFirebaseUser(u);
      setAuthReady(true);
      if (u) {
        setNeedsStandaloneTab(false);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !health) return;
    if (health.authMode === "google" && !firebaseUser) return;
    if (!health.firestoreConfigured) return;

    let cancelled = false;
    apiFetch<{ account: ClientAccountPayload }>("/api/account")
      .then((res) => {
        if (cancelled) return;
        setAccount(res.account);
        setAccountError(null);
        setLoadingAccount(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setAccountError(
          err instanceof Error
            ? err.message
            : "Erro ao carregar conta do Firestore."
        );
        setLoadingAccount(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, health, firebaseUser]);

  async function handleGoogleLogin() {
    setAccountError(null);
    setNeedsStandaloneTab(false);
    try {
      await signInWithGoogleClient();
    } catch (err) {
      if (err instanceof FirebaseSignInError) {
        setNeedsStandaloneTab(err.requiresStandaloneTab);
      }
      setAccountError(
        err instanceof Error ? err.message : "Falha ao autenticar com Google."
      );
    }
  }

  const canAccessAccount = Boolean(
    health &&
      health.firestoreConfigured &&
      (health.authMode === "single-user" || Boolean(firebaseUser))
  );

  const firestoreModeLabel =
    health?.firestoreMode === "rest-user-token"
      ? `REST (${health.firestoreDatabaseId})`
      : health?.firestoreMode === "admin-sdk"
        ? `Admin (${health.firestoreDatabaseId})`
        : health?.firestoreMode === "emulator"
          ? "Emulador"
          : "Não configurado";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/90">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Shield className="h-5 w-5 text-amber-400" />
              <h1 className="text-lg font-bold tracking-tight text-slate-50">
                Genshin Personal Hub
              </h1>
              <span className="rounded border border-emerald-800 bg-emerald-950 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
                MVP Fase 1 · ToS-Safe
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Gestão passiva por Enka.Network, Scanner Multimodal HITL, padrão
              GOOD v2/v3, Planner determinístico e Coach IA.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {health && (
              <span className="rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300">
                Modo:{" "}
                <strong className="text-slate-100">
                  {health.authMode === "single-user"
                    ? `Single-User (${health.singleUserId})`
                    : "Google Sign-In"}
                </strong>
                {" · "}
                <span className="text-slate-400">{firestoreModeLabel}</span>
              </span>
            )}

            {health?.authMode === "google" && (
              <>
                {firebaseUser ? (
                  <div className="flex items-center gap-2">
                    <span className="text-slate-300">
                      {firebaseUser.email ?? firebaseUser.displayName}
                    </span>
                    <button
                      type="button"
                      onClick={() => void signOutClient()}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sair
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!isFirebaseClientConfigured()}
                    onClick={handleGoogleLogin}
                    className="inline-flex items-center gap-1.5 rounded bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Entrar com Google
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* NAVEGACAO MOBILE-FIRST: grade 2x2 no celular e barra horizontal em telas maiores */}
        <nav className="mx-auto grid max-w-7xl grid-cols-2 gap-1.5 px-4 pb-2.5 sm:flex sm:flex-row sm:gap-1">
          {(
            [
              ["account", "Conta & Enka", LayoutGrid],
              ["scanner", "Scanner IA (Vision)", Camera],
              ["planner", "Planner de Farm", CalendarCheck2],
              ["coach", "Coach IA", Bot],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold sm:justify-start ${
                activeTab === id
                  ? "bg-amber-600 text-white"
                  : "bg-slate-800/40 text-slate-300 hover:bg-slate-800 sm:bg-transparent"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-4">
        {/* DIAGNOSTICO DE AMBIENTE */}
        {health &&
          (!health.firestoreConfigured ||
            !health.geminiConfigured ||
            health.modelConfigError) && (
            <div className="rounded-lg border border-amber-700/70 bg-amber-950/30 p-3 text-xs text-amber-100">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="space-y-1">
                  <div className="font-semibold">Configuração de ambiente:</div>
                  {!health.firestoreConfigured && (
                    <div>
                      • <strong>Firebase / Firestore:</strong> aguarde o
                      provisionamento automático de{" "}
                      <code>firebase-applet-config.json</code> ou defina{" "}
                      <code>NEXT_PUBLIC_FIREBASE_*</code> no{" "}
                      <code>.env.local</code> (para modo local single-user,
                      configure Admin SDK ou <code>FIRESTORE_EMULATOR_HOST</code>
                      ).
                    </div>
                  )}
                  {!health.geminiConfigured && (
                    <div>
                      • <strong>Gemini API:</strong> defina{" "}
                      <code>GEMINI_API_KEY</code> no ambiente para habilitar o
                      Scanner Multimodal e o Coach IA.
                    </div>
                  )}
                  {health.modelConfigError && (
                    <div className="text-rose-300">
                      • <strong>Erro de modelo:</strong>{" "}
                      {health.modelConfigError}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

        {health?.authMode === "google" && !firebaseUser && (
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-6 text-center">
            <h2 className="text-base font-semibold text-slate-100">
              Conecte sua conta para acessar seus dados no Firestore
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Cada usuário é isolado em{" "}
              <code>users/&#123;userId&#125;/state/*</code> com leitura e escrita
              validadas pelas regras do Firestore via seu token Google.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={!isFirebaseClientConfigured()}
                onClick={handleGoogleLogin}
                className="inline-flex items-center gap-2 rounded-md bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                <LogIn className="h-4 w-4" />
                {isFirebaseClientConfigured()
                  ? "Entrar com Google"
                  : "Aguardando firebase-applet-config.json"}
              </button>

              {needsStandaloneTab && typeof window !== "undefined" && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Abrir em nova aba para entrar
                </a>
              )}
            </div>
          </div>
        )}

        {accountError && (
          <div className="rounded-md border border-rose-800 bg-rose-950/60 p-3 text-xs text-rose-200">
            {accountError}
          </div>
        )}

        {loadingAccount && (
          <div className="text-xs text-slate-400">
            Carregando estado compacto da conta...
          </div>
        )}

        {activeTab === "account" && (
          <div className="space-y-4">
            <EnkaSyncPanel account={account} onAccountUpdated={setAccount} />
            <GoodInteropBar onAccountUpdated={setAccount} />
            <AccountTabs account={account} onAccountUpdated={setAccount} />
          </div>
        )}

        {activeTab === "scanner" && (
          <ScannerPanel onAccountUpdated={setAccount} />
        )}

        {activeTab === "planner" && (
          <FarmPlannerPanel
            account={account}
            onAccountUpdated={setAccount}
            canAccessAccount={canAccessAccount}
            authMode={health?.authMode ?? "google"}
            firebaseReady={isFirebaseClientConfigured()}
            onSignIn={handleGoogleLogin}
          />
        )}

        {activeTab === "coach" && (
          <CoachChatPanel
            account={account}
            coachModel={health?.coachModel ?? "gemini-4-hydrogen"}
            extractionModel={health?.extractionModel ?? "gemini-3.5-flash-lite"}
          />
        )}

        {!canAccessAccount &&
          health?.authMode === "single-user" &&
          !health.firestoreConfigured && (
            <p className="text-center text-[11px] text-slate-500">
              Dica: você pode testar <code>GET /api/catalog/search</code> e{" "}
              <code>GET /api/sync/enka/info?uid=...</code> imediatamente mesmo
              antes de configurar o Firestore.
            </p>
          )}
      </main>
    </div>
  );
}
