import { NextResponse } from "next/server";
import { hasProvisionedAppletConfig, getFirebaseWebConfig, isFirebaseWebConfigured } from "@/lib/shared/firebase-config";
import {
  getCoachModel,
  getExtractionModel,
  getGeminiApiKey,
} from "@/lib/server/env";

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

  const firebaseConfigured = isFirebaseWebConfigured();
  const cfg = getFirebaseWebConfig();

  return NextResponse.json({
    ok: !modelConfigError,
    authMode: "google",
    singleUserId: null,
    firestoreConfigured: firebaseConfigured,
    firestoreMode: firebaseConfigured ? "client-sdk" : "unconfigured",
    firestoreDatabaseId: cfg.firestoreDatabaseId || "(default)",
    hasAppletConfig: hasProvisionedAppletConfig(),
    geminiConfigured: Boolean(getGeminiApiKey()),
    extractionModel,
    coachModel,
    modelConfigError,
  });
}
