import { NextResponse } from "next/server";
import { IntakeExtractRequestSchema } from "@/lib/schemas/api";
import { createEmptyAccountState } from "@/lib/shared/account-state";
import { extractGameEntitiesWithGemini } from "@/lib/server/gemini-client";
import { buildHitlDraftFromGeminiOutput } from "@/lib/server/intake-normalizer";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const input = IntakeExtractRequestSchema.parse(body);

    const geminiResult = await extractGameEntitiesWithGemini(input);

    // Regra HITL obrigatória: apenas prepara o rascunho normalizado para revisão; nunca persiste aqui.
    const draft = buildHitlDraftFromGeminiOutput(
      geminiResult.rawJson,
      geminiResult.modelUsed,
      input.currentState ?? createEmptyAccountState()
    );

    return NextResponse.json({
      ok: true,
      draft,
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
