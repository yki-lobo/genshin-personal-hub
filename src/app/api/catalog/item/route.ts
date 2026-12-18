import { NextResponse } from "next/server";
import { z } from "zod";
import {
  fetchYattaCatalogFallback,
  getArtifactCatalogEntry,
  getCharacterAscensionCosts,
  getCharacterCatalogEntry,
  getCharacterTalentCosts,
  getMaterialCatalogEntry,
  getWeaponAscensionCosts,
  getWeaponCatalogEntry,
} from "@/lib/server/genshin-catalog";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";

const ItemQuerySchema = z.object({
  type: z.enum(["characters", "weapons", "artifacts", "materials"]),
  key: z.string().min(1).max(120),
});

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const parsed = ItemQuerySchema.parse({
      type: searchParams.get("type") ?? "characters",
      key: searchParams.get("key") ?? "",
    });

    if (parsed.type === "characters") {
      const entry = getCharacterCatalogEntry(parsed.key);
      if (entry) {
        return NextResponse.json({
          found: true,
          source: "genshin-db",
          item: entry,
          ascensionCosts: getCharacterAscensionCosts(parsed.key),
          talentCosts: getCharacterTalentCosts(parsed.key),
        });
      }
      const fallback = await fetchYattaCatalogFallback(`avatar/${parsed.key}`);
      return NextResponse.json({ found: Boolean(fallback), source: "yatta-isr", item: fallback });
    }

    if (parsed.type === "weapons") {
      const entry = getWeaponCatalogEntry(parsed.key);
      if (entry) {
        return NextResponse.json({
          found: true,
          source: "genshin-db",
          item: entry,
          ascensionCosts: getWeaponAscensionCosts(parsed.key),
        });
      }
      const fallback = await fetchYattaCatalogFallback(`weapon/${parsed.key}`);
      return NextResponse.json({ found: Boolean(fallback), source: "yatta-isr", item: fallback });
    }

    if (parsed.type === "artifacts") {
      const entry = getArtifactCatalogEntry(parsed.key);
      return NextResponse.json({
        found: Boolean(entry),
        source: "genshin-db",
        item: entry ?? null,
      });
    }

    const entry = getMaterialCatalogEntry(parsed.key);
    return NextResponse.json({
      found: Boolean(entry),
      source: "genshin-db",
      item: entry ?? null,
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
