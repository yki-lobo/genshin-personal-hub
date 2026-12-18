import "server-only";

export const DEFAULT_EXTRACTION_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_COACH_MODEL = "gemini-4-hydrogen";
export const DEFAULT_EXTRACTION_FALLBACK_MODELS = [
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
];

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

function readNonEmptyEnv(name: string): string | null {
  const val = process.env[name]?.trim();
  if (!val || val === "undefined" || val === "null") return null;
  return val;
}

export function getExtractionModel(): string {
  const raw = readNonEmptyEnv("GEMINI_EXTRACTION_MODEL") || DEFAULT_EXTRACTION_MODEL;
  return assertAllowedGeminiModel(raw, "GEMINI_EXTRACTION_MODEL");
}

export function getCoachModel(): string {
  const raw = readNonEmptyEnv("GEMINI_COACH_MODEL") || DEFAULT_COACH_MODEL;
  return assertAllowedGeminiModel(raw, "GEMINI_COACH_MODEL");
}

export function getExtractionFallbackModels(primaryModel: string): string[] {
  const candidates: string[] = [];
  const envFallback = readNonEmptyEnv("GEMINI_EXTRACTION_FALLBACK_MODEL");
  if (envFallback) {
    candidates.push(
      assertAllowedGeminiModel(envFallback, "GEMINI_EXTRACTION_FALLBACK_MODEL")
    );
  }

  candidates.push(
    DEFAULT_EXTRACTION_MODEL,
    ...DEFAULT_EXTRACTION_FALLBACK_MODELS,
    getCoachModel()
  );

  const unique: string[] = [];
  const seen = new Set<string>([primaryModel.trim()]);
  for (const model of candidates) {
    const clean = assertAllowedGeminiModel(model, "GEMINI_EXTRACTION_FALLBACK_MODEL");
    if (!seen.has(clean)) {
      seen.add(clean);
      unique.push(clean);
    }
  }
  return unique;
}

export function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function getEnkaUserAgent(): string {
  return (
    process.env.ENKA_USER_AGENT?.trim() ||
    "GenshinPersonalHub/1.0 (+contato-local)"
  );
}
