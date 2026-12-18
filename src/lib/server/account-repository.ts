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
import {
  getAdminDb,
  isAdminFirestoreConfigured,
  isRestFirestoreConfigured,
} from "./firebase-admin";
import {
  restCommitWrites,
  restGetDocument,
  restListStateDocuments,
  restSetDocument,
} from "./firestore-rest";

export interface RepoAccessContext {
  userId: string;
  idToken?: string;
}

export interface FullAccountState {
  profile: FirestoreProfileDoc;
  roster: FirestoreRosterDoc;
  materials: FirestoreMaterialsDoc;
  artifacts: Record<string, GoodArtifact>;
  artifactBucketCount: number;
  goals: FirestoreGoalsDoc;
}

function shouldUseRest(ctx: RepoAccessContext): boolean {
  if (process.env.FIRESTORE_EMULATOR_HOST?.trim()) {
    return false;
  }
  if (ctx.idToken && isRestFirestoreConfigured()) {
    return true;
  }
  if (isAdminFirestoreConfigured()) {
    return false;
  }
  throw new Error(
    "Firestore indisponível: faça login com Google (REST API com token do usuário) ou configure credenciais Admin SDK / Emulador."
  );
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
  ctx: RepoAccessContext
): Promise<FullAccountState> {
  const now = Date.now();
  let profile = createDefaultProfile(now);
  let roster = createDefaultRoster(now);
  let materials = createDefaultMaterials(now);
  let goals = createDefaultGoals(now);
  const artifactBuckets: FirestoreArtifactsBucketDoc[] = [];

  const docsList: Array<{ id: string; data: Record<string, unknown> }> =
    shouldUseRest(ctx)
      ? await restListStateDocuments(ctx.userId, ctx.idToken!)
      : (
          await getAdminDb().collection(`users/${ctx.userId}/state`).get()
        ).docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, unknown>,
        }));

  for (const docEntry of docsList) {
    const id = docEntry.id;
    const raw = docEntry.data;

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

export async function getProfile(
  ctx: RepoAccessContext
): Promise<FirestoreProfileDoc> {
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);
  const raw = shouldUseRest(ctx)
    ? await restGetDocument(paths.profile, ctx.idToken!)
    : (() => getAdminDb().doc(paths.profile).get())().then((snap) =>
        snap.exists ? (snap.data() as Record<string, unknown>) : null
      );

  const data = await raw;
  if (!data) {
    return createDefaultProfile();
  }
  const parsed = FirestoreProfileDocSchema.safeParse(data);
  return parsed.success ? parsed.data : createDefaultProfile();
}

export async function saveProfile(
  ctx: RepoAccessContext,
  profile: FirestoreProfileDoc
): Promise<FirestoreProfileDoc> {
  const validated = FirestoreProfileDocSchema.parse({
    ...profile,
    updatedAt: Date.now(),
  });
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);

  if (shouldUseRest(ctx)) {
    await restSetDocument(
      paths.profile,
      validated as unknown as Record<string, unknown>,
      ctx.idToken!
    );
  } else {
    await getAdminDb().doc(paths.profile).set(validated);
  }
  return validated;
}

export async function getRoster(
  ctx: RepoAccessContext
): Promise<FirestoreRosterDoc> {
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);
  const data = shouldUseRest(ctx)
    ? await restGetDocument(paths.roster, ctx.idToken!)
    : await getAdminDb()
        .doc(paths.roster)
        .get()
        .then((s) => (s.exists ? (s.data() as Record<string, unknown>) : null));

  if (!data) {
    return createDefaultRoster();
  }
  const parsed = FirestoreRosterDocSchema.safeParse(data);
  return parsed.success ? parsed.data : createDefaultRoster();
}

export async function saveRoster(
  ctx: RepoAccessContext,
  roster: FirestoreRosterDoc
): Promise<FirestoreRosterDoc> {
  const validated = FirestoreRosterDocSchema.parse({
    ...roster,
    updatedAt: Date.now(),
  });
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);

  if (shouldUseRest(ctx)) {
    await restSetDocument(
      paths.roster,
      validated as unknown as Record<string, unknown>,
      ctx.idToken!
    );
  } else {
    await getAdminDb().doc(paths.roster).set(validated);
  }
  return validated;
}

export async function getMaterials(
  ctx: RepoAccessContext
): Promise<FirestoreMaterialsDoc> {
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);
  const data = shouldUseRest(ctx)
    ? await restGetDocument(paths.materials, ctx.idToken!)
    : await getAdminDb()
        .doc(paths.materials)
        .get()
        .then((s) => (s.exists ? (s.data() as Record<string, unknown>) : null));

  if (!data) {
    return createDefaultMaterials();
  }
  const parsed = FirestoreMaterialsDocSchema.safeParse(data);
  return parsed.success ? parsed.data : createDefaultMaterials();
}

