/**
 * Contrato Canônico de Dados — Genshin Personal Hub (MVP Fase 1)
 * Padrão GOOD (Genshin Open Object Description v2/v3 base) + Documentos Compactos do Firestore
 * + Schema Enxuto de Structured Output para Gemini Vision API.
 *
 * Coloque em: src/lib/schemas/good-firestore.ts
 *
 * Nota técnica: os schemas base sem `.superRefine()` permitem derivar os schemas de
 * exportação `.omit(...)` no Zod v3/v4 mantendo 100% do contrato e das validações canônicas.
 */

import { z } from "zod";

// ============================================================================
// 1. ENUMS IMUTÁVEIS DO PADRÃO GOOD (Seguros para usar no responseSchema do Gemini)
// ============================================================================

export const ArtifactSlotSchema = z.enum([
  "flower",
  "plume",
  "sands",
  "goblet",
  "circlet",
]);
export type ArtifactSlot = z.infer<typeof ArtifactSlotSchema>;

export const ArtifactStatKeySchema = z.enum([
  "hp",
  "hp_",
  "atk",
  "atk_",
  "def",
  "def_",
  "eleMas",
  "enerRech_",
  "heal_",
  "critRate_",
  "critDMG_",
  "physical_dmg_",
  "anemo_dmg_",
  "geo_dmg_",
  "electro_dmg_",
  "hydro_dmg_",
  "pyro_dmg_",
  "cryo_dmg_",
  "dendro_dmg_",
]);
export type ArtifactStatKey = z.infer<typeof ArtifactStatKeySchema>;

export const DataSourceSchema = z.enum(["enka", "vision", "manual", "import"]);
export type DataSource = z.infer<typeof DataSourceSchema>;

// ============================================================================
// 2. ENTIDADES GOOD (v2 + Flags Base do v3)
// ============================================================================

/** Chave PascalCase sem espaços, aspas ou pontuação (ex.: "TheCatch", "HuTao") */
export const GoodKeySchema = z
  .string()
  .min(1)
  .regex(
    /^[A-Za-z0-9]+$/,
    "A chave GOOD deve estar em PascalCase alfanumérico (sem espaços ou pontuação)."
  );

const GoodCharacterBaseSchema = z.object({
  key: GoodKeySchema,
  level: z.number().int().min(1).max(100),
  ascension: z.number().int().min(0).max(6),
  constellation: z.number().int().min(0).max(6),
  talent: z.object({
    auto: z.number().int().min(1).max(15),
    skill: z.number().int().min(1).max(15),
    burst: z.number().int().min(1).max(15),
  }),
  // Metadados internos do app (removidos na exportação GOOD pura)
  icon: z.string().min(1).optional(),
  source: DataSourceSchema.optional(),
  updatedAt: z.number().int().optional(),
});

function refineGoodCharacter(
  char: { level: number; ascension: number },
  ctx: z.RefinementCtx
) {
  const maxLevelByAscension = [20, 40, 50, 60, 70, 80, 100];
  const maxAllowed = maxLevelByAscension[char.ascension] ?? 100;
  if (char.level > maxAllowed) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["level"],
      message: `Nível ${char.level} incompatível com ascensão ${char.ascension} (máximo esperado: ${maxAllowed}).`,
    });
  }
}

export const GoodCharacterSchema = GoodCharacterBaseSchema.superRefine(
  refineGoodCharacter
);
export type GoodCharacter = z.infer<typeof GoodCharacterSchema>;

const GoodWeaponBaseSchema = z.object({
  id: z.string().min(1), // ID interno para suportar múltiplas cópias da mesma arma
  key: GoodKeySchema,
  level: z.number().int().min(1).max(90),
  ascension: z.number().int().min(0).max(6),
  refinement: z.number().int().min(1).max(5),
  location: z.string().default(""), // "" se estiver na mochila, ou key do personagem portador
  lock: z.boolean().default(false),
  // Metadados internos do app (removidos na exportação GOOD pura)
  icon: z.string().min(1).optional(),
  source: DataSourceSchema.optional(),
  updatedAt: z.number().int().optional(),
});

function refineGoodWeapon(
  weapon: { level: number; ascension: number },
  ctx: z.RefinementCtx
) {
  const maxLevelByAscension = [20, 40, 50, 60, 70, 80, 90];
  const maxAllowed = maxLevelByAscension[weapon.ascension] ?? 90;
  if (weapon.level > maxAllowed) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["level"],
      message: `Nível de arma ${weapon.level} incompatível com ascensão ${weapon.ascension}.`,
    });
  }
}

export const GoodWeaponSchema = GoodWeaponBaseSchema.superRefine(
  refineGoodWeapon
);
export type GoodWeapon = z.infer<typeof GoodWeaponSchema>;

export const GoodSubstatSchema = z.object({
  key: ArtifactStatKeySchema,
  value: z.number().nonnegative(),
});
export type GoodSubstat = z.infer<typeof GoodSubstatSchema>;

