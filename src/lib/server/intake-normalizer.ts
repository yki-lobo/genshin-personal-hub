import "server-only";

import {
  GeminiExtractionOutputSchema,
  type ArtifactStatKey,
  type GeminiExtractionOutput,
  type GoodArtifact,
  type GoodCharacter,
  type GoodWeapon,
} from "@/lib/schemas/good-firestore";
import type {
  HitlArtifactDraft,
  HitlCharacterDraft,
  HitlExtractionDraft,
  HitlMaterialDraft,
  HitlWeaponDraft,
} from "@/lib/schemas/api";
import {
  ARTIFACT_MAX_LEVEL_BY_RARITY,
  PERCENT_STATS,
  maxLevelForAscension,
  minAscensionForLevel,
} from "@/lib/shared/good-key";
import type { FullAccountState } from "@/lib/shared/account-state";
import {
  resolveArtifactSetName,
  resolveCharacterName,
  resolveMaterialName,
  resolveWeaponName,
} from "./name-resolver";

function checkSubstatWarnings(
  substats: Array<{ key: ArtifactStatKey; value: number }>,
  mainStatKey: ArtifactStatKey
): string[] {
  const warnings: string[] = [];
  const seen = new Set<ArtifactStatKey>();

  for (const sub of substats) {
    if (seen.has(sub.key)) {
      warnings.push(
        `Subatributo duplicado (${sub.key}) — um artefato válido não pode repetir o mesmo subatributo.`
      );
    }
    seen.add(sub.key);

    if (sub.key === mainStatKey) {
      warnings.push(
        `Subatributo (${sub.key}) coincide com o atributo principal (${mainStatKey}). Verifique se houve erro de leitura.`
      );
    }

    if (!PERCENT_STATS.has(sub.key)) {
      if (!Number.isInteger(sub.value)) {
        warnings.push(
          `Subatributo plano "${sub.key}" com valor decimal (${sub.value}): provável omissão de "%" (era "${sub.key}_"?).`
        );
      } else if (sub.key === "atk" && sub.value > 0 && sub.value < 11) {
        warnings.push(
          `ATQ plano suspeito (${sub.value}): valores abaixo de 11 geralmente indicam "atk_" (%).`
        );
      } else if (sub.key === "def" && sub.value > 0 && sub.value < 12) {
        warnings.push(
          `DEF plana suspeita (${sub.value}): valores abaixo de 12 geralmente indicam "def_" (%).`
        );
      } else if (sub.key === "hp" && sub.value > 0 && sub.value < 100) {
        warnings.push(
          `Vida plana suspeita (${sub.value}): valores abaixo de 100 geralmente indicam "hp_" (%).`
        );
      }
    } else if (sub.value > 80) {
      warnings.push(
        `Valor percentual elevado (${sub.key}: ${sub.value}%). Confirme se o valor está correto.`
      );
    }
  }

  return warnings;
}

function findMatchingWeapon(
  weapons: Record<string, GoodWeapon>,
  key: string,
  location: string
): GoodWeapon | null {
  const candidates = Object.values(weapons).filter((w) => w.key === key);
  if (candidates.length === 0) return null;
  if (location) {
    const equipped = candidates.find((w) => w.location === location);
    if (equipped) return equipped;
  }
  return candidates.length === 1 ? candidates[0]! : null;
}

function findMatchingArtifact(
  artifacts: Record<string, GoodArtifact>,
  setKey: string,
  slotKey: GoodArtifact["slotKey"],
  mainStatKey: ArtifactStatKey,
  location: string
): GoodArtifact | null {
  const candidates = Object.values(artifacts).filter(
    (a) => a.setKey === setKey && a.slotKey === slotKey
  );
  if (candidates.length === 0) return null;
  if (location) {
    const equipped = candidates.find((a) => a.location === location);
    if (equipped) return equipped;
  }
  const sameMain = candidates.filter((a) => a.mainStatKey === mainStatKey);
  return sameMain.length === 1 ? sameMain[0]! : null;
}

