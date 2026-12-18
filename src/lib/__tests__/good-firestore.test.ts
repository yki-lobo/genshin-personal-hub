import { describe, expect, it } from "vitest";
import {
  FirestoreProfileDocSchema,
  GoodArtifactSchema,
  GoodCharacterSchema,
  GoodExportFullSchema,
  GoodExportSeelieMaterialsSchema,
  GoodWeaponSchema,
} from "@/lib/schemas/good-firestore";
import {
  mergeArtifactBuckets,
  partitionArtifactsIntoBuckets,
} from "@/lib/shared/artifact-buckets";

describe("good-firestore schemas & invariants", () => {
  it("valida UIDs de 9 dígitos (6/7/8/9) e 10 dígitos iniciados em 18 (Ásia)", () => {
    expect(
      FirestoreProfileDocSchema.safeParse({
        uid: "601234567",
        updatedAt: Date.now(),
      }).success
    ).toBe(true);
    expect(
      FirestoreProfileDocSchema.safeParse({
        uid: "1801234567",
        updatedAt: Date.now(),
      }).success
    ).toBe(true);
    expect(
      FirestoreProfileDocSchema.safeParse({
        uid: "501234567",
        updatedAt: Date.now(),
      }).success
    ).toBe(false);
    expect(
      FirestoreProfileDocSchema.safeParse({
        uid: "1901234567",
        updatedAt: Date.now(),
      }).success
    ).toBe(false);
  });

  it("impõe invariantes de Flor=hp, Pena=atk e teto de nível por raridade", () => {
    expect(
      GoodArtifactSchema.safeParse({
        id: "a1",
        setKey: "EmblemOfSeveredFate",
        slotKey: "flower",
        level: 20,
        rarity: 5,
        mainStatKey: "hp_",
        location: "RaidenShogun",
        lock: true,
        substats: [],
      }).success
    ).toBe(false);

    expect(
      GoodArtifactSchema.safeParse({
        id: "a2",
        setKey: "EmblemOfSeveredFate",
        slotKey: "plume",
        level: 20,
        rarity: 5,
        mainStatKey: "atk_",
        location: "RaidenShogun",
        lock: true,
        substats: [],
      }).success
    ).toBe(false);

    expect(
      GoodArtifactSchema.safeParse({
        id: "a3",
        setKey: "Instructors",
        slotKey: "sands",
        level: 17,
        rarity: 4,
        mainStatKey: "eleMas",
        location: "",
        lock: false,
        substats: [],
      }).success
    ).toBe(false);

    expect(
      GoodArtifactSchema.safeParse({
        id: "a4",
        setKey: "EmblemOfSeveredFate",
        slotKey: "flower",
        level: 20,
        rarity: 5,
        mainStatKey: "hp",
        location: "RaidenShogun",
        lock: true,
        favorite: true,
        elixirCrafted: true,
        substats: [
          { key: "critRate_", value: 10.5 },
          { key: "critDMG_", value: 21.0 },
        ],
      }).success
    ).toBe(true);
  });

  it("valida incompatibilidade nível vs ascensão em personagens e armas", () => {
    expect(
      GoodCharacterSchema.safeParse({
        key: "HuTao",
        level: 90,
        ascension: 5,
        constellation: 1,
        talent: { auto: 10, skill: 10, burst: 8 },
      }).success
    ).toBe(false);

    expect(
      GoodWeaponSchema.safeParse({
        id: "w1",
        key: "TheCatch",
        level: 90,
        ascension: 5,
        refinement: 5,
        location: "Xiangling",
        lock: true,
      }).success
    ).toBe(false);
  });

  it("valida exportações GOOD Completo e SEELIE.me com Zod .omit() funcionando sem erro", () => {
    const full = GoodExportFullSchema.parse({
      format: "GOOD",
      version: 3,
      source: "GenshinPersonalHub",
      characters: [
        {
          key: "RaidenShogun",
          level: 90,
          ascension: 6,
          constellation: 2,
          talent: { auto: 6, skill: 9, burst: 10 },
        },
      ],
      weapons: [
        {
          key: "TheCatch",
          level: 90,
          ascension: 6,
          refinement: 5,
          location: "RaidenShogun",
          lock: true,
        },
      ],
      artifacts: [
        {
          setKey: "EmblemOfSeveredFate",
          slotKey: "flower",
          level: 20,
          rarity: 5,
          mainStatKey: "hp",
          location: "RaidenShogun",
          lock: true,
          favorite: true,
          substats: [{ key: "critRate_", value: 10.5 }],
        },
      ],
      materials: {
        HerosWit: 120,
        Mora: 500000,
      },
    });
    expect(full.characters?.length).toBe(1);

    const seelie = GoodExportSeelieMaterialsSchema.parse({
      format: "GOOD",
      version: 2,
      source: "GenshinPersonalHub",
      materials: { HerosWit: 120 },
    });
    expect(seelie.materials.HerosWit).toBe(120);
  });

  it("particiona artefatos em múltiplos buckets artifacts_0, artifacts_1 quando excede o limite configurado", () => {
    const items: Record<
      string,
      ReturnType<typeof GoodArtifactSchema.parse>
    > = {};
    for (let i = 0; i < 12; i++) {
      const id = `art_${i}`;
      items[id] = GoodArtifactSchema.parse({
        id,
        setKey: "EmblemOfSeveredFate",
        slotKey: "flower",
        level: 20,
        rarity: 5,
        mainStatKey: "hp",
        location: "",
        lock: false,
        substats: [
          { key: "critRate_", value: 3.9 },
          { key: "critDMG_", value: 7.8 },
          { key: "enerRech_", value: 5.8 },
          { key: "atk_", value: 4.7 },
        ],
      });
    }

    const buckets = partitionArtifactsIntoBuckets(items, 123456, 1200);
    expect(buckets.length).toBeGreaterThan(1);
    expect(buckets[0]!.bucketIndex).toBe(0);
    expect(buckets[1]!.bucketIndex).toBe(1);

    const merged = mergeArtifactBuckets(buckets);
    expect(Object.keys(merged)).toHaveLength(12);
  });
});