const GoodArtifactBaseSchema = z.object({
  id: z.string().min(1),
  setKey: GoodKeySchema,
  slotKey: ArtifactSlotSchema,
  level: z.number().int().min(0).max(20),
  rarity: z.number().int().min(1).max(5),
  mainStatKey: ArtifactStatKeySchema,
  location: z.string().default(""),
  lock: z.boolean().default(false),
  substats: z.array(GoodSubstatSchema).max(4),
  // Flags base do GOOD v3 (opcionais para manter retrocompatibilidade com v2)
  favorite: z.boolean().optional(),
  discard: z.boolean().optional(),
  elixirCrafted: z.boolean().optional(),
  // Metadados internos do app (removidos na exportação GOOD pura)
  icon: z.string().min(1).optional(),
  source: DataSourceSchema.optional(),
  updatedAt: z.number().int().optional(),
});

function refineGoodArtifact(
  art: {
    slotKey: ArtifactSlot;
    mainStatKey: ArtifactStatKey;
    rarity: number;
    level: number;
  },
  ctx: z.RefinementCtx
) {
  // Invariantes determinísticas do Genshin Impact
  if (art.slotKey === "flower" && art.mainStatKey !== "hp") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["mainStatKey"],
      message: 'Flor (flower) sempre tem atributo principal "hp" (Vida plana).',
    });
  }
  if (art.slotKey === "plume" && art.mainStatKey !== "atk") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["mainStatKey"],
      message: 'Pena (plume) sempre tem atributo principal "atk" (ATQ plano).',
    });
  }
  const maxLevelByRarity: Record<number, number> = {
    1: 4,
    2: 4,
    3: 12,
    4: 16,
    5: 20,
  };
  const maxLevel = maxLevelByRarity[art.rarity] ?? 20;
  if (art.level > maxLevel) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["level"],
      message: `Artefato ${art.rarity}★ não pode ultrapassar o nível +${maxLevel}.`,
    });
  }
}

export const GoodArtifactSchema = GoodArtifactBaseSchema.superRefine(
  refineGoodArtifact
);
export type GoodArtifact = z.infer<typeof GoodArtifactSchema>;

export const GoodMaterialsMapSchema = z.record(
  GoodKeySchema,
  z.number().int().nonnegative()
);
export type GoodMaterialsMap = z.infer<typeof GoodMaterialsMapSchema>;

// ============================================================================
// 3. PAYLOADS DE IMPORTAÇÃO / EXPORTAÇÃO GOOD (.good.json)
// ============================================================================

/** Exportação completa compatível com Genshin Optimizer */
export const GoodExportFullSchema = z.object({
  format: z.literal("GOOD"),
  version: z.union([z.literal(2), z.literal(3)]).default(2),
  source: z.string().default("GenshinPersonalHub"),
  characters: z
    .array(
      GoodCharacterBaseSchema.omit({
        icon: true,
        source: true,
        updatedAt: true,
      }).superRefine(refineGoodCharacter)
    )
    .optional(),
  weapons: z
    .array(
      GoodWeaponBaseSchema.omit({
        id: true,
        icon: true,
        source: true,
        updatedAt: true,
      }).superRefine(refineGoodWeapon)
    )
    .optional(),
  artifacts: z
    .array(
      GoodArtifactBaseSchema.omit({
        id: true,
        icon: true,
        source: true,
        updatedAt: true,
      }).superRefine(refineGoodArtifact)
    )
    .optional(),
  materials: GoodMaterialsMapSchema.optional(),
});
export type GoodExportFull = z.infer<typeof GoodExportFullSchema>;

/** Exportação dedicada ao inventário do SEELIE.me (aceita apenas materials) */
export const GoodExportSeelieMaterialsSchema = z.object({
  format: z.literal("GOOD"),
  version: z.literal(2),
  source: z.string().default("GenshinPersonalHub"),
  materials: GoodMaterialsMapSchema,
});
export type GoodExportSeelieMaterials = z.infer<
  typeof GoodExportSeelieMaterialsSchema
>;

// ============================================================================
// 4. OS 5 DOCUMENTOS COMPACTOS DO FIRESTORE (Evita fragmentação de leituras)
// ============================================================================

export const FIRESTORE_STATE_PATHS = (userId: string) => ({
  profile: `users/${userId}/state/profile`,
  roster: `users/${userId}/state/roster`,
  materials: `users/${userId}/state/materials`,
  artifactsBucket: (bucketIndex = 0) =>
    `users/${userId}/state/artifacts_${bucketIndex}`,
  goals: `users/${userId}/state/goals`,
});

/** Doc 1: users/{userId}/state/profile */
export const FirestoreProfileDocSchema = z.object({
  uid: z
    .string()
    .regex(
      /^([6789]\d{8}|18\d{8})$/,
      "UID deve ter 9 dígitos (6/7/8/9) ou 10 dígitos iniciados em 18 (Ásia)."
    )
    .optional(),
  nickname: z.string().default(""),
  signature: z.string().default(""),
  adventureRank: z.number().int().min(1).max(60).default(1),
  worldLevel: z.number().int().min(0).max(9).default(0),
  server: z
    .enum(["America", "Europe", "Asia", "TW_HK_MO"])
    .default("America"),
  lastEnkaSync: z.number().int().nullable().default(null),
  nextEnkaFetchAt: z.number().int().nullable().default(null), // Timestamp ms = Date.now() + ttl * 1000
  notes: z.string().default(""),
  updatedAt: z.number().int(),
});
export type FirestoreProfileDoc = z.infer<typeof FirestoreProfileDocSchema>;

