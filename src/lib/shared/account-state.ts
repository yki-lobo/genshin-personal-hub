import { z } from "zod";
import {
  FirestoreGoalsDocSchema,
  FirestoreMaterialsDocSchema,
  FirestoreProfileDocSchema,
  FirestoreRosterDocSchema,
  GoodArtifactSchema,
  type FirestoreGoalsDoc,
  type FirestoreMaterialsDoc,
  type FirestoreProfileDoc,
  type FirestoreRosterDoc,
  type GoodArtifact,
} from "@/lib/schemas/good-firestore";
import type { AccountMutation } from "@/lib/schemas/api";
import { partitionArtifactsIntoBuckets } from "./artifact-buckets";

export interface FullAccountState {
  profile: FirestoreProfileDoc;
  roster: FirestoreRosterDoc;
  materials: FirestoreMaterialsDoc;
  artifacts: Record<string, GoodArtifact>;
  artifactBucketCount: number;
  goals: FirestoreGoalsDoc;
}

export const FullAccountStateSchema = z.object({
  profile: FirestoreProfileDocSchema,
  roster: FirestoreRosterDocSchema,
  materials: FirestoreMaterialsDocSchema,
  artifacts: z.record(z.string(), GoodArtifactSchema).default({}),
  artifactBucketCount: z.number().int().min(1).default(1),
  goals: FirestoreGoalsDocSchema,
});

export interface DirtyStateDocs {
  profile?: boolean;
  roster?: boolean;
  materials?: boolean;
  artifacts?: boolean;
  goals?: boolean;
}

export function createDefaultProfile(now = Date.now()): FirestoreProfileDoc {
  return {
    nickname: "",
    signature: "",
    adventureRank: 1,
    worldLevel: 0,
    server: "America",
    lastEnkaSync: null,
    nextEnkaFetchAt: null,
    notes: "",
    updatedAt: now,
  };
}

export function createDefaultRoster(now = Date.now()): FirestoreRosterDoc {
  return {
    characters: {},
    weapons: {},
    updatedAt: now,
  };
}

export function createDefaultMaterials(
  now = Date.now()
): FirestoreMaterialsDoc {
  return {
    items: {},
    updatedAt: now,
  };
}

export function createDefaultGoals(now = Date.now()): FirestoreGoalsDoc {
  return {
    items: [],
    updatedAt: now,
  };
}

export function createEmptyAccountState(now = Date.now()): FullAccountState {
  return {
    profile: createDefaultProfile(now),
    roster: createDefaultRoster(now),
    materials: createDefaultMaterials(now),
    artifacts: {},
    artifactBucketCount: 1,
    goals: createDefaultGoals(now),
  };
}

