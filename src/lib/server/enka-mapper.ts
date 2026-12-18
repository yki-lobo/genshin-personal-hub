import "server-only";

import type {
  EnkaApiResponse,
  EnkaAvatarInfo,
  EnkaEquipItem,
} from "@/lib/schemas/enka";
import {
  GoodArtifactSchema,
  GoodCharacterSchema,
  GoodWeaponSchema,
  type ArtifactSlot,
  type ArtifactStatKey,
  type GoodArtifact,
  type GoodCharacter,
  type GoodWeapon,
} from "@/lib/schemas/good-firestore";
import {
  minAscensionForLevel,
  normalizeIconFilename,
  toGoodKey,
} from "@/lib/shared/good-key";
import type { EnkaStoreData } from "./enka-store";
import {
  getArtifactByIconFilename,
  getArtifactByNumericId,
  getArtifactCatalogEntry,
  getCharacterByNumericId,
  getCharacterCatalogEntry,
  getWeaponByNumericId,
  getWeaponCatalogEntry,
} from "./genshin-catalog";
import {
  fetchYattaAvatarById,
  fetchYattaReliquaryById,
  fetchYattaWeaponById,
} from "./yatta-resolver";

export const ENKA_EQUIP_TYPE_TO_SLOT: Record<string, ArtifactSlot> = {
  EQUIP_BRACER: "flower",
  EQUIP_NECKLACE: "plume",
  EQUIP_SHOES: "sands",
  EQUIP_RING: "goblet",
  EQUIP_DRESS: "circlet",
};

export const ENKA_PROP_TO_GOOD_STAT: Record<string, ArtifactStatKey> = {
  FIGHT_PROP_HP: "hp",
  FIGHT_PROP_HP_PERCENT: "hp_",
  FIGHT_PROP_ATTACK: "atk",
  FIGHT_PROP_ATTACK_PERCENT: "atk_",
  FIGHT_PROP_DEFENSE: "def",
  FIGHT_PROP_DEFENSE_PERCENT: "def_",
  FIGHT_PROP_ELEMENT_MASTERY: "eleMas",
  FIGHT_PROP_CHARGE_EFFICIENCY: "enerRech_",
  FIGHT_PROP_HEAL_ADD: "heal_",
  FIGHT_PROP_CRITICAL: "critRate_",
  FIGHT_PROP_CRITICAL_HURT: "critDMG_",
  FIGHT_PROP_PHYSICAL_ADD_HURT: "physical_dmg_",
  FIGHT_PROP_WIND_ADD_HURT: "anemo_dmg_",
  FIGHT_PROP_ROCK_ADD_HURT: "geo_dmg_",
  FIGHT_PROP_ELEC_ADD_HURT: "electro_dmg_",
  FIGHT_PROP_WATER_ADD_HURT: "hydro_dmg_",
  FIGHT_PROP_FIRE_ADD_HURT: "pyro_dmg_",
  FIGHT_PROP_ICE_ADD_HURT: "cryo_dmg_",
  FIGHT_PROP_GRASS_ADD_HURT: "dendro_dmg_",
};

const ENKA_ELEMENT_TO_TRAVELER_SUFFIX: Record<string, string> = {
  Wind: "Anemo",
  Rock: "Geo",
  Electric: "Electro",
  Grass: "Dendro",
  Water: "Hydro",
  Fire: "Pyro",
  Ice: "Cryo",
};

export interface EnkaHttpErrorInfo {
  code: string;
  httpStatus: number;
  message: string;
}

export interface EnkaFallbackCatalog {
  characters: Map<number, { goodKey: string; icon?: string; elementEn?: string }>;
  weapons: Map<number, { goodKey: string; icon?: string }>;
  artifactsBySetId: Map<
    number,
    {
      goodKey: string;
      icon?: string;
      slotIcons?: Partial<Record<ArtifactSlot, string>>;
    }
  >;
}

