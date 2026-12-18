"use client";

import { useState } from "react";
import { Bot, Send, Zap } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { FullAccountState } from "@/lib/shared/account-state";
import { apiFetch } from "@/lib/client/api-client";
import type { ClientAccountPayload } from "@/lib/client/types";

interface ChatMessage {
  role: "user" | "model";
  text: string;
  usedModel?: string;
  fallbackUsed?: boolean;
}

interface CoachChatResponse {
  ok: boolean;
  reply: string;
  usedModel: string;
  fallbackUsed: boolean;
  snapshotStats: {
    adventureRank: number;
    worldLevel: number;
    charactersCount: number;
    weaponsCount: number;
    artifactsCount: number;
    activeGoalsCount: number;
  };
}

interface CoachChatPanelProps {
  rawState: FullAccountState;
  account: ClientAccountPayload;
  coachModel: string;
  extractionModel: string;
}

const COACH_MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mb-2 mt-3 text-sm font-bold text-amber-300 first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-1.5 mt-3 text-xs font-bold uppercase tracking-wide text-amber-300 first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-1 mt-2.5 text-xs font-semibold text-amber-200 first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mb-1 mt-2 text-xs font-semibold text-slate-100 first:mt-0">
      {children}
    </h4>
  ),
  p: ({ children }) => (
    <p className="mb-2 leading-relaxed text-slate-100 last:mb-0">{children}</p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-amber-200">{children}</strong>
  ),
  em: ({ children }) => <em className="italic text-slate-200">{children}</em>,
  ul: ({ children }) => (
    <ul className="mb-2 list-disc space-y-1 pl-5 text-slate-100 last:mb-0">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2 list-decimal space-y-1 pl-5 text-slate-100 last:mb-0">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-amber-500/70 pl-3 text-slate-300 italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 border-slate-700" />,
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded border border-slate-700 bg-slate-950 p-2.5 font-mono text-[11px] text-slate-100">
      {children}
    </pre>
  ),
  code: ({ className, children }) => {
    const isBlock = Boolean(className?.includes("language-"));
    if (isBlock) {
      return <code className={className}>{children}</code>;
    }
    return (
      <code className="rounded bg-slate-800/90 px-1 py-0.5 font-mono text-[11px] text-amber-200">
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto rounded border border-slate-800">
      <table className="w-full border-collapse text-left text-[11px]">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-slate-800/80 text-slate-200">{children}</thead>
  ),
  th: ({ children }) => (
    <th className="border-b border-slate-700 px-2.5 py-1.5 font-semibold">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-slate-800/80 px-2.5 py-1.5 text-slate-300">
      {children}
    </td>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-amber-300 underline hover:text-amber-200"
    >
      {children}
    </a>
  ),
};

