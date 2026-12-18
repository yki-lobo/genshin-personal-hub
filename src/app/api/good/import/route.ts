import { NextResponse } from "next/server";
import { GoodImportRequestSchema } from "@/lib/schemas/api";
import {
  GoodExportFullSchema,
  type GoodArtifact,
  type GoodCharacter,
  type GoodMaterialsMap,
  type GoodWeapon,
} from "@/lib/schemas/good-firestore";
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

function artifactFingerprint(a: Omit<GoodArtifact, "id" | "source" | "updatedAt">) {
  const subs = a.substats
    .map((s) => `${s.key}:${s.value}`)
    .sort()
    .join("|");
  return `${a.setKey}::${a.slotKey}::${a.rarity}::${a.mainStatKey}::${a.level}::${subs}`;
}

export async function POST(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as unknown;
    const req = GoodImportRequestSchema.parse(body);

    const parsedGood = GoodExportFullSchema.parse(req.payload);
    const current = await getFullAccountState(user.userId);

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

    const now = Date.now();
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
        nextChars[c.key] = {
          ...c,
          source: "import",
          updatedAt: now,
        };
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
        nextWeapons[id] = {
          ...w,
          id,
          source: "import",
          updatedAt: now,
        };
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
        nextArtifacts[id] = {
          ...a,
          id,
          source: "import",
          updatedAt: now,
        };
      });
    }

    if (parsedGood.materials) {
      if (req.mode === "replace") {
        nextMaterials = { ...parsedGood.materials };
      } else {
        for (const [k, count] of Object.entries(parsedGood.materials)) {
          nextMaterials[k] = count;
        }
      }
    }

    await Promise.all([
      saveRoster(user.userId, {
        characters: nextChars,
        weapons: nextWeapons,
        updatedAt: now,
      }),
      saveArtifacts(user.userId, nextArtifacts, current.artifactBucketCount),
      saveMaterials(user.userId, nextMaterials),
    ]);

    const updated = await getFullAccountState(user.userId);
    return NextResponse.json({
      ok: true,
      dryRun: false,
      mode: req.mode,
      importedCounts,
      account: hydrateAccountForClient(updated),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