export function mapEnkaHttpError(
  status: number,
  bodyText = ""
): EnkaHttpErrorInfo {
  const lowered = bodyText.toLowerCase();
  switch (status) {
    case 400:
      return {
        code: "wrong_uid",
        httpStatus: 400,
        message:
          "Formato de UID rejeitado pela Enka.Network (wrong_uid). Confira se todos os dígitos estão corretos.",
      };
    case 403:
      return {
        code: "forbidden",
        httpStatus: 502,
        message:
          "A requisição foi bloqueada pela proteção Cloudflare da Enka.Network (403). Verifique o ENKA_USER_AGENT configurado.",
      };
    case 404:
      return {
        code: lowered.includes("profile") ? "profile_unavailable" : "not_found",
        httpStatus: 404,
        message:
          "UID não encontrado ou perfil indisponível na Enka.Network (not_found / profile_unavailable).",
      };
    case 424:
      return {
        code: "maintenance",
        httpStatus: 503,
        message:
          "Os servidores do jogo ou da Enka.Network estão em manutenção no momento (424).",
      };
    case 429:
      return {
        code: "upstream_busy",
        httpStatus: 429,
        message:
          "Muitas requisições seguidas na Enka.Network (429 upstream_busy). Aguarde alguns instantes antes de tentar novamente.",
      };
    case 500:
      return {
        code: "enka_internal_error",
        httpStatus: 502,
        message:
          "Erro interno temporário no servidor da Enka.Network (500). Tente novamente mais tarde.",
      };
    case 503:
      return {
        code: "enka_unavailable",
        httpStatus: 503,
        message:
          "Serviço da Enka.Network temporariamente indisponível (503). Tente novamente em breve.",
      };
    case 504:
      return {
        code: "enka_timeout",
        httpStatus: 504,
        message:
          "Tempo limite esgotado ao consultar a Enka.Network (504). Tente novamente em instantes.",
      };
    default:
      return {
        code: `enka_http_${status}`,
        httpStatus: status >= 500 ? 502 : status,
        message: `Falha inesperada da Enka.Network (HTTP ${status}).`,
      };
  }
}

export function extractArtifactSetId(equip: EnkaEquipItem): number | null {
  if (typeof equip.flat?.setId === "number" && Number.isFinite(equip.flat.setId)) {
    return equip.flat.setId;
  }
  const icon = normalizeIconFilename(equip.flat?.icon);
  if (icon) {
    const match = /^UI_RelicIcon_(\d+)_\d+$/i.exec(icon);
    if (match?.[1]) {
      return Number.parseInt(match[1], 10);
    }
  }
  return null;
}

/**
 * Pré-resolve via `genshin-db` (por ID/ícone) e Project Amber (`gi.yatta.moe`)
 * quaisquer personagens novos (ex.: Anastasya 10000149), armas ou conjuntos de
 * artefatos que ainda não constam no `characters.json` / `loc.json` da Enka.
 */