export function buildHitlDraftFromGeminiOutput(
  rawGeminiJson: unknown,
  modelUsed: string,
  account: FullAccountState,
  meta?: { fallbackUsed?: boolean; retried?: boolean }
): HitlExtractionDraft {
  const parsed: GeminiExtractionOutput =
    GeminiExtractionOutputSchema.parse(rawGeminiJson);

  const now = Date.now();
  const globalWarnings: string[] = [...parsed.warnings];

  const characters: HitlCharacterDraft[] = parsed.characters.map((raw, idx) => {
    const resolved = resolveCharacterName(raw.rawName);
    const warnings = [...resolved.warnings];
    const blockingErrors: string[] = [];

    if (!resolved.resolved || !resolved.goodKey) {
      blockingErrors.push(
        `Personagem "${raw.rawName}" precisa ser vinculado a uma entrada oficial do catálogo antes de salvar.`
      );
    }

    const level = Math.max(1, Math.min(100, raw.level));
    const minAsc = minAscensionForLevel(level, false);
    let ascension = raw.ascension ?? minAsc;
    if (raw.ascension === undefined) {
      warnings.push(
        `Ascensão inferida automaticamente como A${minAsc} para nível ${level}. Confirme se está correto.`
      );
    } else if (level > maxLevelForAscension(ascension, false)) {
      warnings.push(
        `Nível ${level} excede o teto da ascensão A${ascension}; ajuste ascensão ou nível.`
      );
      ascension = minAsc;
    }

    const existing: GoodCharacter | null =
      resolved.goodKey && account.roster.characters[resolved.goodKey]
        ? account.roster.characters[resolved.goodKey]!
        : null;

    return {
      draftId: `char_${idx}_${now}`,
      include: true,
      status: existing ? "update" : "new",
      rawName: raw.rawName,
      resolvedKey: resolved.goodKey,
      resolvedNamePt: resolved.namePt,
      iconUrl: resolved.iconUrl,
      level,
      ascension,
      constellation: raw.constellation ?? existing?.constellation ?? 0,
      talent: {
        auto: raw.talentAuto ?? existing?.talent.auto ?? 1,
        skill: raw.talentSkill ?? existing?.talent.skill ?? 1,
        burst: raw.talentBurst ?? existing?.talent.burst ?? 1,
      },
      existing,
      warnings,
      blockingErrors,
    };
  });

  const weapons: HitlWeaponDraft[] = parsed.weapons.map((raw, idx) => {
    const resolved = resolveWeaponName(raw.rawName);
    const warnings = [...resolved.warnings];
    const blockingErrors: string[] = [];

    if (!resolved.resolved || !resolved.goodKey) {
      blockingErrors.push(
        `Arma "${raw.rawName}" precisa ser selecionada manualmente antes de salvar.`
      );
    }

    let location = "";
    if (raw.equippedByRawName?.trim()) {
      const charRes = resolveCharacterName(raw.equippedByRawName);
      if (charRes.resolved && charRes.goodKey) {
        location = charRes.goodKey;
      } else {
        warnings.push(
          `Portador "${raw.equippedByRawName}" não reconhecido automaticamente; arma ficará na mochila se não ajustado.`
        );
      }
    }

    const level = Math.max(1, Math.min(90, raw.level));
    const minAsc = minAscensionForLevel(level, true);
    let ascension = raw.ascension ?? minAsc;
    if (raw.ascension === undefined) {
      warnings.push(
        `Ascensão da arma inferida automaticamente como A${minAsc} para nível ${level}.`
      );
    } else if (level > maxLevelForAscension(ascension, true)) {
      warnings.push(
        `Nível ${level} excede o teto da ascensão A${ascension}; ajustado para A${minAsc}.`
      );
      ascension = minAsc;
    }

    const existing = resolved.goodKey
      ? findMatchingWeapon(account.roster.weapons, resolved.goodKey, location)
      : null;

    return {
      draftId: `weap_${idx}_${now}`,
      include: true,
      status: existing ? "update" : "new",
      targetId:
        existing?.id ?? `vision_w_${resolved.goodKey ?? "unknown"}_${idx}_${now}`,
      rawName: raw.rawName,
      resolvedKey: resolved.goodKey,
      resolvedNamePt: resolved.namePt,
      iconUrl: resolved.iconUrl,
      level,
      ascension,
      refinement: raw.refinement ?? existing?.refinement ?? 1,
      equippedByRawName: raw.equippedByRawName,
      location,
      lock: raw.lock ?? existing?.lock ?? false,
      existing,
      warnings,
      blockingErrors,
    };
  });

  const artifacts: HitlArtifactDraft[] = parsed.artifacts.map((raw, idx) => {
    const resolved = resolveArtifactSetName(raw.rawSetName);
    const warnings = [...resolved.warnings];
    const blockingErrors: string[] = [];

    if (!resolved.resolved || !resolved.goodKey) {
      blockingErrors.push(
        `Conjunto "${raw.rawSetName}" não foi resolvido no catálogo. Selecione o conjunto manualmente.`
      );
    }

    if (raw.slotKey === "flower" && raw.mainStatKey !== "hp") {
      warnings.push(
        `Invariante violada: Flor (flower) sempre tem atributo principal "hp" (lido: "${raw.mainStatKey}").`
      );
    }
    if (raw.slotKey === "plume" && raw.mainStatKey !== "atk") {
      warnings.push(
        `Invariante violada: Pena (plume) sempre tem atributo principal "atk" (lido: "${raw.mainStatKey}").`
      );
    }

    const maxLvl = ARTIFACT_MAX_LEVEL_BY_RARITY[raw.rarity] ?? 20;
    if (raw.level > maxLvl) {
      warnings.push(
        `Nível +${raw.level} incompatível com raridade ${raw.rarity}★ (máximo permitido: +${maxLvl}).`
      );
    }

    warnings.push(...checkSubstatWarnings(raw.substats, raw.mainStatKey));

    let location = "";
    if (raw.equippedByRawName?.trim()) {
      const charRes = resolveCharacterName(raw.equippedByRawName);
      if (charRes.resolved && charRes.goodKey) {
        location = charRes.goodKey;
      } else {
        warnings.push(
          `Portador "${raw.equippedByRawName}" não reconhecido automaticamente.`
        );
      }
    }

    const existing = resolved.goodKey
      ? findMatchingArtifact(
          account.artifacts,
          resolved.goodKey,
          raw.slotKey,
          raw.mainStatKey,
          location
        )
      : null;

    return {
      draftId: `art_${idx}_${now}`,
      include: true,
      status: existing ? "update" : "new",
      targetId:
        existing?.id ??
        `vision_a_${resolved.goodKey ?? "unknown"}_${raw.slotKey}_${idx}_${now}`,
      rawSetName: raw.rawSetName,
      resolvedSetKey: resolved.goodKey,
      resolvedSetNamePt: resolved.namePt,
      iconUrl: resolved.iconUrl,
      slotKey: raw.slotKey,
      level: raw.level,
      rarity: raw.rarity,
      mainStatKey: raw.mainStatKey,
      substats: raw.substats,
      equippedByRawName: raw.equippedByRawName,
      location,
      lock: raw.lock ?? existing?.lock ?? false,
      existing,
      warnings,
      blockingErrors,
    };
  });

  const materials: HitlMaterialDraft[] = parsed.materials.map((raw, idx) => {
    const resolved = resolveMaterialName(raw.rawName);
    const warnings = [...resolved.warnings];
    const blockingErrors: string[] = [];

    if (!resolved.resolved || !resolved.goodKey) {
      blockingErrors.push(
        `Material "${raw.rawName}" não encontrado no catálogo oficial.`
      );
    }

    const existingCount =
      resolved.goodKey &&
      typeof account.materials.items[resolved.goodKey] === "number"
        ? account.materials.items[resolved.goodKey]!
        : null;

    return {
      draftId: `mat_${idx}_${now}`,
      include: true,
      status: existingCount !== null ? "update" : "new",
      rawName: raw.rawName,
      resolvedKey: resolved.goodKey,
      resolvedNamePt: resolved.namePt,
      iconUrl: resolved.iconUrl,
      count: raw.count,
      existingCount,
      warnings,
      blockingErrors,
    };
  });

  return {
    confidence: parsed.confidence,
    globalWarnings,
    modelUsed,
    fallbackUsed: meta?.fallbackUsed ?? false,
    retried: meta?.retried ?? false,
    characters,
    weapons,
    artifacts,
    materials,
  };
}
