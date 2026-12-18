import { NextResponse } from "next/server";
import { AccountMutationSchema } from "@/lib/schemas/api";
import { resolveRequestUser } from "@/lib/server/auth";
import {
  getFullAccountState,
  saveArtifacts,
  saveGoals,
  saveMaterials,
  saveProfile,
  saveRoster,
} from "@/lib/server/account-repository";
import { hydrateAccountForClient } from "@/lib/server/account-presenter";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const state = await getFullAccountState(user.userId);
    return NextResponse.json({
      userId: user.userId,
      authMode: user.mode,
      account: hydrateAccountForClient(state),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as unknown;
    const mutation = AccountMutationSchema.parse(body);

    const state = await getFullAccountState(user.userId);
    const now = Date.now();

    switch (mutation.action) {
      case "update_profile": {
        await saveProfile(user.userId, {
          ...state.profile,
          ...mutation.patch,
          updatedAt: now,
        });
        break;
      }
      case "upsert_character": {
        const nextChars = {
          ...state.roster.characters,
          [mutation.character.key]: {
            ...mutation.character,
            source: mutation.character.source ?? "manual",
            updatedAt: now,
          },
        };
        await saveRoster(user.userId, {
          ...state.roster,
          characters: nextChars,
          updatedAt: now,
        });
        break;
      }
      case "delete_character": {
        const nextChars = { ...state.roster.characters };
        delete nextChars[mutation.key];
        await saveRoster(user.userId, {
          ...state.roster,
          characters: nextChars,
          updatedAt: now,
        });
        break;
      }
      case "upsert_weapon": {
        const nextWeapons = {
          ...state.roster.weapons,
          [mutation.weapon.id]: {
            ...mutation.weapon,
            source: mutation.weapon.source ?? "manual",
            updatedAt: now,
          },
        };
        await saveRoster(user.userId, {
          ...state.roster,
          weapons: nextWeapons,
          updatedAt: now,
        });
        break;
      }
      case "delete_weapon": {
        const nextWeapons = { ...state.roster.weapons };
        delete nextWeapons[mutation.id];
        await saveRoster(user.userId, {
          ...state.roster,
          weapons: nextWeapons,
          updatedAt: now,
        });
        break;
      }
      case "upsert_artifact": {
        const nextArtifacts = {
          ...state.artifacts,
          [mutation.artifact.id]: {
            ...mutation.artifact,
            source: mutation.artifact.source ?? "manual",
            updatedAt: now,
          },
        };
        await saveArtifacts(
          user.userId,
          nextArtifacts,
          state.artifactBucketCount
        );
        break;
      }
      case "delete_artifact": {
        const nextArtifacts = { ...state.artifacts };
        delete nextArtifacts[mutation.id];
        await saveArtifacts(
          user.userId,
          nextArtifacts,
          state.artifactBucketCount
        );
        break;
      }
      case "set_material": {
        const nextItems = { ...state.materials.items };
        if (mutation.count === 0) {
          delete nextItems[mutation.key];
        } else {
          nextItems[mutation.key] = mutation.count;
        }
        await saveMaterials(user.userId, nextItems);
        break;
      }
      case "upsert_goal": {
        const existingIdx = state.goals.items.findIndex(
          (g) => g.id === mutation.goal.id
        );
        const nextGoals = [...state.goals.items];
        if (existingIdx >= 0) {
          nextGoals[existingIdx] = mutation.goal;
        } else {
          nextGoals.push(mutation.goal);
        }
        await saveGoals(user.userId, nextGoals);
        break;
      }
      case "delete_goal": {
        const nextGoals = state.goals.items.filter((g) => g.id !== mutation.id);
        await saveGoals(user.userId, nextGoals);
        break;
      }
    }

    const updated = await getFullAccountState(user.userId);
    return NextResponse.json({
      ok: true,
      account: hydrateAccountForClient(updated),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
