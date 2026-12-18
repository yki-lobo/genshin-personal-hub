import { NextResponse } from "next/server";
import {
  EnkaApiResponseSchema,
  detectServerFromUid,
} from "@/lib/schemas/enka";
import { EnkaSyncRequestSchema } from "@/lib/schemas/api";
import { resolveRequestUser } from "@/lib/server/auth";
import {
  getArtifacts,
  getFullAccountState,
  getProfile,
  getRoster,
  saveArtifacts,
  saveProfile,
  saveRoster,
} from "@/lib/server/account-repository";
import { hydrateAccountForClient } from "@/lib/server/account-presenter";
import { getEnkaUserAgent } from "@/lib/server/env";
import {
  mapEnkaHttpError,
  mergeEnkaIntoAccount,
  translateEnkaShowcase,
} from "@/lib/server/enka-mapper";
import { getEnkaStore } from "@/lib/server/enka-store";
import { jsonErrorResponse } from "@/lib/server/http-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as unknown;
    const { uid } = EnkaSyncRequestSchema.parse(body);

    const existingProfile = await getProfile(user.userId);
    const now = Date.now();

    // Verifica trava de TTL persistida no Firestore antes de consultar a Enka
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

    const updatedProfile = await saveProfile(user.userId, {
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
    });

    const avatarList = enkaData.avatarInfoList ?? [];
    if (avatarList.length === 0) {
      const fullState = await getFullAccountState(user.userId);
      return NextResponse.json({
        ok: true,
        showcaseHidden: true,
        ttlSeconds,
        nextEnkaFetchAt: updatedProfile.nextEnkaFetchAt,
        summary: {
          updatedCharacters: [],
          addedCharacters: [],
          syncedWeaponsCount: 0,
          syncedArtifactsCount: 0,
        },
        warnings: [
          "Vitrine fechada ou opção 'Mostrar Detalhes dos Personagens' desativada no jogo (avatarInfoList ausente). Apenas os dados básicos do perfil foram atualizados.",
        ],
        account: hydrateAccountForClient(fullState),
      });
    }

    const [store, currentRoster, currentArtifacts] = await Promise.all([
      getEnkaStore(),
      getRoster(user.userId),
      getArtifacts(user.userId),
    ]);

    const translated = translateEnkaShowcase(enkaData, store, syncTimestamp);
    const merged = mergeEnkaIntoAccount(
      currentRoster.characters,
      currentRoster.weapons,
      currentArtifacts.items,
      translated
    );

    await Promise.all([
      saveRoster(user.userId, {
        characters: merged.characters,
        weapons: merged.weapons,
        updatedAt: syncTimestamp,
      }),
      saveArtifacts(
        user.userId,
        merged.artifacts,
        currentArtifacts.bucketCount
      ),
    ]);

    const fullState = await getFullAccountState(user.userId);

    return NextResponse.json({
      ok: true,
      showcaseHidden: false,
      ttlSeconds,
      nextEnkaFetchAt: updatedProfile.nextEnkaFetchAt,
      summary: {
        updatedCharacters: merged.updatedCharacters,
        addedCharacters: merged.addedCharacters,
        syncedWeaponsCount: merged.syncedWeaponsCount,
        syncedArtifactsCount: merged.syncedArtifactsCount,
      },
      warnings: translated.warnings,
      account: hydrateAccountForClient(fullState),
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