export function CoachChatPanel({
  rawState,
  account,
  coachModel,
  extractionModel,
}: CoachChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [fastMode, setFastMode] = useState(false);
  const [selectedCharForWeapon, setSelectedCharForWeapon] = useState(
    account.characters[0]?.namePt ?? "Raiden Shogun"
  );
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveSelectedChar =
    account.characters.length === 0
      ? selectedCharForWeapon
      : account.characters.some((c) => c.namePt === selectedCharForWeapon)
        ? selectedCharForWeapon
        : account.characters[0]!.namePt;

  const activeGoalsCount = account.goals.filter((g) => g.active).length;

  async function sendMessage(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    setErrorMsg(null);
    const nextHistory: ChatMessage[] = [
      ...messages,
      { role: "user", text: trimmed },
    ];
    setMessages(nextHistory);
    setInput("");
    setSending(true);

    try {
      const res = await apiFetch<CoachChatResponse>("/api/coach/chat", {
        method: "POST",
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          fastMode,
          accountState: rawState,
        }),
      });

      setMessages([
        ...nextHistory,
        {
          role: "model",
          text: res.reply,
          usedModel: res.usedModel,
          fallbackUsed: res.fallbackUsed,
        },
      ]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Erro ao consultar o Coach IA."
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex flex-col rounded-lg border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex flex-col gap-2 border-b border-slate-800 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Bot className="h-4 w-4 text-amber-400" />
            Coach IA Contextualizado da Conta
          </h2>
          <p className="text-xs text-slate-400">
            Snapshot injetado automaticamente: AR {account.profile.adventureRank}{" "}
            (NM {account.profile.worldLevel}) · {account.characters.length}{" "}
            personagens · {account.weapons.length} armas ·{" "}
            {account.artifacts.length} artefatos · {activeGoalsCount} metas ativas.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={fastMode}
            onChange={(e) => setFastMode(e.target.checked)}
          />
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          <span>
            Modo rápido ({fastMode ? extractionModel : coachModel})
          </span>
        </label>
      </div>

      {/* PROMPTS RAPIDOS */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={sending}
          onClick={() =>
            sendMessage("Quais são os melhores times com meu elenco atual?")
          }
          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          Melhores times com meu elenco atual
        </button>

        <button
          type="button"
          disabled={sending}
          onClick={() =>
            sendMessage(
              "Qual a melhor ordem de prioridade de resina para subir de Nível de Mundo?"
            )
          }
          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          Ordem de prioridade de resina para subir de Nível de Mundo
        </button>

        <div className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 p-1">
          {account.characters.length > 0 ? (
            <select
              value={effectiveSelectedChar}
              onChange={(e) => setSelectedCharForWeapon(e.target.value)}
              className="rounded bg-slate-900 px-2 py-1 text-xs text-slate-200"
            >
              {account.characters.map((c) => (
                <option key={c.key} value={c.namePt}>
                  {c.namePt}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={effectiveSelectedChar}
              onChange={(e) => setSelectedCharForWeapon(e.target.value)}
              className="w-28 rounded bg-slate-900 px-2 py-1 text-xs text-slate-200"
            />
          )}
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              sendMessage(
                `Qual a melhor arma disponível na minha conta para ${effectiveSelectedChar}?`
              )
            }
            className="rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-100 hover:bg-slate-700 disabled:opacity-50"
          >
            Melhor arma para personagem
          </button>
        </div>
      </div>

      {/* HISTORICO */}
      <div className="mt-4 min-h-64 max-h-[460px] space-y-3 overflow-y-auto rounded-md border border-slate-800 bg-slate-950 p-3">
        {messages.length === 0 ? (
          <p className="py-12 text-center text-xs text-slate-500">
            Envie uma pergunta ou clique em um atalho acima. O Coach analisa
            seus personagens, armas e metas reais antes de responder.
          </p>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-md p-3 text-xs leading-relaxed ${
                m.role === "user"
                  ? "ml-auto max-w-2xl border border-amber-700/60 bg-amber-950/30 text-amber-50"
                  : "mr-auto max-w-3xl border border-slate-800 bg-slate-900 text-slate-100"
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wide text-slate-400">
                <span>{m.role === "user" ? "Você" : "Coach IA"}</span>
                {m.usedModel && (
                  <span>
                    {m.usedModel}
                    {m.fallbackUsed ? " (fallback)" : ""}
                  </span>
                )}
              </div>
              {m.role === "user" ? (
                <div className="whitespace-pre-wrap">{m.text}</div>
              ) : (
                <div className="space-y-1">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={COACH_MARKDOWN_COMPONENTS}
                  >
                    {m.text}
                  </ReactMarkdown>
                </div>
              )}
            </div>
          ))
        )}

        {sending && (
          <div className="text-xs text-slate-400">
            Consultando {fastMode ? extractionModel : coachModel}...
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="mt-3 rounded border border-rose-800 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="mt-3 flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pergunte sobre times, builds, armas disponíveis ou rotina de resina..."
          className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          Enviar
        </button>
      </form>
    </section>
  );
}
