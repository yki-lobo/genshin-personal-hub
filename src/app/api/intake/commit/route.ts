import { NextResponse } from "next/server";
import { IntakeCommitRequestSchema } from "@/lib/schemas/api";
import {
  createEmptyAccountState,
  stripUndefinedDeep,
  type DirtyStateDocs,
  type FullAccountState,
} from "@/lib/shared/account-state";
import { partitionArtifactsIntoBuckets } from "@/lib/shared/artifact-buckets";
import { hydrateAccountForClient } from "@/lib/server/account-presenter";
import {
  getArtifactCatalogEntry,
  getCharacterCatalogEntry,
  getWeaponCatalogEntry,
} from "@/lib/server/genshin-catalog";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const payload = IntakeCommitRequestSchema.parse(body);

    const now = Date.now();
    const state = payload.currentState ?? createEmptyAccountState(now);

    const nextChars = { ...state.roster.characters };
    for (const c of payload.characters) {
      const icon =
        c.icon ??
        nextChars[c.key]?.icon ??
        getCharacterCatalogEntry(c.key)?.iconFilename;
      nextChars[c.key] = stripUndefinedDeep({
        ...c,
        ...(icon ? { icon } : {}),
        source: "vision" as const,
        updatedAt: now,
      });
    }

    const nextWeapons = { ...state.roster.weapons };
    for (const w of payload.weapons) {
      const icon =
        w.icon ??
        nextWeapons[w.id]?.icon ??
        getWeaponCatalogEntry(w.key)?.iconFilename;
      nextWeapons[w.id] = stripUndefinedDeep({
        ...w,
        ...(icon ? { icon } : {}),
        source: "vision" as const,
        updatedAt: now,
      });
    }

    const nextArtifacts = { ...state.artifacts };
    for (const a of payload.artifacts) {
      const icon =
        a.icon ??
        nextArtifacts[a.id]?.icon ??
        getArtifactCatalogEntry(a.setKey)?.slotIcons[a.slotKey];
      nextArtifacts[a.id] = stripUndefinedDeep({
        ...a,
        ...(icon ? { icon } : {}),
        source: "vision" as const,
        updatedAt: now,
      });
    }

    const nextMaterials = { ...state.materials.items };
    for (const m of payload.materials) {
      if (m.count === 0) {
        delete nextMaterials[m.key];
      } else {
        nextMaterials[m.key] = m.count;
      }
    }

    const rosterChanged =
      payload.characters.length > 0 || payload.weapons.length > 0;
    const artifactsChanged = payload.artifacts.length > 0;
    const materialsChanged = payload.materials.length > 0;

    const nextState: FullAccountState = {
      profile: state.profile,
      roster: rosterChanged
        ? {
            characters: nextChars,
            weapons: nextWeapons,
            updatedAt: now,
          }
        : state.roster,
      materials: materialsChanged
        ? {
            items: nextMaterials,
            updatedAt: now,
          }
        : state.materials,
      artifacts: nextArtifacts,
      artifactBucketCount: artifactsChanged
        ? partitionArtifactsIntoBuckets(nextArtifacts, now).length
        : state.artifactBucketCount,
      goals: state.goals,
    };

    const dirtyDocs: DirtyStateDocs = {
      roster: rosterChanged,
      artifacts: artifactsChanged,
      materials: materialsChanged,
    };

    return NextResponse.json({
      ok: true,
      committed: {
        characters: payload.characters.length,
        weapons: payload.weapons.length,
        artifacts: payload.artifacts.length,
        materials: payload.materials.length,
      },
      nextState,
      dirtyDocs,
      account: hydrateAccountForClient(nextState),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
