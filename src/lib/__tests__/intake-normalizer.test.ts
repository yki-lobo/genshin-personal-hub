import { describe, expect, it } from "vitest";
import { buildHitlDraftFromGeminiOutput } from "@/lib/server/intake-normalizer";
import {
  createDefaultGoals,
  createDefaultMaterials,
  createDefaultProfile,
  createDefaultRoster,
} from "@/lib/server/account-repository";

describe("intake-normalizer (HITL + invariantes do jogo)", () => {
  it("gera avisos para substat plano suspeito, flor != hp, teto de raridade e diff Atualizar", () => {
    const now = Date.now();
    const account = {
      profile: createDefaultProfile(now),
      roster: {
        ...createDefaultRoster(now),
        characters: {
          Xiangling: {
            key: "Xiangling",
            level: 70,
            ascension: 4,
            constellation: 3,
            talent: { auto: 1, skill: 6, burst: 8 },
            source: "manual" as const,
          },
        },
      },
      materials: createDefaultMaterials(now),
      artifacts: {},
      artifactBucketCount: 1,
      goals: createDefaultGoals(now),
    };

    const draft = buildHitlDraftFromGeminiOutput(
      {
        characters: [
          {
            rawName: "Xiangling",
            level: 80,
            constellation: 4,
          },
        ],
        weapons: [
          {
            rawName: "A Fisgada",
            level: 90,
            refinement: 5,
            equippedByRawName: "Xiangling",
          },
        ],
        artifacts: [
          {
            rawSetName: "Selo da Insulação",
            slotKey: "flower",
            level: 18,
            rarity: 4,
            mainStatKey: "atk_",
            substats: [
              { key: "atk", value: 5.8 }, // decimal em atributo plano -> aviso!
              { key: "critRate_", value: 6.2 },
            ],
            equippedByRawName: "Xiangling",
          },
        ],
        materials: [
          {
            rawName: "Coroa da Sabedoria",
            count: 3,
          },
        ],
        confidence: "medium",
        warnings: [],
      },
      "gemini-3.5-flash-lite",
      account
    );

    expect(draft.characters[0]?.status).toBe("update");
    expect(draft.characters[0]?.ascension).toBe(5);
    expect(draft.weapons[0]?.resolvedKey).toBe("TheCatch");
    expect(draft.weapons[0]?.location).toBe("Xiangling");

    const art = draft.artifacts[0]!;
    expect(art.resolvedSetKey).toBe("EmblemOfSeveredFate");
    expect(art.warnings.some((w) => w.includes('Flor (flower) sempre tem'))).toBe(true);
    expect(art.warnings.some((w) => w.includes("raridade 4★"))).toBe(true);
    expect(art.warnings.some((w) => w.includes('omissão de "%"'))).toBe(true);

    expect(draft.materials[0]?.resolvedKey).toBe("CrownOfInsight");
  });
});
