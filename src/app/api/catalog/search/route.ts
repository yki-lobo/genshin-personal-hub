import { NextResponse } from "next/server";
import { z } from "zod";
import { searchCatalog } from "@/lib/server/genshin-catalog";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";

const QuerySchema = z.object({
  type: z.enum(["characters", "weapons", "artifacts", "materials"]),
  q: z.string().max(120).default(""),
  limit: z.coerce.number().int().min(1).max(60).default(20),
});

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const parsed = QuerySchema.parse({
      type: searchParams.get("type") ?? "characters",
      q: searchParams.get("q") ?? "",
      limit: searchParams.get("limit") ?? 20,
    });

    const items = searchCatalog(parsed.type, parsed.q, parsed.limit);
    return NextResponse.json(
      {
        type: parsed.type,
        query: parsed.q,
        items,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=3600, s-maxage=86400",
        },
      }
    );
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
