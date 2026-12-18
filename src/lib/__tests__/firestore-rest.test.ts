import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fromFirestoreFields,
  fromFirestoreValue,
  toFirestoreFields,
  toFirestoreValue,
} from "@/lib/server/firestore-rest";
import { verifyIdTokenWithIdentityToolkit } from "@/lib/server/auth";
import { getFirebaseWebConfig } from "@/lib/shared/firebase-config";

describe("firestore-rest & zero-private-key auth helpers", () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const originalDbId = process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    } else {
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY = originalApiKey;
    }
    if (originalDbId === undefined) {
      delete process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID;
    } else {
      process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID = originalDbId;
    }
  });

  it("converte ida e volta entre objetos JS/GOOD e Firestore REST Values", () => {
    const sample = {
      uid: "601234567",
      adventureRank: 58,
      critRate: 10.5,
      lastEnkaSync: null,
      active: true,
      optionalSkipped: undefined,
      substats: [
        { key: "critRate_", value: 10.5 },
        { key: "eleMas", value: 42 },
      ],
      nested: {
        emptyArr: [],
      },
    };

    expect(toFirestoreValue(58)).toEqual({ integerValue: "58" });
    expect(toFirestoreValue(10.5)).toEqual({ doubleValue: 10.5 });
    expect(toFirestoreValue(null)).toEqual({ nullValue: null });
    expect(toFirestoreValue(true)).toEqual({ booleanValue: true });
    expect(fromFirestoreValue({ integerValue: "58" })).toBe(58);

    const fields = toFirestoreFields(sample);
    expect("optionalSkipped" in fields).toBe(false);

    const roundTrip = fromFirestoreFields(fields);
    expect(roundTrip).toEqual({
      uid: "601234567",
      adventureRank: 58,
      critRate: 10.5,
      lastEnkaSync: null,
      active: true,
      substats: [
        { key: "critRate_", value: 10.5 },
        { key: "eleMas", value: 42 },
      ],
      nested: {
        emptyArr: [],
      },
    });
  });

  it("lê config do Firebase priorizando env NEXT_PUBLIC_FIREBASE_* com fallback para firebase-applet-config.json", () => {
    delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    delete process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID;

    const fallbackCfg = getFirebaseWebConfig();
    expect(fallbackCfg.firestoreDatabaseId).toBe("(default)");

    process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "AIza-test-override";
    process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID = "custom-db";
    const overrideCfg = getFirebaseWebConfig();
    expect(overrideCfg.apiKey).toBe("AIza-test-override");
    expect(overrideCfg.firestoreDatabaseId).toBe("custom-db");
  });

  it("valida token Google via Identity Toolkit REST exigindo emailVerified=true", async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          users: [
            {
              localId: "uid-123",
              email: "player@example.com",
              emailVerified: true,
            },
          ],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const ok = await verifyIdTokenWithIdentityToolkit("tok", "api-key");
    expect(ok).toEqual({
      userId: "uid-123",
      email: "player@example.com",
      emailVerified: true,
    });

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          users: [
            {
              localId: "uid-unverified",
              email: "unverified@example.com",
              emailVerified: false,
            },
          ],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    await expect(
      verifyIdTokenWithIdentityToolkit("tok", "api-key")
    ).rejects.toMatchObject({ status: 403 });

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "INVALID_ID_TOKEN" } }), {
        status: 400,
      })
    ) as unknown as typeof fetch;

    await expect(
      verifyIdTokenWithIdentityToolkit("bad-tok", "api-key")
    ).rejects.toMatchObject({ status: 401 });
  });
});
