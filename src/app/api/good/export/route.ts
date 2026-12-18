import { NextResponse } from "next/server";
import {
  GoodExportFullSchema,
  GoodExportSeelieMaterialsSchema,
} from "@/lib/schemas/good-firestore";
import { resolveRequestUser } from "@/lib/server/auth";
import { getFullAccountState } from "@/lib/server/account-repository";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const { searchParams } = new URL(request.url);
    const target = searchParams.get("target") === "seelie" ? "seelie" : "full";

    const state = await getFullAccountState(user.userId);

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
      const { source, updatedAt, ...rest } = c;
      void source;
      void updatedAt;
      return rest;
    });

    const weapons = Object.values(state.roster.weapons).map((w) => {
      const { id, source, updatedAt, ...rest } = w;
      void id;
      void source;
      void updatedAt;
      return rest;
    });

    const artifacts = Object.values(state.artifacts).map((a) => {
      const { id, source, updatedAt, ...rest } = a;
      void id;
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
