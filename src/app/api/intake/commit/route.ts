import { NextResponse } from "next/server";
import { IntakeCommitRequestSchema } from "@/lib/schemas/api";
import { resolveRequestUser } from "@/lib/server/auth";
import {
  getFullAccountState,
  saveArtifacts,
  saveMaterials,
  saveRoster,
} from "@/lib/server/account-repository";
import { hydrateAccountForClient } from "@/lib/server/account-presenter";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as unknown;
    const payload = IntakeCommitRequestSchema.parse(body);

    const state = await getFullAccountState(user.userId);
    const now = Date.now();

    const nextChars = { ...state.roster.characters };
    for (const c of payload.characters) {
      nextChars[c.key] = {
        ...c,
        source: "vision",
        updatedAt: now,
      };
    }

    const nextWeapons = { ...state.roster.weapons };
    for (const w of payload.weapons) {
      nextWeapons[w.id] = {
        ...w,
        source: "vision",
        updatedAt: now,
      };
    }

    const nextArtifacts = { ...state.artifacts };
    for (const a of payload.artifacts) {
      nextArtifacts[a.id] = {
        ...a,
        source: "vision",
        updatedAt: now,
      };
    }

    const nextMaterials = { ...state.materials.items };
    for (const m of payload.materials) {
      if (m.count === 0) {
        delete nextMaterials[m.key];
      } else {
        nextMaterials[m.key] = m.count;
      }
    }

    const promises: Promise<unknown>[] = [];
    if (payload.characters.length > 0 || payload.weapons.length > 0) {
      promises.push(
        saveRoster(user.userId, {
          characters: nextChars,
          weapons: nextWeapons,
          updatedAt: now,
        })
      );
    }
    if (payload.artifacts.length > 0) {
      promises.push(
        saveArtifacts(user.userId, nextArtifacts, state.artifactBucketCount)
      );
    }
    if (payload.materials.length > 0) {
      promises.push(saveMaterials(user.userId, nextMaterials));
    }

    await Promise.all(promises);

    const updated = await getFullAccountState(user.userId);
    return NextResponse.json({
      ok: true,
      committed: {
        characters: payload.characters.length,
        weapons: payload.weapons.length,
        artifacts: payload.artifacts.length,
        materials: payload.materials.length,
      },
      account: hydrateAccountForClient(updated),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
