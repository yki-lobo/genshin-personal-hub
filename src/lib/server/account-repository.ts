import "server-only";

import {
  FIRESTORE_STATE_PATHS,
  FirestoreArtifactsBucketDocSchema,
  FirestoreGoalsDocSchema,
  FirestoreMaterialsDocSchema,
  FirestoreProfileDocSchema,
  FirestoreRosterDocSchema,
  type FirestoreArtifactsBucketDoc,
  type FirestoreGoalsDoc,
  type FirestoreMaterialsDoc,
  type FirestoreProfileDoc,
  type FirestoreRosterDoc,
  type GoalItem,
  type GoodArtifact,
  type GoodCharacter,
  type GoodMaterialsMap,
  type GoodWeapon,
} from "@/lib/schemas/good-firestore";
import {
  mergeArtifactBuckets,
  partitionArtifactsIntoBuckets,
} from "@/lib/shared/artifact-buckets";
import { getAdminDb } from "./firebase-admin";

export interface FullAccountState {
  profile: FirestoreProfileDoc;
  roster: FirestoreRosterDoc;
  materials: FirestoreMaterialsDoc;
  artifacts: Record<string, GoodArtifact>;
  artifactBucketCount: number;
  goals: FirestoreGoalsDoc;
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

export function createDefaultMaterials(now = Date.now()): FirestoreMaterialsDoc {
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

/**
 * Lê todo o estado da conta em uma única consulta de coleção (`users/{userId}/state`),
 * minimizando leituras no Firestore Free Tier.
 */
export async function getFullAccountState(
  userId: string
): Promise<FullAccountState> {
  const db = getAdminDb();
  const snapshot = await db.collection(`users/${userId}/state`).get();
  const now = Date.now();

  let profile = createDefaultProfile(now);
  let roster = createDefaultRoster(now);
  let materials = createDefaultMaterials(now);
  let goals = createDefaultGoals(now);
  const artifactBuckets: FirestoreArtifactsBucketDoc[] = [];

  for (const docSnap of snapshot.docs) {
    const id = docSnap.id;
    const raw = docSnap.data();

    if (id === "profile") {
      const parsed = FirestoreProfileDocSchema.safeParse(raw);
      if (parsed.success) profile = parsed.data;
    } else if (id === "roster") {
      const parsed = FirestoreRosterDocSchema.safeParse(raw);
      if (parsed.success) roster = parsed.data;
    } else if (id === "materials") {
      const parsed = FirestoreMaterialsDocSchema.safeParse(raw);
      if (parsed.success) materials = parsed.data;
    } else if (id === "goals") {
      const parsed = FirestoreGoalsDocSchema.safeParse(raw);
      if (parsed.success) goals = parsed.data;
    } else if (/^artifacts_\d+$/.test(id)) {
      const parsed = FirestoreArtifactsBucketDocSchema.safeParse(raw);
      if (parsed.success) {
        artifactBuckets.push(parsed.data);
      }
    }
  }

  return {
    profile,
    roster,
    materials,
    artifacts: mergeArtifactBuckets(artifactBuckets),
    artifactBucketCount: Math.max(1, artifactBuckets.length),
    goals,
  };
}

export async function getProfile(userId: string): Promise<FirestoreProfileDoc> {
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  const snap = await db.doc(paths.profile).get();
  if (!snap.exists) {
    return createDefaultProfile();
  }
  const parsed = FirestoreProfileDocSchema.safeParse(snap.data());
  return parsed.success ? parsed.data : createDefaultProfile();
}

export async function saveProfile(
  userId: string,
  profile: FirestoreProfileDoc
): Promise<FirestoreProfileDoc> {
  const validated = FirestoreProfileDocSchema.parse({
    ...profile,
    updatedAt: Date.now(),
  });
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  await db.doc(paths.profile).set(validated);
  return validated;
}

export async function getRoster(userId: string): Promise<FirestoreRosterDoc> {
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  const snap = await db.doc(paths.roster).get();
  if (!snap.exists) {
    return createDefaultRoster();
  }
  const parsed = FirestoreRosterDocSchema.safeParse(snap.data());
  return parsed.success ? parsed.data : createDefaultRoster();
}

export async function saveRoster(
  userId: string,
  roster: FirestoreRosterDoc
): Promise<FirestoreRosterDoc> {
  const validated = FirestoreRosterDocSchema.parse({
    ...roster,
    updatedAt: Date.now(),
  });
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  await db.doc(paths.roster).set(validated);
  return validated;
}

export async function getMaterials(
  userId: string
): Promise<FirestoreMaterialsDoc> {
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  const snap = await db.doc(paths.materials).get();
  if (!snap.exists) {
    return createDefaultMaterials();
  }
  const parsed = FirestoreMaterialsDocSchema.safeParse(snap.data());
  return parsed.success ? parsed.data : createDefaultMaterials();
}

export async function saveMaterials(
  userId: string,
  items: GoodMaterialsMap
): Promise<FirestoreMaterialsDoc> {
  const validated = FirestoreMaterialsDocSchema.parse({
    items,
    updatedAt: Date.now(),
  });
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  await db.doc(paths.materials).set(validated);
  return validated;
}

export async function getArtifacts(
  userId: string
): Promise<{ items: Record<string, GoodArtifact>; bucketCount: number }> {
  const db = getAdminDb();
  const snap = await db.collection(`users/${userId}/state`).get();
  const buckets: FirestoreArtifactsBucketDoc[] = [];

  for (const docSnap of snap.docs) {
    if (/^artifacts_\d+$/.test(docSnap.id)) {
      const parsed = FirestoreArtifactsBucketDocSchema.safeParse(docSnap.data());
      if (parsed.success) buckets.push(parsed.data);
    }
  }

  return {
    items: mergeArtifactBuckets(buckets),
    bucketCount: Math.max(1, buckets.length),
  };
}

export async function saveArtifacts(
  userId: string,
  items: Record<string, GoodArtifact>,
  previousBucketCount?: number
): Promise<{ bucketCount: number; updatedAt: number }> {
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  const now = Date.now();

  const buckets = partitionArtifactsIntoBuckets(items, now);
  const validatedBuckets = buckets.map((b) =>
    FirestoreArtifactsBucketDocSchema.parse(b)
  );

  // Descobre buckets antigos caso o chamador não tenha informado
  let existingIndices: number[] = [];
  if (typeof previousBucketCount === "number") {
    for (let i = validatedBuckets.length; i < previousBucketCount; i++) {
      existingIndices.push(i);
    }
  } else {
    const stateSnap = await db.collection(`users/${userId}/state`).get();
    existingIndices = stateSnap.docs
      .map((d) => /^artifacts_(\d+)$/.exec(d.id))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => Number(m[1]))
      .filter((idx) => idx >= validatedBuckets.length);
  }

  const batch = db.batch();
  for (const bucket of validatedBuckets) {
    batch.set(db.doc(paths.artifactsBucket(bucket.bucketIndex)), bucket);
  }
  for (const obsoleteIndex of existingIndices) {
    batch.delete(db.doc(paths.artifactsBucket(obsoleteIndex)));
  }

  await batch.commit();

  return {
    bucketCount: validatedBuckets.length,
    updatedAt: now,
  };
}

export async function getGoals(userId: string): Promise<FirestoreGoalsDoc> {
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  const snap = await db.doc(paths.goals).get();
  if (!snap.exists) {
    return createDefaultGoals();
  }
  const parsed = FirestoreGoalsDocSchema.safeParse(snap.data());
  return parsed.success ? parsed.data : createDefaultGoals();
}

export async function saveGoals(
  userId: string,
  items: GoalItem[]
): Promise<FirestoreGoalsDoc> {
  const validated = FirestoreGoalsDocSchema.parse({
    items,
    updatedAt: Date.now(),
  });
  const db = getAdminDb();
  const paths = FIRESTORE_STATE_PATHS(userId);
  await db.doc(paths.goals).set(validated);
  return validated;
}

export type CharacterPatchMap = Record<string, GoodCharacter>;
export type WeaponPatchMap = Record<string, GoodWeapon>;
