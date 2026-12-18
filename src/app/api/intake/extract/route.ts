import { NextResponse } from "next/server";
import { IntakeExtractRequestSchema } from "@/lib/schemas/api";
import { resolveRequestUser } from "@/lib/server/auth";
import { getFullAccountState } from "@/lib/server/account-repository";
import { extractGameEntitiesWithGemini } from "@/lib/server/gemini-client";
import { buildHitlDraftFromGeminiOutput } from "@/lib/server/intake-normalizer";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as unknown;
    const input = IntakeExtractRequestSchema.parse(body);

    const [geminiResult, accountState] = await Promise.all([
      extractGameEntitiesWithGemini(input),
      getFullAccountState(user.userId),
    ]);

    // Regra HITL obrigatória: apenas prepara o rascunho normalizado para revisão; nunca persiste aqui.
    const draft = buildHitlDraftFromGeminiOutput(
      geminiResult.rawJson,
      geminiResult.modelUsed,
      accountState
    );

    return NextResponse.json({
      ok: true,
      draft,
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
