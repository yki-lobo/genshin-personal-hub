import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveRequestUser } from "@/lib/server/auth";
import { getFullAccountState } from "@/lib/server/account-repository";
import {
  calculateFarmPlan,
  getSaoPauloWeekday,
} from "@/lib/server/farm-planner";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DayQuerySchema = z.object({
  dayOfWeek: z.coerce.number().int().min(0).max(6).optional(),
});

export async function GET(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const { searchParams } = new URL(request.url);
    const dayParam = searchParams.get("dayOfWeek");
    const parsed = DayQuerySchema.parse({
      dayOfWeek: dayParam !== null ? dayParam : undefined,
    });

    const state = await getFullAccountState(user.userId);
    const plan = calculateFarmPlan(
      state.goals.items,
      state.materials.items,
      parsed.dayOfWeek ?? getSaoPauloWeekday()
    );

    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json().catch(() => ({}))) as unknown;
    const parsed = DayQuerySchema.parse(body ?? {});

    const state = await getFullAccountState(user.userId);
    const plan = calculateFarmPlan(
      state.goals.items,
      state.materials.items,
      parsed.dayOfWeek ?? getSaoPauloWeekday()
    );

    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
