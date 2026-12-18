import { NextResponse } from "next/server";
import { PlannerCalculateRequestSchema } from "@/lib/schemas/api";
import {
  calculateFarmPlan,
  getSaoPauloWeekday,
} from "@/lib/server/farm-planner";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as unknown;
    const parsed = PlannerCalculateRequestSchema.parse(body ?? {});

    const plan = calculateFarmPlan(
      parsed.goals,
      parsed.materials,
      parsed.dayOfWeek ?? getSaoPauloWeekday()
    );

    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