/**
 * Remove recursivamente chaves com valor `undefined` em objetos planos
 * (mantendo `null`, arrays e tipos primitivos). Necessário porque o Firestore
 * Client SDK (`setDoc` / `writeBatch`) rejeita campos `undefined`.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }

  if (value !== null && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const cleaned: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v !== undefined) {
          cleaned[k] = stripUndefinedDeep(v);
        }
      }
      return cleaned as T;
    }
  }

  return value;
}

export function normalizeProfileForWrite(
  profile: FirestoreProfileDoc,
  now = Date.now()
): FirestoreProfileDoc {
  const { uid, ...rest } = profile;
  const trimmedUid = typeof uid === "string" ? uid.trim() : "";
  const candidate = {
    ...rest,
    ...(trimmedUid ? { uid: trimmedUid } : {}),
    updatedAt: now,
  };
  return stripUndefinedDeep(FirestoreProfileDocSchema.parse(candidate));
}

export function applyAccountMutation(
  state: FullAccountState,
  mutation: AccountMutation,
  now = Date.now()
): { nextState: FullAccountState; dirtyDocs: DirtyStateDocs } {
  switch (mutation.action) {
    case "update_profile": {
      const mergedProfile = {
        ...state.profile,
        ...mutation.patch,
      };
      if (
        "uid" in mutation.patch &&
        (!mutation.patch.uid || mutation.patch.uid.trim() === "")
      ) {
        delete mergedProfile.uid;
      }
      return {
        nextState: {
          ...state,
          profile: normalizeProfileForWrite(mergedProfile, now),
        },
        dirtyDocs: { profile: true },
      };
    }

    case "upsert_character": {
      const nextChars = {
        ...state.roster.characters,
        [mutation.character.key]: stripUndefinedDeep({
          ...mutation.character,
          source: mutation.character.source ?? "manual",
          updatedAt: now,
        }),
      };
      return {
        nextState: {
          ...state,
          roster: {
            ...state.roster,
            characters: nextChars,
            updatedAt: now,
          },
        },
        dirtyDocs: { roster: true },
      };
    }

    case "delete_character": {
      const nextChars = { ...state.roster.characters };
      delete nextChars[mutation.key];
      return {
        nextState: {
          ...state,
          roster: {
            ...state.roster,
            characters: nextChars,
            updatedAt: now,
          },
        },
        dirtyDocs: { roster: true },
      };
    }

    case "upsert_weapon": {
      const nextWeapons = {
        ...state.roster.weapons,
        [mutation.weapon.id]: stripUndefinedDeep({
          ...mutation.weapon,
          source: mutation.weapon.source ?? "manual",
          updatedAt: now,
        }),
      };
      return {
        nextState: {
          ...state,
          roster: {
            ...state.roster,
            weapons: nextWeapons,
            updatedAt: now,
          },
        },
        dirtyDocs: { roster: true },
      };
    }

    case "delete_weapon": {
      const nextWeapons = { ...state.roster.weapons };
      delete nextWeapons[mutation.id];
      return {
        nextState: {
          ...state,
          roster: {
            ...state.roster,
            weapons: nextWeapons,
            updatedAt: now,
          },
        },
        dirtyDocs: { roster: true },
      };
    }

    case "upsert_artifact": {
      const nextArtifacts = {
        ...state.artifacts,
        [mutation.artifact.id]: stripUndefinedDeep({
          ...mutation.artifact,
          source: mutation.artifact.source ?? "manual",
          updatedAt: now,
        }),
      };
      return {
        nextState: {
          ...state,
          artifacts: nextArtifacts,
          artifactBucketCount: partitionArtifactsIntoBuckets(
            nextArtifacts,
            now
          ).length,
        },
        dirtyDocs: { artifacts: true },
      };
    }

    case "delete_artifact": {
      const nextArtifacts = { ...state.artifacts };
      delete nextArtifacts[mutation.id];
      return {
        nextState: {
          ...state,
          artifacts: nextArtifacts,
          artifactBucketCount: partitionArtifactsIntoBuckets(
            nextArtifacts,
            now
          ).length,
        },
        dirtyDocs: { artifacts: true },
      };
    }

    case "set_material": {
      const nextItems = { ...state.materials.items };
      if (mutation.count <= 0) {
        delete nextItems[mutation.key];
      } else {
        nextItems[mutation.key] = mutation.count;
      }
      return {
        nextState: {
          ...state,
          materials: {
            items: nextItems,
            updatedAt: now,
          },
        },
        dirtyDocs: { materials: true },
      };
    }

    case "upsert_goal": {
      const existingIdx = state.goals.items.findIndex(
        (g) => g.id === mutation.goal.id
      );
      const nextGoals = [...state.goals.items];
      const cleanGoal = stripUndefinedDeep(mutation.goal);
      if (existingIdx >= 0) {
        nextGoals[existingIdx] = cleanGoal;
      } else {
        nextGoals.push(cleanGoal);
      }
      return {
        nextState: {
          ...state,
          goals: {
            items: nextGoals,
            updatedAt: now,
          },
        },
        dirtyDocs: { goals: true },
      };
    }

    case "delete_goal": {
      const nextGoals = state.goals.items.filter((g) => g.id !== mutation.id);
      return {
        nextState: {
          ...state,
          goals: {
            items: nextGoals,
            updatedAt: now,
          },
        },
        dirtyDocs: { goals: true },
      };
    }
  }
}