export async function saveMaterials(
  ctx: RepoAccessContext,
  items: GoodMaterialsMap
): Promise<FirestoreMaterialsDoc> {
  const validated = FirestoreMaterialsDocSchema.parse({
    items,
    updatedAt: Date.now(),
  });
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);

  if (shouldUseRest(ctx)) {
    await restSetDocument(
      paths.materials,
      validated as unknown as Record<string, unknown>,
      ctx.idToken!
    );
  } else {
    await getAdminDb().doc(paths.materials).set(validated);
  }
  return validated;
}

export async function getArtifacts(
  ctx: RepoAccessContext
): Promise<{ items: Record<string, GoodArtifact>; bucketCount: number }> {
  const docsList = shouldUseRest(ctx)
    ? await restListStateDocuments(ctx.userId, ctx.idToken!)
    : (
        await getAdminDb().collection(`users/${ctx.userId}/state`).get()
      ).docs.map((d) => ({
        id: d.id,
        data: d.data() as Record<string, unknown>,
      }));

  const buckets: FirestoreArtifactsBucketDoc[] = [];

  for (const docEntry of docsList) {
    if (/^artifacts_\d+$/.test(docEntry.id)) {
      const parsed = FirestoreArtifactsBucketDocSchema.safeParse(docEntry.data);
      if (parsed.success) buckets.push(parsed.data);
    }
  }

  return {
    items: mergeArtifactBuckets(buckets),
    bucketCount: Math.max(1, buckets.length),
  };
}

export async function saveArtifacts(
  ctx: RepoAccessContext,
  items: Record<string, GoodArtifact>,
  previousBucketCount?: number
): Promise<{ bucketCount: number; updatedAt: number }> {
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);
  const now = Date.now();
  const useRest = shouldUseRest(ctx);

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
    const docIds = useRest
      ? (await restListStateDocuments(ctx.userId, ctx.idToken!)).map((d) => d.id)
      : (
          await getAdminDb().collection(`users/${ctx.userId}/state`).get()
        ).docs.map((d) => d.id);

    existingIndices = docIds
      .map((id) => /^artifacts_(\d+)$/.exec(id))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => Number(m[1]))
      .filter((idx) => idx >= validatedBuckets.length);
  }

  if (useRest) {
    await restCommitWrites(
      validatedBuckets.map((bucket) => ({
        path: paths.artifactsBucket(bucket.bucketIndex),
        data: bucket as unknown as Record<string, unknown>,
      })),
      existingIndices.map((idx) => paths.artifactsBucket(idx)),
      ctx.idToken!
    );
  } else {
    const db = getAdminDb();
    const batch = db.batch();
    for (const bucket of validatedBuckets) {
      batch.set(db.doc(paths.artifactsBucket(bucket.bucketIndex)), bucket);
    }
    for (const obsoleteIndex of existingIndices) {
      batch.delete(db.doc(paths.artifactsBucket(obsoleteIndex)));
    }
    await batch.commit();
  }

  return {
    bucketCount: validatedBuckets.length,
    updatedAt: now,
  };
}

export async function getGoals(
  ctx: RepoAccessContext
): Promise<FirestoreGoalsDoc> {
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);
  const data = shouldUseRest(ctx)
    ? await restGetDocument(paths.goals, ctx.idToken!)
    : await getAdminDb()
        .doc(paths.goals)
        .get()
        .then((s) => (s.exists ? (s.data() as Record<string, unknown>) : null));

  if (!data) {
    return createDefaultGoals();
  }
  const parsed = FirestoreGoalsDocSchema.safeParse(data);
  return parsed.success ? parsed.data : createDefaultGoals();
}

export async function saveGoals(
  ctx: RepoAccessContext,
  items: GoalItem[]
): Promise<FirestoreGoalsDoc> {
  const validated = FirestoreGoalsDocSchema.parse({
    items,
    updatedAt: Date.now(),
  });
  const paths = FIRESTORE_STATE_PATHS(ctx.userId);

  if (shouldUseRest(ctx)) {
    await restSetDocument(
      paths.goals,
      validated as unknown as Record<string, unknown>,
      ctx.idToken!
    );
  } else {
    await getAdminDb().doc(paths.goals).set(validated);
  }
  return validated;
}

export type CharacterPatchMap = Record<string, GoodCharacter>;
export type WeaponPatchMap = Record<string, GoodWeapon>;
