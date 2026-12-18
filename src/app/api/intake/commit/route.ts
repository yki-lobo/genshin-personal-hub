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
      nextChars[c.key] = stripUndefinedDeep({
        ...c,
        source: "vision" as const,
        updatedAt: now,
      });
    }

    const nextWeapons = { ...state.roster.weapons };
    for (const w of payload.weapons) {
      nextWeapons[w.id] = stripUndefinedDeep({
        ...w,
        source: "vision" as const,
        updatedAt: now,
      });
    }

    const nextArtifacts = { ...state.artifacts };
    for (const a of payload.artifacts) {
      nextArtifacts[a.id] = stripUndefinedDeep({
        ...a,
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
