import { z } from "zod";
import {
  ArtifactSlotSchema,
  ArtifactStatKeySchema,
  FirestoreProfileDocSchema,
  FirestoreRosterDocSchema,
  GoalItemSchema,
  GoodArtifactSchema,
  GoodCharacterSchema,
  GoodKeySchema,
  GoodMaterialsMapSchema,
  GoodSubstatSchema,
  GoodWeaponSchema,
} from "./good-firestore";
import { EnkaUidSchema } from "./enka";
import { FullAccountStateSchema } from "@/lib/shared/account-state";

export const AccountHydrateRequestSchema = z.object({
  state: FullAccountStateSchema,
});

export const EnkaSyncRequestSchema = z.object({
  uid: EnkaUidSchema,
  currentProfile: FirestoreProfileDocSchema.optional(),
  currentRoster: FirestoreRosterDocSchema.optional(),
  currentArtifacts: z.record(z.string(), GoodArtifactSchema).optional(),
});

export const IntakeImageInputSchema = z.object({
  base64: z.string().min(10, "Imagem vazia ou inválida."),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  fileName: z.string().min(1).max(200),
});

export const IntakeAudioInputSchema = z.object({
  base64: z.string().min(10, "Áudio vazio ou inválido."),
  mimeType: z.enum([
    "audio/webm",
    "audio/mp3",
    "audio/mpeg",
    "audio/wav",
    "audio/ogg",
    "audio/mp4",
    "audio/m4a",
    "audio/aac",
  ]),
  fileName: z.string().optional(),
});

export const IntakeExtractRequestSchema = z
  .object({
    images: z
      .array(IntakeImageInputSchema)
      .max(5, "Envie no máximo 5 prints por análise.")
      .default([]),
    audio: IntakeAudioInputSchema.optional(),
    notes: z.string().max(4000).optional(),
    currentState: FullAccountStateSchema.optional(),
  })
  .superRefine((val, ctx) => {
    const hasNotes = Boolean(val.notes && val.notes.trim().length > 0);
    if (val.images.length === 0 && !val.audio && !hasNotes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Envie ao menos 1 print, 1 áudio curto ou uma descrição textual.",
      });
    }
  });

export type IntakeExtractRequest = z.infer<typeof IntakeExtractRequestSchema>;

export const HitlCharacterDraftSchema = z.object({
  draftId: z.string(),
  include: z.boolean().default(true),
  status: z.enum(["new", "update"]),
  rawName: z.string(),
  resolvedKey: GoodKeySchema.nullable(),
  resolvedNamePt: z.string().nullable(),
  iconUrl: z.string().nullable(),
  level: z.number().int().min(1).max(100),
  ascension: z.number().int().min(0).max(6),
  constellation: z.number().int().min(0).max(6),
  talent: z.object({
    auto: z.number().int().min(1).max(15),
    skill: z.number().int().min(1).max(15),
    burst: z.number().int().min(1).max(15),
  }),
  existing: GoodCharacterSchema.nullable(),
  warnings: z.array(z.string()),
  blockingErrors: z.array(z.string()),
});

export const HitlWeaponDraftSchema = z.object({
  draftId: z.string(),
  include: z.boolean().default(true),
  status: z.enum(["new", "update"]),
  targetId: z.string(),
  rawName: z.string(),
  resolvedKey: GoodKeySchema.nullable(),
  resolvedNamePt: z.string().nullable(),
  iconUrl: z.string().nullable(),
  level: z.number().int().min(1).max(90),
  ascension: z.number().int().min(0).max(6),
  refinement: z.number().int().min(1).max(5),
  equippedByRawName: z.string().optional(),
  location: z.string(),
  lock: z.boolean(),
  existing: GoodWeaponSchema.nullable(),
  warnings: z.array(z.string()),
  blockingErrors: z.array(z.string()),
});

export const HitlArtifactDraftSchema = z.object({
  draftId: z.string(),
  include: z.boolean().default(true),
  status: z.enum(["new", "update"]),
  targetId: z.string(),
  rawSetName: z.string(),
  resolvedSetKey: GoodKeySchema.nullable(),
  resolvedSetNamePt: z.string().nullable(),
  iconUrl: z.string().nullable(),
  slotKey: ArtifactSlotSchema,
  level: z.number().int().min(0).max(20),
  rarity: z.number().int().min(1).max(5),
  mainStatKey: ArtifactStatKeySchema,
  substats: z.array(GoodSubstatSchema).max(4),
  equippedByRawName: z.string().optional(),
  location: z.string(),
  lock: z.boolean(),
  existing: GoodArtifactSchema.nullable(),
  warnings: z.array(z.string()),
  blockingErrors: z.array(z.string()),
});

