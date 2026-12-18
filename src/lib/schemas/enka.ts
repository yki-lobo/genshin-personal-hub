import { z } from "zod";
import type { FirestoreProfileDoc } from "./good-firestore";

export const EnkaUidSchema = z
  .string()
  .trim()
  .regex(
    /^([6789]\d{8}|18\d{8})$/,
    "UID inválido. Informe 9 dígitos iniciados em 6, 7, 8 ou 9, ou 10 dígitos iniciados em 18 (servidor Ásia)."
  );

export function detectServerFromUid(uid: string): FirestoreProfileDoc["server"] {
  if (uid.startsWith("6")) return "America";
  if (uid.startsWith("7")) return "Europe";
  if (uid.startsWith("8") || uid.startsWith("18")) return "Asia";
  if (uid.startsWith("9")) return "TW_HK_MO";
  return "America";
}

export const EnkaPropValueSchema = z
  .object({
    type: z.number().optional(),
    ival: z.string().optional(),
    val: z.string().optional(),
  })
  .passthrough();

export const EnkaWeaponDataSchema = z
  .object({
    level: z.number().int().min(1).max(90),
    promoteLevel: z.number().int().min(0).max(6).optional(),
    affixMap: z.record(z.string(), z.number().int()).optional(),
  })
  .passthrough();

export const EnkaReliquaryDataSchema = z
  .object({
    level: z.number().int().min(0).max(25),
    mainPropId: z.number().optional(),
    appendPropIdList: z.array(z.number()).optional(),
  })
  .passthrough();

export const EnkaEquipFlatSchema = z
  .object({
    nameTextMapHash: z.union([z.string(), z.number()]).optional(),
    setNameTextMapHash: z.union([z.string(), z.number()]).optional(),
    setId: z.number().int().optional(),
    rankLevel: z.number().int().min(1).max(5).optional(),
    itemType: z.string().optional(),
    equipType: z.string().optional(),
    icon: z.string().optional(),
    reliquaryMainstat: z
      .object({
        mainPropId: z.string(),
        statValue: z.number(),
      })
      .optional(),
    reliquarySubstats: z
      .array(
        z.object({
          appendPropId: z.string(),
          statValue: z.number(),
        })
      )
      .nullish(),
  })
  .passthrough();

export const EnkaEquipItemSchema = z
  .object({
    itemId: z.number(),
    weapon: EnkaWeaponDataSchema.optional(),
    reliquary: EnkaReliquaryDataSchema.optional(),
    flat: EnkaEquipFlatSchema.optional(),
  })
  .passthrough();

export const EnkaAvatarInfoSchema = z
  .object({
    avatarId: z.number().int(),
    skillDepotId: z.number().int().optional(),
    propMap: z.record(z.string(), EnkaPropValueSchema).optional(),
    talentIdList: z.array(z.number().int()).optional(),
    skillLevelMap: z.record(z.string(), z.number().int()).optional(),
    proudSkillExtraLevelMap: z.record(z.string(), z.number().int()).optional(),
    equipList: z.array(EnkaEquipItemSchema).optional(),
  })
  .passthrough();

export const EnkaPlayerInfoSchema = z
  .object({
    nickname: z.string().optional(),
    level: z.number().int().min(1).max(60).optional(),
    signature: z.string().optional(),
    worldLevel: z.number().int().min(0).max(9).optional(),
    finishAchievementNum: z.number().int().optional(),
    towerFloorIndex: z.number().int().optional(),
    towerLevelIndex: z.number().int().optional(),
    isShowAvatarInfo: z.boolean().optional(),
    profileUnavailable: z.boolean().optional(),
    showAvatarInfoList: z
      .array(
        z
          .object({
            avatarId: z.number().int(),
            level: z.number().int().optional(),
            costumeId: z.number().int().optional(),
          })
          .passthrough()
      )
      .optional(),
  })
  .passthrough();

export const EnkaApiResponseSchema = z
  .object({
    uid: z.string().optional(),
    ttl: z.number().int().nonnegative().optional(),
    profileUnavailable: z.boolean().optional(),
    playerInfo: EnkaPlayerInfoSchema.optional(),
    avatarInfoList: z.array(EnkaAvatarInfoSchema).optional(),
  })
  .passthrough();

export type EnkaApiResponse = z.infer<typeof EnkaApiResponseSchema>;
export type EnkaAvatarInfo = z.infer<typeof EnkaAvatarInfoSchema>;
export type EnkaEquipItem = z.infer<typeof EnkaEquipItemSchema>;
