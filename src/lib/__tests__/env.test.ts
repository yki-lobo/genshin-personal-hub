import { afterEach, describe, expect, it } from "vitest";
import { getCoachModel, getExtractionModel } from "@/lib/server/env";

describe("env model routing guardrails", () => {
  const originalExtraction = process.env.GEMINI_EXTRACTION_MODEL;
  const originalCoach = process.env.GEMINI_COACH_MODEL;

  afterEach(() => {
    if (originalExtraction === undefined) {
      delete process.env.GEMINI_EXTRACTION_MODEL;
    } else {
      process.env.GEMINI_EXTRACTION_MODEL = originalExtraction;
    }
    if (originalCoach === undefined) {
      delete process.env.GEMINI_COACH_MODEL;
    } else {
      process.env.GEMINI_COACH_MODEL = originalCoach;
    }
  });

  it("usa modelos padrão recomendados quando não sobrescritos", () => {
    delete process.env.GEMINI_EXTRACTION_MODEL;
    delete process.env.GEMINI_COACH_MODEL;
    expect(getExtractionModel()).toBe("gemini-3.5-flash-lite");
    expect(getCoachModel()).toBe("gemini-4-hydrogen");
  });

  it("rejeita estritamente modelos proibidos (gemini-2.5-flash e gemini-3.1-flash-lite)", () => {
    process.env.GEMINI_EXTRACTION_MODEL = "gemini-3.1-flash-lite";
    expect(() => getExtractionModel()).toThrow(/proibido/i);

    process.env.GEMINI_COACH_MODEL = "gemini-2.5-flash";
    expect(() => getCoachModel()).toThrow(/proibido/i);
  });
});
