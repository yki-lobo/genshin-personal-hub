import { describe, expect, it } from "vitest";
import { createEmptyAccountState } from "@/lib/shared/account-state";
import { POST as hydratePost } from "@/app/api/account/hydrate/route";
import { POST as plannerPost } from "@/app/api/planner/calculate/route";
import { POST as goodExportPost } from "@/app/api/good/export/route";
import { POST as goodImportPost } from "@/app/api/good/import/route";
import { POST as intakeCommitPost } from "@/app/api/intake/commit/route";
import { POST as enkaSyncPost } from "@/app/api/sync/enka/route";

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("stateless API route handlers (zero server Firestore dependency)", () => {
  it("POST /api/account/hydrate hidrata nomes PT-BR e ícones Yatta sem Firestore", async () => {
    const state = createEmptyAccountState(1000);
    state.roster.characters.Xiangling = {
      key: "Xiangling",
      level: 80,
      ascension: 5,
      constellation: 4,
      talent: { auto: 1, skill: 6, burst: 9 },
      source: "manual",
      updatedAt: 1000,
    };

    const res = await hydratePost(
      jsonRequest("http://localhost/api/account/hydrate", { state })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      account: { characters: Array<{ key: string; namePt: string; iconUrl: string | null }> };
    };
    expect(json.ok).toBe(true);
    expect(json.account.characters[0]?.namePt).toBe("Xiangling");
    expect(json.account.characters[0]?.iconUrl).toContain(
      "https://gi.yatta.moe/assets/UI/"
    );
  });

  it("POST /api/planner/calculate calcula custos determinísticos com metas e materiais do body", async () => {
    const res = await plannerPost(
      jsonRequest("http://localhost/api/planner/calculate", {
        goals: [
          {
            id: "g1",
            type: "character",
            key: "Xiangling",
            currentLevel: 70,
            targetLevel: 80,
            currentAscension: 4,
            targetAscension: 5,
            priority: 1,
            active: true,
          },
        ],
        materials: { Mora: 10000 },
        dayOfWeek: 1,
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      plan: { activeGoalsCount: number; materials: Array<{ goodKey: string; missing: number }> };
    };
    expect(json.ok).toBe(true);
    expect(json.plan.activeGoalsCount).toBe(1);
    const mora = json.plan.materials.find((m) => m.goodKey === "Mora");
    expect(mora?.missing).toBe(90000);
  });

  it("POST /api/good/export e POST /api/good/import executam roundtrip stateless", async () => {
    const baseState = createEmptyAccountState(1000);
    baseState.roster.characters.HuTao = {
      key: "HuTao",
      level: 90,
      ascension: 6,
      constellation: 1,
      talent: { auto: 10, skill: 10, burst: 8 },
      source: "manual",
      updatedAt: 1000,
    };
    baseState.materials.items.CrownOfInsight = 5;

    const exportRes = await goodExportPost(
      jsonRequest("http://localhost/api/good/export", {
        target: "full",
        accountState: baseState,
      })
    );
    expect(exportRes.status).toBe(200);
    const exportedJson = (await exportRes.json()) as {
      format: string;
      characters: unknown[];
      materials: Record<string, number>;
    };
    expect(exportedJson.format).toBe("GOOD");
    expect(exportedJson.characters).toHaveLength(1);
    expect(exportedJson.materials.CrownOfInsight).toBe(5);

    const dryRunRes = await goodImportPost(
      jsonRequest("http://localhost/api/good/import", {
        payload: exportedJson,
        mode: "merge",
        dryRun: true,
        currentState: createEmptyAccountState(1000),
      })
    );
    expect(dryRunRes.status).toBe(200);
    const dryJson = (await dryRunRes.json()) as {
      dryRun: boolean;
      importedCounts: { characters: number; materials: number };
    };
    expect(dryJson.dryRun).toBe(true);
    expect(dryJson.importedCounts.characters).toBe(1);
    expect(dryJson.importedCounts.materials).toBe(1);

    const applyRes = await goodImportPost(
      jsonRequest("http://localhost/api/good/import", {
        payload: exportedJson,
        mode: "merge",
        dryRun: false,
        currentState: createEmptyAccountState(1000),
      })
    );
    expect(applyRes.status).toBe(200);
    const applyJson = (await applyRes.json()) as {
      dirtyDocs: { roster: boolean; materials: boolean };
      nextState: { roster: { characters: Record<string, unknown> } };
    };
    expect(applyJson.dirtyDocs.roster).toBe(true);
    expect(applyJson.dirtyDocs.materials).toBe(true);
    expect(applyJson.nextState.roster.characters.HuTao).toBeDefined();
  });

  it("POST /api/intake/commit retorna nextState e dirtyDocs sem tocar no Firestore", async () => {
    const res = await intakeCommitPost(
      jsonRequest("http://localhost/api/intake/commit", {
        characters: [],
        weapons: [
          {
            id: "vis_w_1",
            key: "TheCatch",
            level: 90,
            ascension: 6,
            refinement: 5,
            location: "Xiangling",
            lock: true,
          },
        ],
        artifacts: [],
        materials: [{ key: "Mora", count: 50000 }],
        currentState: createEmptyAccountState(1000),
      })
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      committed: { weapons: number; materials: number };
      dirtyDocs: { roster: boolean; artifacts: boolean; materials: boolean };
      nextState: { materials: { items: Record<string, number> } };
    };
    expect(json.ok).toBe(true);
    expect(json.committed.weapons).toBe(1);
    expect(json.dirtyDocs.roster).toBe(true);
    expect(json.dirtyDocs.artifacts).toBe(false);
    expect(json.dirtyDocs.materials).toBe(true);
    expect(json.nextState.materials.items.Mora).toBe(50000);
  });

  it("POST /api/sync/enka respeita TTL ativo (429 cooldown_active) a partir de currentProfile", async () => {
    const currentProfile = createEmptyAccountState(Date.now()).profile;
    currentProfile.uid = "600000001";
    currentProfile.nextEnkaFetchAt = Date.now() + 45_000;

    const res = await enkaSyncPost(
      jsonRequest("http://localhost/api/sync/enka", {
        uid: "600000001",
        currentProfile,
      })
    );
    expect(res.status).toBe(429);
    const json = (await res.json()) as { code: string; remainingSeconds: number };
    expect(json.code).toBe("cooldown_active");
    expect(json.remainingSeconds).toBeGreaterThan(0);
  });
});
