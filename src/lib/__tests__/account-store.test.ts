import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAccountMutation,
  createEmptyAccountState,
  stripUndefinedDeep,
} from "@/lib/shared/account-state";

const mockState = vi.hoisted(() => ({
  currentUser: null as { uid: string; email?: string } | null,
  dbInstance: { __fakeDb: true },
  docsByPath: new Map<string, Record<string, unknown>>(),
  getDocsCalls: 0,
  setDocCalls: [] as Array<{ path: string; data: unknown }>,
  batchSetCalls: [] as Array<{ path: string; data: unknown }>,
  batchDeleteCalls: [] as string[],
}));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({
    __type: "collection",
    path: segments.join("/"),
  })),
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    __type: "doc",
    path: segments.join("/"),
  })),
  getDocs: vi.fn(async (colRef: { path: string }) => {
    mockState.getDocsCalls += 1;
    const prefix = `${colRef.path}/`;
    const docs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
    for (const [path, data] of mockState.docsByPath.entries()) {
      if (path.startsWith(prefix)) {
        const id = path.slice(prefix.length);
        if (!id.includes("/")) {
          docs.push({
            id,
            data: () => data,
          });
        }
      }
    }
    return { docs };
  }),
  setDoc: vi.fn(async (docRef: { path: string }, data: Record<string, unknown>) => {
    mockState.setDocCalls.push({ path: docRef.path, data });
    mockState.docsByPath.set(docRef.path, data);
  }),
  writeBatch: vi.fn(() => {
    const pendingSets: Array<{ path: string; data: Record<string, unknown> }> =
      [];
    const pendingDeletes: string[] = [];
    return {
      set(docRef: { path: string }, data: Record<string, unknown>) {
        pendingSets.push({ path: docRef.path, data });
      },
      delete(docRef: { path: string }) {
        pendingDeletes.push(docRef.path);
      },
      async commit() {
        for (const entry of pendingSets) {
          mockState.batchSetCalls.push(entry);
          mockState.docsByPath.set(entry.path, entry.data);
        }
        for (const delPath of pendingDeletes) {
          mockState.batchDeleteCalls.push(delPath);
          mockState.docsByPath.delete(delPath);
        }
      },
    };
  }),
}));

vi.mock("@/lib/client/firebase-client", () => ({
  OperationType: {
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    LIST: "list",
    GET: "get",
    WRITE: "write",
  },
  getFirebaseClientAuth: () => ({
    currentUser: mockState.currentUser,
  }),
  getFirebaseClientDb: () => mockState.dbInstance,
  handleFirestoreError: (err: unknown, op: string, path: string | null) => {
    throw new Error(`MockFirestoreError(${op} ${path}): ${String(err)}`);
  },
}));

import {
  loadAccountStateFromFirestore,
  persistDirtyAccountDocs,
  saveArtifactsDocs,
  saveProfileDoc,
} from "@/lib/client/account-store";

