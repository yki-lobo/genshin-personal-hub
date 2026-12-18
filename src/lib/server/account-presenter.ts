import "server-only";

import type {
  FirestoreGoalsDoc,
  FirestoreProfileDoc,
  GoalItem,
  GoodArtifact,
  GoodCharacter,
  GoodWeapon,
} from "@/lib/schemas/good-firestore";
import { getYattaIconUrl } from "@/lib/shared/good-key";
import type { FullAccountState } from "@/lib/shared/account-state";
import {
  getArtifactCatalogEntry,
  getCharacterCatalogEntry,
  getMaterialCatalogEntry,
  getWeaponCatalogEntry,
} from "./genshin-catalog";
import {
  getDynamicArtifactByKey,
  getDynamicCharacterByKey,
  getDynamicWeaponByKey,
} from "./yatta-resolver";

export interface EnrichedCharacter extends GoodCharacter {
  namePt: string;
  nameEn: string;
  rarity: number;
  elementPt: string;
  iconUrl: string | null;
}

export interface EnrichedWeapon extends GoodWeapon {
  namePt: string;
  nameEn: string;
  rarity: number;
  weaponTextPt: string;
  iconUrl: string | null;
}

export interface EnrichedArtifact extends GoodArtifact {
  setNamePt: string;
  setNameEn: string;
  iconUrl: string | null;
}

export interface EnrichedMaterialEntry {
  key: string;
  count: number;
  namePt: string;
  nameEn: string;
  rarity: number;
  typeTextPt: string;
  iconUrl: string | null;
}

export interface EnrichedGoalItem extends GoalItem {
  namePt: string;
  iconUrl: string | null;
}

export interface AccountHydratedPayload {
  profile: FirestoreProfileDoc;
  characters: EnrichedCharacter[];
  weapons: EnrichedWeapon[];
  artifacts: EnrichedArtifact[];
  materials: EnrichedMaterialEntry[];
  goals: EnrichedGoalItem[];
  artifactBucketCount: number;
  updatedAt: number;
}

export function hydrateAccountForClient(
  state: FullAccountState
): AccountHydratedPayload {
  const characters: EnrichedCharacter[] = Object.values(state.roster.characters)
    .map((c) => {
      const meta =
        getCharacterCatalogEntry(c.key) ?? getDynamicCharacterByKey(c.key);
      return {
        ...c,
        namePt: meta?.namePt ?? c.key,
        nameEn: meta?.nameEn ?? c.key,
        rarity: meta?.rarity ?? 5,
        elementPt: meta?.elementPt ?? "",
        iconUrl: getYattaIconUrl(c.icon) ?? meta?.iconUrl ?? null,
      };
    })
    .sort((a, b) => b.level - a.level || a.namePt.localeCompare(b.namePt));

  const weapons: EnrichedWeapon[] = Object.values(state.roster.weapons)
    .map((w) => {
      const meta =
        getWeaponCatalogEntry(w.key) ?? getDynamicWeaponByKey(w.key);
      return {
        ...w,
        namePt: meta?.namePt ?? w.key,
        nameEn: meta?.nameEn ?? w.key,
        rarity: meta?.rarity ?? 4,
        weaponTextPt: meta?.weaponTextPt ?? "",
        iconUrl: getYattaIconUrl(w.icon) ?? meta?.iconUrl ?? null,
      };
    })
    .sort(
      (a, b) =>
        b.level - a.level ||
        b.rarity - a.rarity ||
        a.namePt.localeCompare(b.namePt)
    );

  const artifacts: EnrichedArtifact[] = Object.values(state.artifacts)
    .map((a) => {
      const meta =
        getArtifactCatalogEntry(a.setKey) ?? getDynamicArtifactByKey(a.setKey);
      const slotFilename = meta?.slotIcons[a.slotKey];
      return {
        ...a,
        setNamePt: meta?.namePt ?? a.setKey,
        setNameEn: meta?.nameEn ?? a.setKey,
        iconUrl:
          getYattaIconUrl(a.icon) ??
          getYattaIconUrl(slotFilename) ??
          meta?.iconUrl ??
          null,
      };
    })
    .sort(
      (a, b) =>
        b.rarity - a.rarity ||
        b.level - a.level ||
        a.setNamePt.localeCompare(b.setNamePt)
    );

  const materials: EnrichedMaterialEntry[] = Object.entries(
    state.materials.items
  )
    .map(([key, count]) => {
      const meta = getMaterialCatalogEntry(key);
      return {
        key,
        count,
        namePt: meta?.namePt ?? key,
        nameEn: meta?.nameEn ?? key,
        rarity: meta?.rarity ?? 1,
        typeTextPt: meta?.typeTextPt ?? "Material",
        iconUrl: meta?.iconUrl ?? null,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.rarity - a.rarity ||
        a.namePt.localeCompare(b.namePt)
    );

  const goals: EnrichedGoalItem[] = (state.goals as FirestoreGoalsDoc).items
    .map((g) => {
      const meta =
        g.type === "character"
          ? getCharacterCatalogEntry(g.key) ?? getDynamicCharacterByKey(g.key)
          : getWeaponCatalogEntry(g.key) ?? getDynamicWeaponByKey(g.key);
      return {
        ...g,
        namePt: meta?.namePt ?? g.key,
        iconUrl: meta?.iconUrl ?? null,
      };
    })
    .sort((a, b) => a.priority - b.priority || a.namePt.localeCompare(b.namePt));

  return {
    profile: state.profile,
    characters,
    weapons,
    artifacts,
    materials,
    goals,
    artifactBucketCount: state.artifactBucketCount,
    updatedAt: Math.max(
      state.profile.updatedAt,
      state.roster.updatedAt,
      state.materials.updatedAt,
      state.goals.updatedAt
    ),
  };
}
