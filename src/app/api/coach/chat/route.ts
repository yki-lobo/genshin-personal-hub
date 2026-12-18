import { NextResponse } from "next/server";
import { CoachChatRequestSchema } from "@/lib/schemas/api";
import { resolveRequestUser } from "@/lib/server/auth";
import { getFullAccountState } from "@/lib/server/account-repository";
import { buildCompactAccountSnapshot } from "@/lib/server/account-snapshot";
import { generateCoachReply } from "@/lib/server/gemini-client";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as unknown;
    const { messages, fastMode } = CoachChatRequestSchema.parse(body);

    const state = await getFullAccountState(user.userId);
    const snapshot = buildCompactAccountSnapshot(state);

    const systemInstruction = [
      "Você é o Coach IA pessoal de Genshin Impact do jogador, respondendo sempre em Português (PT-BR) de forma prática, direta e fundamentada no elenco real abaixo.",
      "Regras estritas:",
      "1. Baseie sugestões de times, prioridades de resina e armas exclusivamente nos personagens, constelações, armas e metas presentes no snapshot da conta abaixo. Quando faltar informação (ex.: artefatos ainda não escaneados), aponte claramente essa lacuna.",
      "2. Nunca sugira automação de inputs, leitura de memória, alteração de arquivos do jogo ou coleta de cookies privados — mantenha todas as recomendações dentro do uso passivo e legítimo.",
      "3. Organize respostas com listas claras, justificativas curtas e próximos passos acionáveis.",
      "",
      "=== SNAPSHOT ATUAL DA CONTA ===",
      snapshot.promptText,
    ].join("\n");

    const reply = await generateCoachReply({
      systemInstruction,
      messages,
      fastMode,
    });

    return NextResponse.json({
      ok: true,
      reply: reply.text,
      usedModel: reply.usedModel,
      fallbackUsed: reply.fallbackUsed,
      snapshotStats: snapshot.stats,
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