/** Doc 2: users/{userId}/state/roster */
export const FirestoreRosterDocSchema = z.object({
  characters: z.record(GoodKeySchema, GoodCharacterSchema).default({}),
  weapons: z.record(z.string(), GoodWeaponSchema).default({}),
  updatedAt: z.number().int(),
});
export type FirestoreRosterDoc = z.infer<typeof FirestoreRosterDocSchema>;

/** Doc 3: users/{userId}/state/materials */
export const FirestoreMaterialsDocSchema = z.object({
  items: GoodMaterialsMapSchema.default({}),
  updatedAt: z.number().int(),
});
export type FirestoreMaterialsDoc = z.infer<typeof FirestoreMaterialsDocSchema>;

/** Doc 4: users/{userId}/state/artifacts_0 (particionável em artifacts_1, ...) */
export const FirestoreArtifactsBucketDocSchema = z.object({
  bucketIndex: z.number().int().nonnegative().default(0),
  items: z.record(z.string(), GoodArtifactSchema).default({}),
  updatedAt: z.number().int(),
});
export type FirestoreArtifactsBucketDoc = z.infer<
  typeof FirestoreArtifactsBucketDocSchema
>;

/** Doc 5: users/{userId}/state/goals */
export const GoalItemSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["character", "weapon"]),
  key: GoodKeySchema,
  currentLevel: z.number().int().min(1).max(100),
  targetLevel: z.number().int().min(1).max(100),
  currentAscension: z.number().int().min(0).max(6),
  targetAscension: z.number().int().min(0).max(6),
  currentTalents: z
    .object({
      auto: z.number().int().min(1).max(10),
      skill: z.number().int().min(1).max(10),
      burst: z.number().int().min(1).max(10),
    })
    .optional(),
  targetTalents: z
    .object({
      auto: z.number().int().min(1).max(10),
      skill: z.number().int().min(1).max(10),
      burst: z.number().int().min(1).max(10),
    })
    .optional(),
  priority: z.number().int().min(1).max(3).default(1),
  active: z.boolean().default(true),
});
export type GoalItem = z.infer<typeof GoalItemSchema>;

export const FirestoreGoalsDocSchema = z.object({
  items: z.array(GoalItemSchema).default([]),
  updatedAt: z.number().int(),
});
export type FirestoreGoalsDoc = z.infer<typeof FirestoreGoalsDocSchema>;

// ============================================================================
// 5. SCHEMA ENXUTO PARA STRUCTURED OUTPUT DO GEMINI VISION
// Regra: rawName livre (SEM enum gigante) -> normalizado no backend via genshin-db
// ============================================================================

export const GeminiExtractionOutputSchema = z.object({
  characters: z
    .array(
      z.object({
        rawName: z
          .string()
          .describe("Nome exatamente como aparece na tela (PT-BR ou EN)."),
        level: z.number().int().min(1).max(100),
        ascension: z.number().int().min(0).max(6).optional(),
        constellation: z.number().int().min(0).max(6).optional(),
        talentAuto: z.number().int().min(1).max(15).optional(),
        talentSkill: z.number().int().min(1).max(15).optional(),
        talentBurst: z.number().int().min(1).max(15).optional(),
      })
    )
    .default([]),
  weapons: z
    .array(
      z.object({
        rawName: z
          .string()
          .describe(
            "Nome da arma exatamente como aparece na tela (PT-BR ou EN)."
          ),
        level: z.number().int().min(1).max(90),
        ascension: z.number().int().min(0).max(6).optional(),
        refinement: z.number().int().min(1).max(5).default(1),
        equippedByRawName: z.string().optional(),
        lock: z.boolean().optional(),
      })
    )
    .default([]),
  artifacts: z
    .array(
      z.object({
        rawSetName: z
          .string()
          .describe("Nome do conjunto de artefato (PT-BR ou EN)."),
        slotKey: ArtifactSlotSchema,
        level: z.number().int().min(0).max(20),
        rarity: z.number().int().min(1).max(5),
        mainStatKey: ArtifactStatKeySchema,
        substats: z.array(GoodSubstatSchema).max(4),
        equippedByRawName: z.string().optional(),
        lock: z.boolean().optional(),
      })
    )
    .default([]),
  materials: z
    .array(
      z.object({
        rawName: z
          .string()
          .describe("Nome do material/livro/gema/drop (PT-BR ou EN)."),
        count: z.number().int().nonnegative(),
      })
    )
    .default([]),
  confidence: z.enum(["high", "medium", "low"]),
  warnings: z
    .array(z.string())
    .default([])
    .describe(
      "Campos borrados, ambíguos, sem símbolo % claro ou personagens renomeados."
    ),
});
export type GeminiExtractionOutput = z.infer<
  typeof GeminiExtractionOutputSchema
>;
