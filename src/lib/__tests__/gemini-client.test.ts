import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractGameEntitiesWithGemini,
  generateCoachReply,
  isTransientGeminiError,
} from "@/lib/server/gemini-client";
import { getExtractionFallbackModels } from "@/lib/server/env";

const SAMPLE_EXTRACTION_JSON = JSON.stringify({
  characters: [{ rawName: "Xiangling", level: 80 }],
  weapons: [],
  artifacts: [],
  materials: [],
  confidence: "high",
  warnings: [],
});

describe("gemini-client retry + fallback resilience", () => {
  const originalFallbackEnv = process.env.GEMINI_EXTRACTION_FALLBACK_MODEL;

  afterEach(() => {
    if (originalFallbackEnv === undefined) {
      delete process.env.GEMINI_EXTRACTION_FALLBACK_MODEL;
    } else {
      process.env.GEMINI_EXTRACTION_FALLBACK_MODEL = originalFallbackEnv;
    }
  });

  it("identifica corretamente erros transitórios 503 UNAVAILABLE e 429", () => {
    expect(
      isTransientGeminiError(Object.assign(new Error("Service Unavailable"), { status: 503 }))
    ).toBe(true);
    expect(
      isTransientGeminiError(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'))
    ).toBe(true);
    expect(
      isTransientGeminiError(new Error("429 RESOURCE_EXHAUSTED"))
    ).toBe(true);
    expect(
      isTransientGeminiError(Object.assign(new Error("Bad Request"), { status: 400 }))
    ).toBe(false);
  });

  it("faz 1 retry no modelo primário após 503 UNAVAILABLE e sucede sem trocar de modelo", async () => {
    const calledModels: string[] = [];
    let attempt = 0;

    const result = await extractGameEntitiesWithGemini(
      { images: [], notes: "Xiangling Nv.80" },
      {
        retryDelayMs: 0,
        generateContentFn: async ({ model }) => {
          calledModels.push(model);
          attempt += 1;
          if (attempt === 1) {
            throw Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
          }
          return { text: SAMPLE_EXTRACTION_JSON };
        },
      }
    );

    expect(calledModels).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
    ]);
    expect(result.modelUsed).toBe("gemini-3.5-flash-lite");
    expect(result.fallbackUsed).toBe(false);
    expect(result.retried).toBe(true);
  });

  it("faz fallback automático para gemini-3.8-flash / gemini-4-hydrogen se 503/429 persistir no Scanner", async () => {
    const calledModels: string[] = [];
    const mockGenerate = vi.fn(async ({ model }: { model: string }) => {
      calledModels.push(model);
      if (model === "gemini-3.5-flash-lite") {
        throw Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
      }
      if (model === "gemini-3.8-flash") {
        throw Object.assign(new Error("429 Too Many Requests"), { status: 429 });
      }
      return { text: SAMPLE_EXTRACTION_JSON };
    });

    const result = await extractGameEntitiesWithGemini(
      { images: [], notes: "Xiangling Nv.80" },
      {
        retryDelayMs: 0,
        generateContentFn: mockGenerate,
      }
    );

    // 2 tentativas em 3.5-flash-lite + 2 tentativas em 3.8-flash + sucesso em 4-hydrogen
    expect(calledModels).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
    ]);
    expect(result.modelUsed).toBe("gemini-4-hydrogen");
    expect(result.fallbackUsed).toBe(true);
    expect(result.retried).toBe(true);
  });

  it("bloqueia modelos proibidos mesmo em GEMINI_EXTRACTION_FALLBACK_MODEL", () => {
    process.env.GEMINI_EXTRACTION_FALLBACK_MODEL = "gemini-2.5-flash";
    expect(() => getExtractionFallbackModels("gemini-3.5-flash-lite")).toThrow(
      /proibido/i
    );
  });

  it("também aplica retry + fallback no Coach IA", async () => {
    let calls = 0;
    const reply = await generateCoachReply(
      {
        systemInstruction: "Coach test",
        messages: [{ role: "user", text: "Melhor time?" }],
      },
      {
        retryDelayMs: 0,
        generateContentFn: async ({ model }) => {
          calls += 1;
          if (model === "gemini-4-hydrogen") {
            throw Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
          }
          return { text: "## Time Recomendado\n- Xiangling + Bennett" };
        },
      }
    );

    expect(calls).toBe(3); // 2x gemini-4-hydrogen + 1x gemini-3.5-flash-lite
    expect(reply.usedModel).toBe("gemini-3.5-flash-lite");
    expect(reply.fallbackUsed).toBe(true);
  });
});
