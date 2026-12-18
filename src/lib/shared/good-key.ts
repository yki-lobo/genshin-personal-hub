import type { ArtifactSlot, ArtifactStatKey } from "@/lib/schemas/good-firestore";

/**
 * Converte um nome oficial em inglês para uma chave GOOD canônica em PascalCase
 * contendo apenas letras e dígitos (ex.: `"The Catch"` -> `"TheCatch"`, `"Hu Tao"` -> `"HuTao"`).
 */
export function toGoodKey(englishName: string): string {
  const normalized = englishName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’"«»„“”`]/g, "");

  const tokens = normalized.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return tokens
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join("");
}

export function normalizeLookupText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’"«»„“”`]/g, "")
    .replace(/[^A-Za-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export const SLOT_LABELS_PT: Record<ArtifactSlot, string> = {
  flower: "Flor da Vida",
  plume: "Pena da Morte",
  sands: "Areia do Tempo",
  goblet: "Cálice de Erátema",
  circlet: "Tiara de Logos",
};

export const STAT_LABELS_PT: Record<ArtifactStatKey, string> = {
  hp: "Vida",
  hp_: "Vida %",
  atk: "ATQ",
  atk_: "ATQ %",
  def: "DEF",
  def_: "DEF %",
  eleMas: "Proficiência Elemental",
  enerRech_: "Recarga de Energia %",
  heal_: "Bônus de Cura %",
  critRate_: "Taxa Crítica %",
  critDMG_: "Dano Crítico %",
  physical_dmg_: "Bônus de Dano Físico %",
  anemo_dmg_: "Bônus de Dano Anemo %",
  geo_dmg_: "Bônus de Dano Geo %",
  electro_dmg_: "Bônus de Dano Electro %",
  hydro_dmg_: "Bônus de Dano Hydro %",
  pyro_dmg_: "Bônus de Dano Pyro %",
  cryo_dmg_: "Bônus de Dano Cryo %",
  dendro_dmg_: "Bônus de Dano Dendro %",
};

export const PERCENT_STATS = new Set<ArtifactStatKey>([
  "hp_",
  "atk_",
  "def_",
  "enerRech_",
  "heal_",
  "critRate_",
  "critDMG_",
  "physical_dmg_",
  "anemo_dmg_",
  "geo_dmg_",
  "electro_dmg_",
  "hydro_dmg_",
  "pyro_dmg_",
  "cryo_dmg_",
  "dendro_dmg_",
]);

export function formatStatValue(key: ArtifactStatKey, value: number): string {
  const formatted = Number.isInteger(value)
    ? String(value)
    : value.toFixed(1).replace(/\.0$/, "");
  return PERCENT_STATS.has(key) ? `${formatted}%` : formatted;
}

export function minAscensionForLevel(level: number, isWeapon = false): number {
  if (level <= 20) return 0;
  if (level <= 40) return 1;
  if (level <= 50) return 2;
  if (level <= 60) return 3;
  if (level <= 70) return 4;
  if (level <= 80) return 5;
  if (isWeapon) return 6;
  return 6;
}

export function maxLevelForAscension(ascension: number, isWeapon = false): number {
  const caps = isWeapon
    ? [20, 40, 50, 60, 70, 80, 90]
    : [20, 40, 50, 60, 70, 80, 100];
  return caps[ascension] ?? (isWeapon ? 90 : 100);
}

export const ARTIFACT_MAX_LEVEL_BY_RARITY: Record<number, number> = {
  1: 4,
  2: 4,
  3: 12,
  4: 16,
  5: 20,
};

export const WEEKDAY_LABELS_PT: Record<number, string> = {
  0: "Domingo (Todos os Domínios abertos)",
  1: "Segunda-feira",
  2: "Terça-feira",
  3: "Quarta-feira",
  4: "Quinta-feira",
  5: "Sexta-feira",
  6: "Sábado",
};

export function normalizeIconFilename(filename?: string | null): string | null {
  if (!filename) return null;
  const cleaned = filename
    .trim()
    .replace(/^\/+/, "")
    .replace(/^reliquary\//i, "")
    .replace(/\.png$/i, "");
  return cleaned || null;
}

export function getYattaIconUrl(filename?: string | null): string | null {
  if (!filename) return null;
  const trimmed = filename.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const cleaned = normalizeIconFilename(trimmed);
  if (!cleaned) return null;

  if (/^UI_RelicIcon_/i.test(cleaned)) {
    return `https://gi.yatta.moe/assets/UI/reliquary/${cleaned}.png`;
  }

  if (/^UI_EquipIcon_.*_Awaken$/i.test(cleaned)) {
    const base = cleaned.replace(/_Awaken$/i, "");
    return `https://gi.yatta.moe/assets/UI/${base}.png`;
  }

  return `https://gi.yatta.moe/assets/UI/${cleaned}.png`;
}

export function getEnkaIconFallbackUrl(filename?: string | null): string | null {
  const cleaned = normalizeIconFilename(filename);
  if (!cleaned) return null;
  return `https://enka.network/ui/${cleaned}.png`;
}

export function deriveFallbackIconUrlFromSrc(
  src?: string | null,
  rawIcon?: string | null
): string | null {
  if (rawIcon) {
    const enkaFromRaw = getEnkaIconFallbackUrl(rawIcon);
    if (enkaFromRaw && enkaFromRaw !== src) {
      return enkaFromRaw;
    }
  }
  if (!src) return null;
  const yattaPrefix = "https://gi.yatta.moe/assets/UI/";
  if (src.startsWith(yattaPrefix)) {
    const extracted = src.slice(yattaPrefix.length);
    const enkaFromSrc = getEnkaIconFallbackUrl(extracted);
    if (enkaFromSrc && enkaFromSrc !== src) {
      return enkaFromSrc;
    }
  }
  return null;
}