export async function resolveEnkaFallbacks(
  payload: EnkaApiResponse,
  store: EnkaStoreData
): Promise<EnkaFallbackCatalog> {
  const characters: EnkaFallbackCatalog["characters"] = new Map();
  const weapons: EnkaFallbackCatalog["weapons"] = new Map();
  const artifactsBySetId: EnkaFallbackCatalog["artifactsBySetId"] = new Map();

  const missingAvatarIds = new Set<number>();
  const missingWeaponIds = new Set<number>();
  const missingRelicSetIds = new Set<number>();

  for (const avatar of payload.avatarInfoList ?? []) {
    const compositeKey = avatar.skillDepotId
      ? `${avatar.avatarId}-${avatar.skillDepotId}`
      : `${avatar.avatarId}`;
    const charMeta =
      store.characters[compositeKey] ?? store.characters[String(avatar.avatarId)];
    const hash =
      charMeta?.NameTextMapHash !== undefined
        ? String(charMeta.NameTextMapHash)
        : "";
    const enName = hash ? store.loc.en?.[hash] : undefined;

    if (!charMeta || !enName) {
      const dbChar = getCharacterByNumericId(avatar.avatarId);
      if (dbChar) {
        characters.set(avatar.avatarId, {
          goodKey: dbChar.goodKey,
          icon: dbChar.iconFilename || undefined,
          elementEn: dbChar.elementEn,
        });
      } else {
        missingAvatarIds.add(avatar.avatarId);
      }
    }

    for (const equip of avatar.equipList ?? []) {
      const flat = equip.flat;
      if (equip.weapon || flat?.itemType === "ITEM_WEAPON") {
        const wHash =
          flat?.nameTextMapHash !== undefined ? String(flat.nameTextMapHash) : "";
        const enWeaponName = wHash ? store.loc.en?.[wHash] : undefined;
        if (!enWeaponName || !toGoodKey(enWeaponName)) {
          const dbWeapon = getWeaponByNumericId(equip.itemId);
          if (dbWeapon) {
            weapons.set(equip.itemId, {
              goodKey: dbWeapon.goodKey,
              icon: dbWeapon.iconFilename || undefined,
            });
          } else {
            missingWeaponIds.add(equip.itemId);
          }
        }
      } else if (equip.reliquary || flat?.itemType === "ITEM_RELIQUARY") {
        const setHash =
          flat?.setNameTextMapHash !== undefined
            ? String(flat.setNameTextMapHash)
            : "";
        const enSetName = setHash ? store.loc.en?.[setHash] : undefined;
        if (!enSetName || !toGoodKey(enSetName)) {
          const setId = extractArtifactSetId(equip);
          const dbArt =
            getArtifactByIconFilename(flat?.icon) ??
            (setId !== null ? getArtifactByNumericId(setId) : undefined);

          if (dbArt && setId !== null) {
            artifactsBySetId.set(setId, {
              goodKey: dbArt.goodKey,
              slotIcons: dbArt.slotIcons,
            });
          } else if (setId !== null) {
            missingRelicSetIds.add(setId);
          }
        }
      }
    }
  }

  await Promise.all([
    ...Array.from(missingAvatarIds).map(async (avatarId) => {
      const meta = await fetchYattaAvatarById(avatarId);
      if (meta) {
        characters.set(avatarId, {
          goodKey: meta.goodKey,
          icon: meta.icon || undefined,
          elementEn: meta.elementEn,
        });
      }
    }),
    ...Array.from(missingWeaponIds).map(async (itemId) => {
      const meta = await fetchYattaWeaponById(itemId);
      if (meta) {
        weapons.set(itemId, {
          goodKey: meta.goodKey,
          icon: meta.icon || undefined,
        });
      }
    }),
    ...Array.from(missingRelicSetIds).map(async (setId) => {
      const meta = await fetchYattaReliquaryById(setId);
      if (meta) {
        artifactsBySetId.set(setId, {
          goodKey: meta.goodKey,
          icon: meta.icon || undefined,
          slotIcons: meta.slotIcons,
        });
      }
    }),
  ]);

  return { characters, weapons, artifactsBySetId };
}