describe("account-state & Client SDK account-store", () => {
  beforeEach(() => {
    mockState.currentUser = null;
    mockState.docsByPath.clear();
    mockState.getDocsCalls = 0;
    mockState.setDocCalls = [];
    mockState.batchSetCalls = [];
    mockState.batchDeleteCalls = [];
  });

  it("stripUndefinedDeep remove chaves undefined aninhadas preservando null e arrays", () => {
    const cleaned = stripUndefinedDeep({
      nickname: "Viajante",
      uid: undefined,
      lastEnkaSync: null,
      nested: {
        favorite: true,
        discard: undefined,
      },
      items: [{ a: 1, b: undefined }, { a: 2 }],
    });

    expect(cleaned).toEqual({
      nickname: "Viajante",
      lastEnkaSync: null,
      nested: { favorite: true },
      items: [{ a: 1 }, { a: 2 }],
    });
    expect("uid" in cleaned).toBe(false);
    expect("discard" in cleaned.nested).toBe(false);
  });

  it("applyAccountMutation executa notas no profile sem uid, upsert/delete e material zero", () => {
    const initial = createEmptyAccountState(1000);
    const noteRes = applyAccountMutation(
      initial,
      { action: "update_profile", patch: { notes: "Focar Selo da Insulação" } },
      2000
    );
    expect(noteRes.dirtyDocs).toEqual({ profile: true });
    expect(noteRes.nextState.profile.notes).toBe("Focar Selo da Insulação");
    expect("uid" in noteRes.nextState.profile).toBe(false);

    const charRes = applyAccountMutation(
      noteRes.nextState,
      {
        action: "upsert_character",
        character: {
          key: "Xiangling",
          level: 80,
          ascension: 5,
          constellation: 4,
          talent: { auto: 1, skill: 6, burst: 8 },
          source: "manual",
        },
      },
      3000
    );
    expect(charRes.dirtyDocs).toEqual({ roster: true });
    expect(charRes.nextState.roster.characters.Xiangling?.constellation).toBe(4);

    const matSet = applyAccountMutation(
      charRes.nextState,
      { action: "set_material", key: "CrownOfInsight", count: 2 },
      4000
    );
    expect(matSet.nextState.materials.items.CrownOfInsight).toBe(2);

    const matZero = applyAccountMutation(
      matSet.nextState,
      { action: "set_material", key: "CrownOfInsight", count: 0 },
      5000
    );
    expect("CrownOfInsight" in matZero.nextState.materials.items).toBe(false);
  });

  it("bloqueia qualquer leitura/escrita antes do auth.currentUser estar autenticado", async () => {
    mockState.currentUser = null;

    await expect(loadAccountStateFromFirestore()).rejects.toThrow(/não autenticado/i);
    await expect(
      saveProfileDoc({
        nickname: "Teste",
        signature: "",
        adventureRank: 55,
        worldLevel: 8,
        server: "America",
        lastEnkaSync: null,
        nextEnkaFetchAt: null,
        notes: "Nota teste",
        updatedAt: Date.now(),
      })
    ).rejects.toThrow(/não autenticado/i);

    expect(mockState.getDocsCalls).toBe(0);
    expect(mockState.setDocCalls).toHaveLength(0);
  });

  it("exige que o path use estritamente auth.currentUser.uid e rejeita divergência", async () => {
    mockState.currentUser = {
      uid: "firebaseUidReal123",
      email: "user@example.com",
    };

    await expect(
      loadAccountStateFromFirestore("user@example.com")
    ).rejects.toThrow(/Divergência/i);
    expect(mockState.getDocsCalls).toBe(0);
  });

  it("retorna defaults válidos quando users/{auth.uid}/state ainda está vazio", async () => {
    mockState.currentUser = { uid: "uidOwner01" };

    const loaded = await loadAccountStateFromFirestore("uidOwner01");
    expect(mockState.getDocsCalls).toBe(1);
    expect(loaded.profile.server).toBe("America");
    expect(loaded.profile.notes).toBe("");
    expect(loaded.roster.characters).toEqual({});
    expect(loaded.artifacts).toEqual({});
    expect(loaded.artifactBucketCount).toBe(1);
  });

  it("saveProfileDoc grava notas em users/{auth.uid}/state/profile sem campo uid undefined", async () => {
    mockState.currentUser = { uid: "uidOwner01" };
    const initial = createEmptyAccountState(1000);
    const { nextState, dirtyDocs } = applyAccountMutation(
      initial,
      { action: "update_profile", patch: { notes: "Minha primeira nota" } },
      2000
    );

    const persisted = await persistDirtyAccountDocs(
      nextState,
      dirtyDocs,
      1,
      "uidOwner01"
    );

    expect(mockState.setDocCalls).toHaveLength(1);
    expect(mockState.setDocCalls[0]?.path).toBe("users/uidOwner01/state/profile");
    const savedPayload = mockState.setDocCalls[0]?.data as Record<string, unknown>;
    expect(savedPayload.notes).toBe("Minha primeira nota");
    expect("uid" in savedPayload).toBe(false);
    expect(persisted.profile.notes).toBe("Minha primeira nota");
  });

  it("saveArtifactsDocs remove undefined opcionais e apaga buckets obsoletos no writeBatch", async () => {
    mockState.currentUser = { uid: "uidOwner01" };
    mockState.docsByPath.set("users/uidOwner01/state/artifacts_1", {
      bucketIndex: 1,
      items: {},
      updatedAt: 100,
    });

    const result = await saveArtifactsDocs(
      {
        art1: {
          id: "art1",
          setKey: "EmblemOfSeveredFate",
          slotKey: "flower",
          level: 20,
          rarity: 5,
          mainStatKey: "hp",
          location: "RaidenShogun",
          lock: true,
          substats: [{ key: "critRate_", value: 10.5 }],
          favorite: undefined,
          discard: undefined,
          elixirCrafted: undefined,
          source: "enka",
          updatedAt: 123,
        },
      },
      2,
      "uidOwner01"
    );

    expect(result.bucketCount).toBe(1);
    expect(mockState.batchSetCalls).toHaveLength(1);
    expect(mockState.batchSetCalls[0]?.path).toBe(
      "users/uidOwner01/state/artifacts_0"
    );
    const writtenArt = (
      mockState.batchSetCalls[0]?.data as {
        items: Record<string, Record<string, unknown>>;
      }
    ).items.art1!;
    expect("favorite" in writtenArt).toBe(false);
    expect(mockState.batchDeleteCalls).toEqual([
      "users/uidOwner01/state/artifacts_1",
    ]);
  });
});
