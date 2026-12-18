import { NextResponse } from "next/server";
import { AccountHydrateRequestSchema } from "@/lib/schemas/api";
import { hydrateAccountForClient } from "@/lib/server/account-presenter";
import { warmDynamicMetadataForUnknownKeys } from "@/lib/server/yatta-resolver";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const { state } = AccountHydrateRequestSchema.parse(body);
    await warmDynamicMetadataForUnknownKeys(state);
    return NextResponse.json({
      ok: true,
      account: hydrateAccountForClient(state),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