export const HitlMaterialDraftSchema = z.object({
  draftId: z.string(),
  include: z.boolean().default(true),
  status: z.enum(["new", "update"]),
  rawName: z.string(),
  resolvedKey: GoodKeySchema.nullable(),
  resolvedNamePt: z.string().nullable(),
  iconUrl: z.string().nullable(),
  count: z.number().int().nonnegative(),
  existingCount: z.number().int().nonnegative().nullable(),
  warnings: z.array(z.string()),
  blockingErrors: z.array(z.string()),
});

export type HitlCharacterDraft = z.infer<typeof HitlCharacterDraftSchema>;
export type HitlWeaponDraft = z.infer<typeof HitlWeaponDraftSchema>;
export type HitlArtifactDraft = z.infer<typeof HitlArtifactDraftSchema>;
export type HitlMaterialDraft = z.infer<typeof HitlMaterialDraftSchema>;

export interface HitlExtractionDraft {
  confidence: "high" | "medium" | "low";
  globalWarnings: string[];
  modelUsed: string;
  fallbackUsed?: boolean;
  retried?: boolean;
  characters: HitlCharacterDraft[];
  weapons: HitlWeaponDraft[];
  artifacts: HitlArtifactDraft[];
  materials: HitlMaterialDraft[];
}

export const IntakeCommitRequestSchema = z.object({
  characters: z.array(GoodCharacterSchema).default([]),
  weapons: z.array(GoodWeaponSchema).default([]),
  artifacts: z.array(GoodArtifactSchema).default([]),
  materials: z
    .array(
      z.object({
        key: GoodKeySchema,
        count: z.number().int().nonnegative(),
      })
    )
    .default([]),
  currentState: FullAccountStateSchema.optional(),
});

export const PlannerCalculateRequestSchema = z.object({
  goals: z.array(GoalItemSchema).default([]),
  materials: GoodMaterialsMapSchema.default({}),
  dayOfWeek: z.coerce.number().int().min(0).max(6).optional(),
});

export const GoodExportRequestSchema = z.object({
  target: z.enum(["full", "seelie"]).default("full"),
  accountState: FullAccountStateSchema,
});

export const GoodImportRequestSchema = z.object({
  payload: z.unknown(),
  mode: z.enum(["merge", "replace"]).default("merge"),
  dryRun: z.boolean().default(true),
  currentState: FullAccountStateSchema.optional(),
});

export const AccountMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_profile"),
    patch: FirestoreProfileDocSchema.pick({
      uid: true,
      nickname: true,
      signature: true,
      adventureRank: true,
      worldLevel: true,
      server: true,
      notes: true,
    }).partial(),
  }),
  z.object({
    action: z.literal("upsert_character"),
    character: GoodCharacterSchema,
  }),
  z.object({
    action: z.literal("delete_character"),
    key: GoodKeySchema,
  }),
  z.object({
    action: z.literal("upsert_weapon"),
    weapon: GoodWeaponSchema,
  }),
  z.object({
    action: z.literal("delete_weapon"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("upsert_artifact"),
    artifact: GoodArtifactSchema,
  }),
  z.object({
    action: z.literal("delete_artifact"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("set_material"),
    key: GoodKeySchema,
    count: z.number().int().nonnegative(),
  }),
  z.object({
    action: z.literal("upsert_goal"),
    goal: GoalItemSchema,
  }),
  z.object({
    action: z.literal("delete_goal"),
    id: z.string().min(1),
  }),
]);

export type AccountMutation = z.infer<typeof AccountMutationSchema>;

export const CoachChatMessageSchema = z.object({
  role: z.enum(["user", "model"]),
  text: z.string().min(1).max(6000),
});

export const CoachChatRequestSchema = z.object({
  messages: z
    .array(CoachChatMessageSchema)
    .min(1, "Envie ao menos uma pergunta.")
    .max(24),
  fastMode: z.boolean().optional(),
  accountState: FullAccountStateSchema.optional(),
});
