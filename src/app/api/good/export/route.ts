import { NextResponse } from "next/server";
import { GoodExportRequestSchema } from "@/lib/schemas/api";
import {
  GoodExportFullSchema,
  GoodExportSeelieMaterialsSchema,
} from "@/lib/schemas/good-firestore";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const { target, accountState: state } = GoodExportRequestSchema.parse(body);

    if (target === "seelie") {
      const seeliePayload = GoodExportSeelieMaterialsSchema.parse({
        format: "GOOD",
        version: 2,
        source: "GenshinPersonalHub",
        materials: state.materials.items,
      });

      return new NextResponse(JSON.stringify(seeliePayload, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="seelie-materials.good.json"',
          "Cache-Control": "no-store",
        },
      });
    }

    const characters = Object.values(state.roster.characters).map((c) => {
      const { icon, source, updatedAt, ...rest } = c;
      void icon;
      void source;
      void updatedAt;
      return rest;
    });

    const weapons = Object.values(state.roster.weapons).map((w) => {
      const { id, icon, source, updatedAt, ...rest } = w;
      void id;
      void icon;
      void source;
      void updatedAt;
      return rest;
    });

    const artifacts = Object.values(state.artifacts).map((a) => {
      const { id, icon, source, updatedAt, ...rest } = a;
      void id;
      void icon;
      void source;
      void updatedAt;
      return rest;
    });

    const hasV3Flags = artifacts.some(
      (a) =>
        a.favorite !== undefined ||
        a.discard !== undefined ||
        a.elixirCrafted !== undefined
    );

    const fullPayload = GoodExportFullSchema.parse({
      format: "GOOD",
      version: hasV3Flags ? 3 : 2,
      source: "GenshinPersonalHub",
      characters,
      weapons,
      artifacts,
      materials: state.materials.items,
    });

    return new NextResponse(JSON.stringify(fullPayload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="genshin-personal-hub.good.json"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
