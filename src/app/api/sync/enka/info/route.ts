import { NextResponse } from "next/server";
import {
  EnkaApiResponseSchema,
  EnkaUidSchema,
  detectServerFromUid,
} from "@/lib/schemas/enka";
import { getEnkaUserAgent } from "@/lib/server/env";
import { mapEnkaHttpError } from "@/lib/server/enka-mapper";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const uidParam = searchParams.get("uid") ?? "";
    const uidParsed = EnkaUidSchema.safeParse(uidParam);

    if (!uidParsed.success) {
      return NextResponse.json(
        {
          error: uidParsed.error.issues[0]?.message ?? "UID inválido.",
          code: "wrong_uid",
        },
        { status: 400 }
      );
    }

    const uid = uidParsed.data;
    const res = await fetch(`https://enka.network/api/uid/${uid}?info`, {
      cache: "no-store",
      headers: {
        "User-Agent": getEnkaUserAgent(),
        Accept: "application/json",
      },
    });

    const bodyText = await res.text();
    if (!res.ok) {
      const mapped = mapEnkaHttpError(res.status, bodyText);
      return NextResponse.json(
        { error: mapped.message, code: mapped.code },
        { status: mapped.httpStatus }
      );
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(bodyText);
    } catch {
      return NextResponse.json(
        {
          error: "Resposta inválida da Enka.Network ao validar UID.",
          code: "invalid_upstream_json",
        },
        { status: 502 }
      );
    }

    const parsed = EnkaApiResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Formato inesperado retornado pela Enka.Network.",
          code: "unexpected_payload",
        },
        { status: 502 }
      );
    }

    if (
      parsed.data.profileUnavailable ||
      parsed.data.playerInfo?.profileUnavailable
    ) {
      return NextResponse.json(
        {
          error:
            "Perfil marcado como indisponível na Enka.Network (profile_unavailable).",
          code: "profile_unavailable",
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      uid,
      server: detectServerFromUid(uid),
      ttl: parsed.data.ttl ?? 60,
      nickname: parsed.data.playerInfo?.nickname ?? "",
      adventureRank: parsed.data.playerInfo?.level ?? 1,
      worldLevel: parsed.data.playerInfo?.worldLevel ?? 0,
      signature: parsed.data.playerInfo?.signature ?? "",
      showcaseCount: parsed.data.playerInfo?.showAvatarInfoList?.length ?? 0,
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
