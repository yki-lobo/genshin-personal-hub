import { NextResponse } from "next/server";
import { GoodImportRequestSchema } from "@/lib/schemas/api";
import {
  GoodExportFullSchema,
  type GoodArtifact,
  type GoodCharacter,
  type GoodMaterialsMap,
  type GoodWeapon,
} from "@/lib/schemas/good-firestore";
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

function artifactFingerprint(
  a: Omit<GoodArtifact, "id" | "source" | "updatedAt">
) {
  const subs = a.substats
    .map((s) => `${s.key}:${s.value}`)
    .sort()
    .join("|");
  return `${a.setKey}::${a.slotKey}::${a.rarity}::${a.mainStatKey}::${a.level}::${subs}`;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const req = GoodImportRequestSchema.parse(body);

    const parsedGood = GoodExportFullSchema.parse(req.payload);
    const now = Date.now();
    const current = req.currentState ?? createEmptyAccountState(now);

    const importedCounts = {
      characters: parsedGood.characters?.length ?? 0,
      weapons: parsedGood.weapons?.length ?? 0,
      artifacts: parsedGood.artifacts?.length ?? 0,
      materials: parsedGood.materials
        ? Object.keys(parsedGood.materials).length
        : 0,
    };

    if (req.dryRun) {
      return NextResponse.json({
        ok: true,
        dryRun: true,
        version: parsedGood.version,
        source: parsedGood.source,
        importedCounts,
        currentCounts: {
          characters: Object.keys(current.roster.characters).length,
          weapons: Object.keys(current.roster.weapons).length,
          artifacts: Object.keys(current.artifacts).length,
          materials: Object.keys(current.materials.items).length,
        },
      });
    }

    const nextChars: Record<string, GoodCharacter> =
      req.mode === "replace" && parsedGood.characters !== undefined
        ? {}
        : { ...current.roster.characters };
    const nextWeapons: Record<string, GoodWeapon> =
      req.mode === "replace" && parsedGood.weapons !== undefined
        ? {}
        : { ...current.roster.weapons };
    const nextArtifacts: Record<string, GoodArtifact> =
      req.mode === "replace" && parsedGood.artifacts !== undefined
        ? {}
        : { ...current.artifacts };
    let nextMaterials: GoodMaterialsMap =
      req.mode === "replace" && parsedGood.materials !== undefined
        ? {}
        : { ...current.materials.items };

    if (parsedGood.characters) {
      for (const c of parsedGood.characters) {
        const icon =
          nextChars[c.key]?.icon ??
          getCharacterCatalogEntry(c.key)?.iconFilename;
        nextChars[c.key] = stripUndefinedDeep({
          ...c,
          ...(icon ? { icon } : {}),
          source: "import" as const,
          updatedAt: now,
        });
      }
    }

    if (parsedGood.weapons) {
      const existingByKeyLoc = new Map<string, string>();
      if (req.mode === "merge") {
        for (const [id, w] of Object.entries(nextWeapons)) {
          if (w.location) {
            existingByKeyLoc.set(`${w.key}::${w.location}`, id);
          }
        }
      }
      parsedGood.weapons.forEach((w, idx) => {
        const matchedId = w.location
          ? existingByKeyLoc.get(`${w.key}::${w.location}`)
          : undefined;
        const id = matchedId ?? `import_w_${w.key}_${idx}_${now}`;
        const icon =
          (matchedId ? nextWeapons[matchedId]?.icon : undefined) ??
          getWeaponCatalogEntry(w.key)?.iconFilename;
        nextWeapons[id] = stripUndefinedDeep({
          ...w,
          id,
          ...(icon ? { icon } : {}),
          source: "import" as const,
          updatedAt: now,
        });
      });
    }

    if (parsedGood.artifacts) {
      const existingByFp = new Map<string, string>();
      if (req.mode === "merge") {
        for (const [id, a] of Object.entries(nextArtifacts)) {
          existingByFp.set(artifactFingerprint(a), id);
        }
      }
      parsedGood.artifacts.forEach((a, idx) => {
        const fp = artifactFingerprint(a);
        const matchedId = existingByFp.get(fp);
        const id = matchedId ?? `import_a_${a.setKey}_${a.slotKey}_${idx}_${now}`;
        const icon =
          (matchedId ? nextArtifacts[matchedId]?.icon : undefined) ??
          getArtifactCatalogEntry(a.setKey)?.slotIcons[a.slotKey];
        nextArtifacts[id] = stripUndefinedDeep({
          ...a,
          id,
          ...(icon ? { icon } : {}),
          source: "import" as const,
          updatedAt: now,
        });
      });
    }

    if (parsedGood.materials) {
      if (req.mode === "replace") {
        nextMaterials = { ...parsedGood.materials };
      } else {
        for (const [k, count] of Object.entries(parsedGood.materials)) {
          if (count <= 0) {
            delete nextMaterials[k];
          } else {
            nextMaterials[k] = count;
          }
        }
      }
    }

    const rosterChanged =
      parsedGood.characters !== undefined || parsedGood.weapons !== undefined;
    const artifactsChanged = parsedGood.artifacts !== undefined;
    const materialsChanged = parsedGood.materials !== undefined;

    const nextState: FullAccountState = {
      profile: current.profile,
      roster: rosterChanged
        ? {
            characters: nextChars,
            weapons: nextWeapons,
            updatedAt: now,
          }
        : current.roster,
      materials: materialsChanged
        ? {
            items: nextMaterials,
            updatedAt: now,
          }
        : current.materials,
      artifacts: nextArtifacts,
      artifactBucketCount: artifactsChanged
        ? partitionArtifactsIntoBuckets(nextArtifacts, now).length
        : current.artifactBucketCount,
      goals: current.goals,
    };

    const dirtyDocs: DirtyStateDocs = {
      roster: rosterChanged,
      artifacts: artifactsChanged,
      materials: materialsChanged,
    };

    return NextResponse.json({
      ok: true,
      dryRun: false,
      mode: req.mode,
      importedCounts,
      nextState,
      dirtyDocs,
      account: hydrateAccountForClient(nextState),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