function readPropInt(
  propMap: EnkaAvatarInfo["propMap"],
  propId: string,
  fallback: number
): number {
  const entry = propMap?.[propId];
  if (!entry) return fallback;
  const raw = entry.ival ?? entry.val;
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function resolveEnkaCharacterGoodKey(
  avatar: EnkaAvatarInfo,
  store: EnkaStoreData,
  fallbacks?: EnkaFallbackCatalog
): { key: string; icon?: string; warning?: string } {
  const compositeKey = avatar.skillDepotId
    ? `${avatar.avatarId}-${avatar.skillDepotId}`
    : `${avatar.avatarId}`;
  const charMeta =
    store.characters[compositeKey] ?? store.characters[String(avatar.avatarId)];

  const deriveIconFromSide = (sideName?: string) =>
    sideName ? normalizeIconFilename(sideName.replace("_Side_", "_")) ?? undefined : undefined;

  if (charMeta) {
    const hash =
      charMeta.NameTextMapHash !== undefined
        ? String(charMeta.NameTextMapHash)
        : "";
    const enName = hash ? store.loc.en?.[hash] : undefined;

    if (
      avatar.avatarId === 10000005 ||
      avatar.avatarId === 10000007 ||
      enName === "Traveler"
    ) {
      const suffix =
        (charMeta.Element && ENKA_ELEMENT_TO_TRAVELER_SUFFIX[charMeta.Element]) ||
        "Anemo";
      const travelerKey = `Traveler${suffix}`;
      const catalogIcon = getCharacterCatalogEntry(travelerKey)?.iconFilename;
      return {
        key: travelerKey,
        icon: catalogIcon || deriveIconFromSide(charMeta.SideIconName),
      };
    }

    if (enName) {
      const goodKey = toGoodKey(enName);
      if (goodKey) {
        const catalogIcon = getCharacterCatalogEntry(goodKey)?.iconFilename;
        return {
          key: goodKey,
          icon: catalogIcon || deriveIconFromSide(charMeta.SideIconName),
        };
      }
    }
  }

  const fallbackChar = fallbacks?.characters.get(avatar.avatarId);
  if (fallbackChar) {
    return {
      key: fallbackChar.goodKey,
      icon: fallbackChar.icon || deriveIconFromSide(charMeta?.SideIconName),
    };
  }

  const dbChar = getCharacterByNumericId(avatar.avatarId);
  if (dbChar) {
    return {
      key: dbChar.goodKey,
      icon: dbChar.iconFilename || deriveIconFromSide(charMeta?.SideIconName),
    };
  }

  return {
    key: `Avatar${avatar.avatarId}`,
    icon: deriveIconFromSide(charMeta?.SideIconName),
    warning: !charMeta
      ? `Personagem ID ${avatar.avatarId} não consta no characters.json da Enka nem na API fallback.`
      : `Nome localizado não encontrado no loc.json para avatar ${avatar.avatarId}.`,
  };
}

export interface TranslatedEnkaData {
  characters: GoodCharacter[];
  weapons: Array<GoodWeapon & { enkaFingerPrint: string }>;
  artifacts: Array<GoodArtifact & { enkaFingerPrint: string }>;
  warnings: string[];
}

export function translateEnkaShowcase(
  payload: EnkaApiResponse,
  store: EnkaStoreData,
  now = Date.now(),
  fallbacks?: EnkaFallbackCatalog
): TranslatedEnkaData {
  const characters: GoodCharacter[] = [];
  const weapons: Array<GoodWeapon & { enkaFingerPrint: string }> = [];
  const artifacts: Array<GoodArtifact & { enkaFingerPrint: string }> = [];
  const warnings: string[] = [];

  for (const avatar of payload.avatarInfoList ?? []) {
    const {
      key: charKey,
      icon: charIcon,
      warning,
    } = resolveEnkaCharacterGoodKey(avatar, store, fallbacks);
    if (warning) warnings.push(warning);

    const compositeKey = avatar.skillDepotId
      ? `${avatar.avatarId}-${avatar.skillDepotId}`
      : `${avatar.avatarId}`;
    const charMeta =
      store.characters[compositeKey] ?? store.characters[String(avatar.avatarId)];

    const level = Math.max(
      1,
      Math.min(100, readPropInt(avatar.propMap, "4001", 1))
    );
    const rawAscension = readPropInt(
      avatar.propMap,
      "1002",
      minAscensionForLevel(level, false)
    );
    const ascension = Math.max(
      minAscensionForLevel(level, false),
      Math.min(6, rawAscension)
    );
    const constellation = Math.max(
      0,
      Math.min(6, avatar.talentIdList?.length ?? 0)
    );

    const skillOrder = charMeta?.SkillOrder ?? [];
    const skillMap = avatar.skillLevelMap ?? {};
    const clampTalent = (val?: number) =>
      Math.max(1, Math.min(15, val ?? 1));

    const autoId = skillOrder[0];
    const skillId = skillOrder[1];
    const burstId = skillOrder[2];

    const fallbackSkills = Object.entries(skillMap)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([, val]) => val);
    const talent = {
      auto: clampTalent(
        autoId !== undefined ? skillMap[String(autoId)] : fallbackSkills[0]
      ),
      skill: clampTalent(
        skillId !== undefined ? skillMap[String(skillId)] : fallbackSkills[1]
      ),
      burst: clampTalent(
        burstId !== undefined ? skillMap[String(burstId)] : fallbackSkills[2]
      ),
    };

    const charValidation = GoodCharacterSchema.safeParse({
      key: charKey,
      level,
      ascension,
      constellation,
      talent,
      ...(charIcon ? { icon: charIcon } : {}),
      source: "enka",
      updatedAt: now,
    });
    if (charValidation.success) {
      characters.push(charValidation.data);
    } else {
      warnings.push(
        `Personagem ${charKey} ignorado na tradução Enka: ${charValidation.error.issues[0]?.message ?? "inválido"}`
      );
      continue;
    }

    for (const equip of avatar.equipList ?? []) {
      const flat = equip.flat;
      if (equip.weapon || flat?.itemType === "ITEM_WEAPON") {
        const wData = equip.weapon;
        if (!wData) continue;

        const hash =
          flat?.nameTextMapHash !== undefined ? String(flat.nameTextMapHash) : "";
        const enWeaponName = hash ? store.loc.en?.[hash] : undefined;
        let weaponKey = enWeaponName ? toGoodKey(enWeaponName) : "";
        let fallbackWeaponIcon: string | undefined;

        if (!weaponKey) {
          const dbWeapon = getWeaponByNumericId(equip.itemId);
          if (dbWeapon) {
            weaponKey = dbWeapon.goodKey;
            fallbackWeaponIcon = dbWeapon.iconFilename || undefined;
          } else {
            const yattaWeapon = fallbacks?.weapons.get(equip.itemId);
            if (yattaWeapon) {
              weaponKey = yattaWeapon.goodKey;
              fallbackWeaponIcon = yattaWeapon.icon;
            }
          }
        }

        if (!weaponKey) {
          warnings.push(
            `Arma ID ${equip.itemId} de ${charKey} sem nome em loc.json, genshin-db ou Yatta; ignorada.`
          );
          continue;
        }

        const wLevel = Math.max(1, Math.min(90, wData.level));
        const wAscension = Math.max(
          minAscensionForLevel(wLevel, true),
          Math.min(6, wData.promoteLevel ?? minAscensionForLevel(wLevel, true))
        );
        const affixVal = Object.values(wData.affixMap ?? {})[0] ?? 0;
        const refinement = Math.max(1, Math.min(5, 1 + affixVal));
        const fingerPrint = `enka_w_${charKey}_${weaponKey}`;

        const rawFlatIcon = normalizeIconFilename(flat?.icon) ?? undefined;
        const resolvedIcon =
          rawFlatIcon ||
          getWeaponCatalogEntry(weaponKey)?.iconFilename ||
          fallbackWeaponIcon ||
          undefined;

        const parsedWeapon = GoodWeaponSchema.safeParse({
          id: `${fingerPrint}_${now}`,
          key: weaponKey,
          level: wLevel,
          ascension: wAscension,
          refinement,
          location: charKey,
          lock: false,
          ...(resolvedIcon ? { icon: resolvedIcon } : {}),
          source: "enka",
          updatedAt: now,
        });
        if (parsedWeapon.success) {
          weapons.push({ ...parsedWeapon.data, enkaFingerPrint: fingerPrint });
        }
      } else if (equip.reliquary || flat?.itemType === "ITEM_RELIQUARY") {
        const rData = equip.reliquary;
        if (!flat) continue;

        const slotKey = ENKA_EQUIP_TYPE_TO_SLOT[flat.equipType ?? ""];
        const mainStatKey =
          ENKA_PROP_TO_GOOD_STAT[flat.reliquaryMainstat?.mainPropId ?? ""];

        // Só ignora se realmente faltar slotKey ou mainStatKey
        if (!slotKey || !mainStatKey) {
          warnings.push(
            `Artefato ID ${equip.itemId} de ${charKey} sem slot ou atributo principal válidos ignorado.`
          );
          continue;
        }

        const setHash =
          flat.setNameTextMapHash !== undefined
            ? String(flat.setNameTextMapHash)
            : "";
        const enSetName = setHash ? store.loc.en?.[setHash] : undefined;
        let setKey = enSetName ? toGoodKey(enSetName) : "";

        const setId = extractArtifactSetId(equip);
        const dbArtByIcon = getArtifactByIconFilename(flat.icon);
        const dbArtById =
          setId !== null ? getArtifactByNumericId(setId) : undefined;
        const yattaArt =
          setId !== null ? fallbacks?.artifactsBySetId.get(setId) : undefined;

        if (!setKey) {
          setKey =
            dbArtByIcon?.goodKey ??
            dbArtById?.goodKey ??
            yattaArt?.goodKey ??
            (setId !== null ? `ArtifactSet${setId}` : `Artifact${equip.itemId}`);
        }

        const rarity = Math.max(1, Math.min(5, flat.rankLevel ?? 5));
        const rawLevel = rData
          ? Math.max(0, Math.min(20, rData.level >= 1 ? rData.level - 1 : 0))
          : 0;
        const maxLvlByRarity: Record<number, number> = {
          1: 4,
          2: 4,
          3: 12,
          4: 16,
          5: 20,
        };
        const levelArt = Math.min(rawLevel, maxLvlByRarity[rarity] ?? 20);

        // Nunca descarta artefato por substats ausente ou vazio (comum em +0 ou 3★/4★)
        const substats = (flat.reliquarySubstats ?? [])
          .map((s) => {
            const k = ENKA_PROP_TO_GOOD_STAT[s.appendPropId];
            if (!k) return null;
            return { key: k, value: Math.max(0, s.statValue) };
          })
          .filter((s): s is { key: ArtifactStatKey; value: number } => Boolean(s))
          .slice(0, 4);

        const rawFlatIcon = normalizeIconFilename(flat.icon) ?? undefined;
        const resolvedIcon =
          rawFlatIcon ||
          getArtifactCatalogEntry(setKey)?.slotIcons[slotKey] ||
          dbArtByIcon?.slotIcons[slotKey] ||
          dbArtById?.slotIcons[slotKey] ||
          yattaArt?.slotIcons?.[slotKey] ||
          yattaArt?.icon ||
          undefined;

        const fingerPrint = `enka_a_${charKey}_${slotKey}_${setKey}_${mainStatKey}`;
        const parsedArt = GoodArtifactSchema.safeParse({
          id: `${fingerPrint}_${now}`,
          setKey,
          slotKey,
          level: levelArt,
          rarity,
          mainStatKey,
          location: charKey,
          lock: false,
          substats,
          ...(resolvedIcon ? { icon: resolvedIcon } : {}),
          source: "enka",
          updatedAt: now,
        });

        if (parsedArt.success) {
          artifacts.push({ ...parsedArt.data, enkaFingerPrint: fingerPrint });
        } else {
          warnings.push(
            `Artefato ID ${equip.itemId} de ${charKey} rejeitado na validação: ${parsedArt.error.issues[0]?.message ?? "inválido"}`
          );
        }
      }
    }
  }

  return { characters, weapons, artifacts, warnings };
}

