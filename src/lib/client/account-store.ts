"use client";

import {
  collection,
  doc,
  getDocs,
  setDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import {
  FIRESTORE_STATE_PATHS,
  FirestoreArtifactsBucketDocSchema,
  FirestoreGoalsDocSchema,
  FirestoreMaterialsDocSchema,
  FirestoreRosterDocSchema,
  type FirestoreArtifactsBucketDoc,
  type FirestoreGoalsDoc,
  type FirestoreMaterialsDoc,
  type FirestoreProfileDoc,
  type FirestoreRosterDoc,
  type GoalItem,
  type GoodArtifact,
  type GoodMaterialsMap,
} from "@/lib/schemas/good-firestore";
import {
  mergeArtifactBuckets,
  partitionArtifactsIntoBuckets,
} from "@/lib/shared/artifact-buckets";
import {
  createDefaultGoals,
  createDefaultMaterials,
  createDefaultProfile,
  createDefaultRoster,
  normalizeProfileForWrite,
  stripUndefinedDeep,
  type DirtyStateDocs,
  type FullAccountState,
} from "@/lib/shared/account-state";
import {
  OperationType,
  getFirebaseClientAuth,
  getFirebaseClientDb,
  handleFirestoreError,
} from "./firebase-client";

/**
 * Garante que todas as operações no Firestore usem exclusivamente `auth.currentUser.uid`
 * (nunca e-mail, UID do Genshin ou string fixa).
 */
export function requireAuthenticatedUid(expectedUid?: string): string {
  const auth = getFirebaseClientAuth();
  const currentUser = auth?.currentUser ?? null;
  const uid = currentUser?.uid?.trim() ?? "";

  if (!uid || uid.includes("/")) {
    throw new Error(
      "Usuário não autenticado no Firebase Auth. Faça login com Google antes de ler ou gravar no Firestore."
    );
  }

  if (expectedUid !== undefined && expectedUid !== uid) {
    throw new Error(
      "Divergência de usuário autenticado no Firebase Auth. Atualize a página e tente novamente."
    );
  }

  return uid;
}

function requireClientDb(): Firestore {
  const db = getFirebaseClientDb();
  if (!db) {
    throw new Error(
      "Firestore Client SDK não configurado (verifique firebase-applet-config.json ou NEXT_PUBLIC_FIREBASE_*)."
    );
  }
  return db;
}

/**
 * Lê todo o estado compacto em uma única consulta de coleção (`users/{auth.uid}/state`).
 * Documentos ausentes em uma conta recém-criada retornam defaults válidos sem erro.
 */
export async function loadAccountStateFromFirestore(
  expectedUid?: string
): Promise<FullAccountState> {
  const uid = requireAuthenticatedUid(expectedUid);
  const db = requireClientDb();
  const stateCollectionPath = `users/${uid}/state`;

  const now = Date.now();
  let profile = createDefaultProfile(now);
  let roster = createDefaultRoster(now);
  let materials = createDefaultMaterials(now);
  let goals = createDefaultGoals(now);
  const artifactBuckets: FirestoreArtifactsBucketDoc[] = [];

  try {
    const snap = await getDocs(collection(db, "users", uid, "state"));

    for (const docSnap of snap.docs) {
      const id = docSnap.id;
      const raw = docSnap.data();

      if (id === "profile") {
        const parsed = normalizeSafeProfile(raw);
        if (parsed) profile = parsed;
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
        if (parsed.success) artifactBuckets.push(parsed.data);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, stateCollectionPath);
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

function normalizeSafeProfile(raw: unknown): FirestoreProfileDoc | null {
  try {
    const maybeObj =
      raw && typeof raw === "object" ? (raw as FirestoreProfileDoc) : null;
    if (!maybeObj) return null;
    return normalizeProfileForWrite(
      maybeObj,
      typeof maybeObj.updatedAt === "number" ? maybeObj.updatedAt : Date.now()
    );
  } catch {
    return null;
  }
}

export async function saveProfileDoc(
  profile: FirestoreProfileDoc,
  expectedUid?: string
): Promise<FirestoreProfileDoc> {
  const uid = requireAuthenticatedUid(expectedUid);
  const db = requireClientDb();
  const path = FIRESTORE_STATE_PATHS(uid).profile;
  const validated = normalizeProfileForWrite(profile, Date.now());

  try {
    await setDoc(doc(db, "users", uid, "state", "profile"), validated);
    return validated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveRosterDoc(
  roster: FirestoreRosterDoc,
  expectedUid?: string
): Promise<FirestoreRosterDoc> {
  const uid = requireAuthenticatedUid(expectedUid);
  const db = requireClientDb();
  const path = FIRESTORE_STATE_PATHS(uid).roster;
  const validated = stripUndefinedDeep(
    FirestoreRosterDocSchema.parse({
      ...roster,
      updatedAt: Date.now(),
    })
  );

  try {
    await setDoc(doc(db, "users", uid, "state", "roster"), validated);
    return validated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveMaterialsDoc(
  items: GoodMaterialsMap,
  expectedUid?: string
): Promise<FirestoreMaterialsDoc> {
  const uid = requireAuthenticatedUid(expectedUid);
  const db = requireClientDb();
  const path = FIRESTORE_STATE_PATHS(uid).materials;
  const validated = stripUndefinedDeep(
    FirestoreMaterialsDocSchema.parse({
      items,
      updatedAt: Date.now(),
    })
  );

  try {
    await setDoc(doc(db, "users", uid, "state", "materials"), validated);
    return validated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveGoalsDoc(
  items: GoalItem[],
  expectedUid?: string
): Promise<FirestoreGoalsDoc> {
  const uid = requireAuthenticatedUid(expectedUid);
  const db = requireClientDb();
  const path = FIRESTORE_STATE_PATHS(uid).goals;
  const validated = stripUndefinedDeep(
    FirestoreGoalsDocSchema.parse({
      items,
      updatedAt: Date.now(),
    })
  );

  try {
    await setDoc(doc(db, "users", uid, "state", "goals"), validated);
    return validated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveArtifactsDocs(
  items: Record<string, GoodArtifact>,
  previousBucketCount: number,
  expectedUid?: string
): Promise<{ bucketCount: number; updatedAt: number }> {
  const uid = requireAuthenticatedUid(expectedUid);
  const db = requireClientDb();
  const paths = FIRESTORE_STATE_PATHS(uid);
  const now = Date.now();

  const buckets = partitionArtifactsIntoBuckets(items, now);
  const validatedBuckets = buckets.map((bucket) =>
    stripUndefinedDeep(FirestoreArtifactsBucketDocSchema.parse(bucket))
  );

  const batch = writeBatch(db);
  for (const bucket of validatedBuckets) {
    batch.set(
      doc(db, "users", uid, "state", `artifacts_${bucket.bucketIndex}`),
      bucket
    );
  }
  for (let idx = validatedBuckets.length; idx < previousBucketCount; idx++) {
    batch.delete(doc(db, "users", uid, "state", `artifacts_${idx}`));
  }

  try {
    await batch.commit();
    return {
      bucketCount: validatedBuckets.length,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, paths.artifactsBucket(0));
  }
}

export async function persistDirtyAccountDocs(
  state: FullAccountState,
  dirtyDocs: DirtyStateDocs,
  previousBucketCount: number,
  expectedUid?: string
): Promise<FullAccountState> {
  const uid = requireAuthenticatedUid(expectedUid);
  let nextProfile = state.profile;
  let nextRoster = state.roster;
  let nextMaterials = state.materials;
  let nextGoals = state.goals;
  let nextBucketCount = state.artifactBucketCount;

  const tasks: Promise<void>[] = [];

  if (dirtyDocs.profile) {
    tasks.push(
      saveProfileDoc(state.profile, uid).then((saved) => {
        nextProfile = saved;
      })
    );
  }

  if (dirtyDocs.roster) {
    tasks.push(
      saveRosterDoc(state.roster, uid).then((saved) => {
        nextRoster = saved;
      })
    );
  }

  if (dirtyDocs.materials) {
    tasks.push(
      saveMaterialsDoc(state.materials.items, uid).then((saved) => {
        nextMaterials = saved;
      })
    );
  }

  if (dirtyDocs.goals) {
    tasks.push(
      saveGoalsDoc(state.goals.items, uid).then((saved) => {
        nextGoals = saved;
      })
    );
  }

  if (dirtyDocs.artifacts) {
    tasks.push(
      saveArtifactsDocs(state.artifacts, previousBucketCount, uid).then(
        (res) => {
          nextBucketCount = res.bucketCount;
        }
      )
    );
  }

  await Promise.all(tasks);

  return {
    ...state,
    profile: nextProfile,
    roster: nextRoster,
    materials: nextMaterials,
    goals: nextGoals,
    artifactBucketCount: Math.max(1, nextBucketCount),
  };
}
