import "server-only";

export const DEFAULT_EXTRACTION_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_COACH_MODEL = "gemini-4-hydrogen";

export const FORBIDDEN_GEMINI_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-3.1-flash-lite",
]);

function assertAllowedGeminiModel(modelName: string, envVarName: string): string {
  const normalized = modelName.trim().toLowerCase();
  for (const forbidden of FORBIDDEN_GEMINI_MODELS) {
    if (normalized === forbidden || normalized.startsWith(`${forbidden}-`)) {
      throw new Error(
        `Modelo Gemini proibido configurado em ${envVarName}: "${modelName}". Nunca utilize gemini-2.5-flash ou gemini-3.1-flash-lite. Use "${DEFAULT_EXTRACTION_MODEL}" ou "${DEFAULT_COACH_MODEL}".`
      );
    }
  }
  return modelName.trim();
}

export function getExtractionModel(): string {
  const raw = process.env.GEMINI_EXTRACTION_MODEL?.trim() || DEFAULT_EXTRACTION_MODEL;
  return assertAllowedGeminiModel(raw, "GEMINI_EXTRACTION_MODEL");
}

export function getCoachModel(): string {
  const raw = process.env.GEMINI_COACH_MODEL?.trim() || DEFAULT_COACH_MODEL;
  return assertAllowedGeminiModel(raw, "GEMINI_COACH_MODEL");
}

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function isSingleUserMode(): boolean {
  return process.env.SINGLE_USER_MODE === "true";
}

export function getSingleUserId(): string {
  return process.env.SINGLE_USER_ID?.trim() || "local-owner";
}

export function getEnkaUserAgent(): string {
  return (
    process.env.ENKA_USER_AGENT?.trim() ||
    "GenshinPersonalHub/1.0 (+contato-local)"
  );
}