export interface NonDestructiveMergeResult {
  characters: Record<string, GoodCharacter>;
  weapons: Record<string, GoodWeapon>;
  artifacts: Record<string, GoodArtifact>;
  updatedCharacters: string[];
  addedCharacters: string[];
  syncedWeaponsCount: number;
  syncedArtifactsCount: number;
}

/**
 * Merge seletivo e não destrutivo:
 * - Atualiza apenas os personagens presentes na vitrine (`avatarInfoList`), preservando todos os demais.
 * - Atualiza ou cria as armas/artefatos equipados nos personagens da vitrine.
 * - Caso um personagem tenha trocado de equipamento, move o item anterior para a mochila (`location: ""`) sem nunca apagá-lo.
 */
export function mergeEnkaIntoAccount(
  existingCharacters: Record<string, GoodCharacter>,
  existingWeapons: Record<string, GoodWeapon>,
  existingArtifacts: Record<string, GoodArtifact>,
  translated: TranslatedEnkaData
): NonDestructiveMergeResult {
  const nextCharacters: Record<string, GoodCharacter> = { ...existingCharacters };
  const nextWeapons: Record<string, GoodWeapon> = { ...existingWeapons };
  const nextArtifacts: Record<string, GoodArtifact> = { ...existingArtifacts };

  const updatedCharacters: string[] = [];
  const addedCharacters: string[] = [];

  for (const char of translated.characters) {
    const existingChar = nextCharacters[char.key];
    if (existingChar) {
      updatedCharacters.push(char.key);
    } else {
      addedCharacters.push(char.key);
    }
    const mergedIcon = char.icon ?? existingChar?.icon;
    nextCharacters[char.key] = {
      ...char,
      ...(mergedIcon ? { icon: mergedIcon } : {}),
    };
  }

  // Merge armas dos personagens da vitrine
  const incomingWeaponByChar = new Map<
    string,
    GoodWeapon & { enkaFingerPrint: string }
  >();
  for (const w of translated.weapons) {
    incomingWeaponByChar.set(w.location, w);
  }

  let syncedWeaponsCount = 0;
  for (const [charKey, incoming] of incomingWeaponByChar.entries()) {
    let matchedId: string | null = null;
    for (const [id, existing] of Object.entries(nextWeapons)) {
      if (existing.location === charKey) {
        if (existing.key === incoming.key && !matchedId) {
          matchedId = id;
        } else {
          // Desequipa arma antiga do personagem sem apagar
          nextWeapons[id] = { ...existing, location: "" };
        }
      }
    }

    const { enkaFingerPrint, ...cleanWeapon } = incoming;
    void enkaFingerPrint;
    const targetId = matchedId ?? cleanWeapon.id;
    const existingWeapon = matchedId ? nextWeapons[matchedId] : undefined;
    const mergedIcon = cleanWeapon.icon ?? existingWeapon?.icon;
    nextWeapons[targetId] = {
      ...cleanWeapon,
      id: targetId,
      ...(mergedIcon ? { icon: mergedIcon } : {}),
      lock: existingWeapon?.lock ?? cleanWeapon.lock,
    };
    syncedWeaponsCount += 1;
  }

  // Merge artefatos dos personagens da vitrine
  const incomingArtifactsByCharSlot = new Map<
    string,
    GoodArtifact & { enkaFingerPrint: string }
  >();
  for (const art of translated.artifacts) {
    incomingArtifactsByCharSlot.set(`${art.location}::${art.slotKey}`, art);
  }

  let syncedArtifactsCount = 0;
  for (const [charSlot, incoming] of incomingArtifactsByCharSlot.entries()) {
    const [charKey, slotKey] = charSlot.split("::");
    let matchedId: string | null = null;

    for (const [id, existing] of Object.entries(nextArtifacts)) {
      if (existing.location === charKey && existing.slotKey === slotKey) {
        if (
          existing.setKey === incoming.setKey &&
          existing.mainStatKey === incoming.mainStatKey &&
          existing.rarity === incoming.rarity &&
          !matchedId
        ) {
          matchedId = id;
        } else {
          // Desequipa artefato antigo do slot sem apagar
          nextArtifacts[id] = { ...existing, location: "" };
        }
      }
    }

    const { enkaFingerPrint, ...cleanArt } = incoming;
    void enkaFingerPrint;
    const targetId = matchedId ?? cleanArt.id;
    const existingArt = matchedId ? nextArtifacts[matchedId] : undefined;
    const mergedIcon = cleanArt.icon ?? existingArt?.icon;
    nextArtifacts[targetId] = {
      ...cleanArt,
      id: targetId,
      ...(mergedIcon ? { icon: mergedIcon } : {}),
      lock: existingArt?.lock ?? cleanArt.lock,
      favorite: existingArt?.favorite,
      discard: existingArt?.discard,
      elixirCrafted: existingArt?.elixirCrafted,
    };
    syncedArtifactsCount += 1;
  }

  return {
    characters: nextCharacters,
    weapons: nextWeapons,
    artifacts: nextArtifacts,
    updatedCharacters,
    addedCharacters,
    syncedWeaponsCount,
    syncedArtifactsCount,
  };
}
