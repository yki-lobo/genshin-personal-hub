import { NextResponse } from "next/server";
import {
  EnkaApiResponseSchema,
  detectServerFromUid,
} from "@/lib/schemas/enka";
import { EnkaSyncRequestSchema } from "@/lib/schemas/api";
import {
  createDefaultProfile,
  createDefaultRoster,
  normalizeProfileForWrite,
  stripUndefinedDeep,
} from "@/lib/shared/account-state";
import { getEnkaUserAgent } from "@/lib/server/env";
import {
  mapEnkaHttpError,
  mergeEnkaIntoAccount,
  resolveEnkaFallbacks,
  translateEnkaShowcase,
} from "@/lib/server/enka-mapper";
import { getEnkaStore } from "@/lib/server/enka-store";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as unknown;
    const {
      uid,
      currentProfile,
      currentRoster,
      currentArtifacts,
    } = EnkaSyncRequestSchema.parse(body);

    const now = Date.now();
    const existingProfile = currentProfile ?? createDefaultProfile(now);
    const roster = currentRoster ?? createDefaultRoster(now);
    const artifacts = currentArtifacts ?? {};

    // Verifica trava de TTL enviada pelo estado do cliente antes de consultar a Enka
    if (
      existingProfile.nextEnkaFetchAt &&
      existingProfile.nextEnkaFetchAt > now &&
      existingProfile.uid === uid
    ) {
      const remainingSeconds = Math.ceil(
        (existingProfile.nextEnkaFetchAt - now) / 1000
      );
      return NextResponse.json(
        {
          error: `Aguarde ${remainingSeconds}s para nova consulta à Enka.Network (respeitando o TTL oficial da API).`,
          code: "cooldown_active",
          nextEnkaFetchAt: existingProfile.nextEnkaFetchAt,
          remainingSeconds,
        },
        { status: 429 }
      );
    }

    const res = await fetch(`https://enka.network/api/uid/${uid}`, {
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
          error: "Resposta da Enka.Network não é um JSON válido.",
          code: "invalid_upstream_json",
        },
        { status: 502 }
      );
    }

    const parsed = EnkaApiResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Estrutura inesperada no payload retornado pela Enka.Network.",
          code: "unexpected_payload",
        },
        { status: 502 }
      );
    }

    const enkaData = parsed.data;
    if (
      enkaData.profileUnavailable ||
      enkaData.playerInfo?.profileUnavailable
    ) {
      return NextResponse.json(
        {
          error:
            "Perfil indisponível na Enka.Network (profileUnavailable: true). Verifique as configurações de privacidade no jogo.",
          code: "profile_unavailable",
        },
        { status: 404 }
      );
    }

    const ttlSeconds = Math.max(15, enkaData.ttl ?? 60);
    const syncTimestamp = Date.now();
    const nextEnkaFetchAt = syncTimestamp + ttlSeconds * 1000;

    const nextProfile = normalizeProfileForWrite(
      {
        ...existingProfile,
        uid,
        nickname: enkaData.playerInfo?.nickname ?? existingProfile.nickname,
        signature: enkaData.playerInfo?.signature ?? existingProfile.signature,
        adventureRank:
          enkaData.playerInfo?.level ?? existingProfile.adventureRank,
        worldLevel:
          enkaData.playerInfo?.worldLevel ?? existingProfile.worldLevel,
        server: detectServerFromUid(uid),
        lastEnkaSync: syncTimestamp,
        nextEnkaFetchAt,
        updatedAt: syncTimestamp,
      },
      syncTimestamp
    );

    const avatarList = enkaData.avatarInfoList ?? [];
    if (avatarList.length === 0) {
      return NextResponse.json({
        ok: true,
        showcaseHidden: true,
        ttlSeconds,
        nextEnkaFetchAt: nextProfile.nextEnkaFetchAt,
        summary: {
          updatedCharacters: [],
          addedCharacters: [],
          syncedWeaponsCount: 0,
          syncedArtifactsCount: 0,
        },
        warnings: [
          "Vitrine fechada ou opção 'Mostrar Detalhes dos Personagens' desativada no jogo (avatarInfoList ausente). Apenas os dados básicos do perfil foram atualizados.",
        ],
        nextProfile,
        nextRoster: roster,
        nextArtifacts: artifacts,
      });
    }

    const store = await getEnkaStore();
    const fallbacks = await resolveEnkaFallbacks(enkaData, store);
    const translated = translateEnkaShowcase(
      enkaData,
      store,
      syncTimestamp,
      fallbacks
    );
    const merged = mergeEnkaIntoAccount(
      roster.characters,
      roster.weapons,
      artifacts,
      translated
    );

    const nextRoster = stripUndefinedDeep({
      characters: merged.characters,
      weapons: merged.weapons,
      updatedAt: syncTimestamp,
    });
    const nextArtifacts = stripUndefinedDeep(merged.artifacts);

    return NextResponse.json({
      ok: true,
      showcaseHidden: false,
      ttlSeconds,
      nextEnkaFetchAt: nextProfile.nextEnkaFetchAt,
      summary: {
        updatedCharacters: merged.updatedCharacters,
        addedCharacters: merged.addedCharacters,
        syncedWeaponsCount: merged.syncedWeaponsCount,
        syncedArtifactsCount: merged.syncedArtifactsCount,
      },
      warnings: translated.warnings,
      nextProfile,
      nextRoster,
      nextArtifacts,
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
