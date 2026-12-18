import { NextResponse } from "next/server";
import {
  getCoachModel,
  getExtractionModel,
  getGeminiApiKey,
  getSingleUserId,
  isSingleUserMode,
} from "@/lib/server/env";
import { isFirestoreConfigured } from "@/lib/server/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let extractionModel = "invalid";
  let coachModel = "invalid";
  let modelConfigError: string | null = null;

  try {
    extractionModel = getExtractionModel();
    coachModel = getCoachModel();
  } catch (err) {
    modelConfigError =
      err instanceof Error ? err.message : "Erro na configuração dos modelos.";
  }

  return NextResponse.json({
    ok: !modelConfigError,
    authMode: isSingleUserMode() ? "single-user" : "google",
    singleUserId: isSingleUserMode() ? getSingleUserId() : null,
    firestoreConfigured: isFirestoreConfigured(),
    geminiConfigured: Boolean(getGeminiApiKey()),
    extractionModel,
    coachModel,
    modelConfigError,
  });
}
