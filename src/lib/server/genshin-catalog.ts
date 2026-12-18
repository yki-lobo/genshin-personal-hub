import "server-only";

import genshindb, { type Items } from "genshin-db";
import { getYattaIconUrl, normalizeLookupText, toGoodKey } from "@/lib/shared/good-key";

export interface CharacterCatalogEntry {
  goodKey: string;
  nameEn: string;
  namePt: string;
  rarity: 4 | 5;
  elementEn: string;
  elementPt: string;
  weaponType: string;
  weaponTextPt: string;
  iconFilename: string;
  iconUrl: string | null;
  costsKeyEn: string;
  talentKeyEn: string;
}

export interface WeaponCatalogEntry {
  goodKey: string;
  nameEn: string;
  namePt: string;
  rarity: number;
  weaponType: string;
  weaponTextPt: string;
  substatPt: string;
  iconFilename: string;
  iconUrl: string | null;
  lookupNameEn: string;
}

export interface ArtifactCatalogEntry {
  goodKey: string;
  nameEn: string;
  namePt: string;
  rarityList: number[];
  effect2Pc: string;
  effect4Pc: string;
  slotIcons: Partial<Record<"flower" | "plume" | "sands" | "goblet" | "circlet", string>>;
  iconUrl: string | null;
}

export interface MaterialCatalogEntry {
  id: number;
  goodKey: string;
  nameEn: string;
  namePt: string;
  rarity: number;
  category: string;
  typeTextPt: string;
  dropDomainNamePt: string | null;
  daysOfWeekIndices: number[]; // 0=Domingo .. 6=Sabado
  daysOfWeekPt: string[];
  iconFilename: string;
  iconUrl: string | null;
}

const EN_DAY_TO_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const PT_DAY_TO_INDEX: Record<string, number> = {
  domingo: 0,
  "segunda-feira": 1,
  segunda: 1,
  "terca-feira": 2,
  terca: 2,
  "quarta-feira": 3,
  quarta: 3,
  "quinta-feira": 4,
  quinta: 4,
  "sexta-feira": 5,
  sexta: 5,
  sabado: 6,
};

const TRAVELER_ELEMENTS: Array<{
  suffix: string;
  elementEn: string;
  elementPt: string;
}> = [
  { suffix: "Anemo", elementEn: "Anemo", elementPt: "Anemo" },
  { suffix: "Geo", elementEn: "Geo", elementPt: "Geo" },
  { suffix: "Electro", elementEn: "Electro", elementPt: "Electro" },
  { suffix: "Dendro", elementEn: "Dendro", elementPt: "Dendro" },
  { suffix: "Hydro", elementEn: "Hydro", elementPt: "Hydro" },
  { suffix: "Pyro", elementEn: "Pyro", elementPt: "Pyro" },
  { suffix: "Cryo", elementEn: "Cryo", elementPt: "Cryo" },
];

interface CatalogIndex {
  characters: Map<string, CharacterCatalogEntry>;
  charactersById: Map<number, CharacterCatalogEntry>;
  weapons: Map<string, WeaponCatalogEntry>;
  weaponsById: Map<number, WeaponCatalogEntry>;
  artifacts: Map<string, ArtifactCatalogEntry>;
  artifactsById: Map<number, ArtifactCatalogEntry>;
  artifactsByIcon: Map<string, ArtifactCatalogEntry>;
  materials: Map<string, MaterialCatalogEntry>;
  materialsById: Map<number, MaterialCatalogEntry>;
}

let cachedCatalog: CatalogIndex | null = null;

function parseDaysOfWeek(
  daysEn?: string[],
  daysPt?: string[]
): number[] {
  const result = new Set<number>();
  for (const d of daysEn ?? []) {
    const idx = EN_DAY_TO_INDEX[normalizeLookupText(d)];
    if (typeof idx === "number") result.add(idx);
  }
  if (result.size === 0) {
    for (const d of daysPt ?? []) {
      const idx = PT_DAY_TO_INDEX[normalizeLookupText(d)];
      if (typeof idx === "number") result.add(idx);
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

function buildCatalogIndex(): CatalogIndex {
  const characters = new Map<string, CharacterCatalogEntry>();
  const charactersById = new Map<number, CharacterCatalogEntry>();
  const weapons = new Map<string, WeaponCatalogEntry>();
  const weaponsById = new Map<number, WeaponCatalogEntry>();
  const artifacts = new Map<string, ArtifactCatalogEntry>();
  const artifactsById = new Map<number, ArtifactCatalogEntry>();
  const artifactsByIcon = new Map<string, ArtifactCatalogEntry>();
  const materials = new Map<string, MaterialCatalogEntry>();
  const materialsById = new Map<number, MaterialCatalogEntry>();

  const enOpts = {
    queryLanguages: [genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  };
  const ptOpts = {
    queryLanguages: [genshindb.Language.English],
    resultLanguage: genshindb.Language.Portuguese,
  };

  // 1. Personagens
  const charNames =
    genshindb.characters("names", {
      matchCategories: true,
      resultLanguage: genshindb.Language.English,
    }) ?? [];

  for (const enName of charNames) {
    const enChar = genshindb.characters(enName, enOpts);
    if (!enChar) continue;
    const ptChar = genshindb.characters(enName, ptOpts) ?? enChar;
    const goodKey = toGoodKey(enChar.name);
    if (!goodKey) continue;

    const iconFilename = enChar.images?.filename_icon ?? "";
    const entry: CharacterCatalogEntry = {
      goodKey,
      nameEn: enChar.name,
      namePt: ptChar.name,
      rarity: enChar.rarity === 4 ? 4 : 5,
      elementEn: enChar.elementText || "None",
      elementPt: ptChar.elementText || "Nenhum",
      weaponType: enChar.weaponType,
      weaponTextPt: ptChar.weaponText || "",
      iconFilename,
      iconUrl: getYattaIconUrl(iconFilename),
      costsKeyEn: enChar.name,
      talentKeyEn: enChar.name,
    };
    characters.set(goodKey, entry);
    if (typeof enChar.id === "number" && Number.isFinite(enChar.id)) {
      charactersById.set(enChar.id, entry);
    }
  }

  // Adiciona variantes canonicas GOOD do Viajante (TravelerAnemo .. TravelerCryo)
  const aetherEn = genshindb.characters("Aether", enOpts);
  const aetherPt = genshindb.characters("Aether", ptOpts);
  for (const el of TRAVELER_ELEMENTS) {
    const goodKey = `Traveler${el.suffix}`;
    const iconFilename = aetherEn?.images?.filename_icon ?? "UI_AvatarIcon_PlayerBoy";
    characters.set(goodKey, {
      goodKey,
      nameEn: `Traveler (${el.elementEn})`,
      namePt: `Viajante (${el.elementPt})`,
      rarity: 5,
      elementEn: el.elementEn,
      elementPt: el.elementPt,
      weaponType: aetherEn?.weaponType ?? "WEAPON_SWORD_ONE_HAND",
      weaponTextPt: aetherPt?.weaponText ?? "Espada",
      iconFilename,
      iconUrl: getYattaIconUrl(iconFilename),
      costsKeyEn: "Aether",
      talentKeyEn: `Traveler (${el.elementEn})`,
    });
  }

  // 2. Armas
  const weaponNames =
    genshindb.weapons("names", {
      matchCategories: true,
      resultLanguage: genshindb.Language.English,
    }) ?? [];

  for (const enName of weaponNames) {
    const enWeapon = genshindb.weapons(enName, enOpts);
    if (!enWeapon) continue;
    const ptWeapon = genshindb.weapons(enName, ptOpts) ?? enWeapon;
    const goodKey = toGoodKey(enWeapon.name);
    if (!goodKey) continue;

    const iconFilename = enWeapon.images?.filename_icon ?? "";
    const entry: WeaponCatalogEntry = {
      goodKey,
      nameEn: enWeapon.name,
      namePt: ptWeapon.name,
      rarity: enWeapon.rarity,
      weaponType: enWeapon.weaponType,
      weaponTextPt: ptWeapon.weaponText || "",
      substatPt: ptWeapon.mainStatText || "",
      iconFilename,
      iconUrl: getYattaIconUrl(iconFilename),
      lookupNameEn: enWeapon.name,
    };
    weapons.set(goodKey, entry);
    if (typeof enWeapon.id === "number" && Number.isFinite(enWeapon.id)) {
      weaponsById.set(enWeapon.id, entry);
    }
  }

  // 3. Conjuntos de Artefatos
  const artifactNames =
    genshindb.artifacts("names", {
      matchCategories: true,
      resultLanguage: genshindb.Language.English,
    }) ?? [];

  for (const enName of artifactNames) {
    const enArt = genshindb.artifacts(enName, enOpts);
    if (!enArt) continue;
    const ptArt = genshindb.artifacts(enName, ptOpts) ?? enArt;
    const goodKey = toGoodKey(enArt.name);
    if (!goodKey) continue;

    const slotIcons: ArtifactCatalogEntry["slotIcons"] = {
      flower: enArt.images?.filename_flower,
      plume: enArt.images?.filename_plume,
      sands: enArt.images?.filename_sands,
      goblet: enArt.images?.filename_goblet,
      circlet: enArt.images?.filename_circlet,
    };
    const primaryIcon =
      slotIcons.flower ||
      slotIcons.circlet ||
      slotIcons.plume ||
      slotIcons.sands ||
      slotIcons.goblet;

    const entry: ArtifactCatalogEntry = {
      goodKey,
      nameEn: enArt.name,
      namePt: ptArt.name,
      rarityList: enArt.rarityList ?? [4, 5],
      effect2Pc: ptArt.effect2Pc ?? "",
      effect4Pc: ptArt.effect4Pc ?? "",
      slotIcons,
      iconUrl: getYattaIconUrl(primaryIcon),
    };
    artifacts.set(goodKey, entry);
    if (typeof enArt.id === "number" && Number.isFinite(enArt.id)) {
      artifactsById.set(enArt.id, entry);
    }
    for (const iconFile of Object.values(slotIcons)) {
      if (iconFile) {
        artifactsByIcon.set(iconFile, entry);
      }
    }
  }

  // 4. Materiais
  const materialNames =
    genshindb.materials("names", {
      matchCategories: true,
      resultLanguage: genshindb.Language.English,
    }) ?? [];

  for (const enName of materialNames) {
    const enMat = genshindb.materials(enName, enOpts);
    if (!enMat) continue;
    const ptMat = genshindb.materials(enName, ptOpts) ?? enMat;
    const goodKey = toGoodKey(enMat.name);
    if (!goodKey) continue;

    const iconFilename = enMat.images?.filename_icon ?? "";
    const entry: MaterialCatalogEntry = {
      id: enMat.id,
      goodKey,
      nameEn: enMat.name,
      namePt: ptMat.name,
      rarity: enMat.rarity ?? 1,
      category: enMat.category,
      typeTextPt: ptMat.typeText || "",
      dropDomainNamePt: ptMat.dropDomainName ?? null,
      daysOfWeekIndices: parseDaysOfWeek(enMat.daysOfWeek, ptMat.daysOfWeek),
      daysOfWeekPt: ptMat.daysOfWeek ?? [],
      iconFilename,
      iconUrl: getYattaIconUrl(iconFilename),
    };

    materialsById.set(enMat.id, entry);
    if (!materials.has(goodKey)) {
      materials.set(goodKey, entry);
    }
  }

  return {
    characters,
    charactersById,
    weapons,
    weaponsById,
    artifacts,
    artifactsById,
    artifactsByIcon,
    materials,
    materialsById,
  };
}

export function getCatalogIndex(): CatalogIndex {
  if (!cachedCatalog) {
    cachedCatalog = buildCatalogIndex();
  }
  return cachedCatalog;
}

export function getCharacterCatalogEntry(
  goodKey: string
): CharacterCatalogEntry | undefined {
  return getCatalogIndex().characters.get(goodKey);
}

export function getCharacterByNumericId(
  id: number
): CharacterCatalogEntry | undefined {
  return getCatalogIndex().charactersById.get(id);
}

export function getWeaponCatalogEntry(
  goodKey: string
): WeaponCatalogEntry | undefined {
  return getCatalogIndex().weapons.get(goodKey);
}

export function getWeaponByNumericId(
  id: number
): WeaponCatalogEntry | undefined {
  return getCatalogIndex().weaponsById.get(id);
}

export function getArtifactCatalogEntry(
  goodKey: string
): ArtifactCatalogEntry | undefined {
  return getCatalogIndex().artifacts.get(goodKey);
}

export function getArtifactByNumericId(
  id: number
): ArtifactCatalogEntry | undefined {
  return getCatalogIndex().artifactsById.get(id);
}

export function getArtifactByIconFilename(
  icon?: string | null
): ArtifactCatalogEntry | undefined {
  if (!icon) return undefined;
  const cleaned = icon
    .trim()
    .replace(/^\/+/, "")
    .replace(/^reliquary\//i, "")
    .replace(/\.png$/i, "");
  if (!cleaned) return undefined;
  return getCatalogIndex().artifactsByIcon.get(cleaned);
}

export function getMaterialCatalogEntry(
  goodKey: string
): MaterialCatalogEntry | undefined {
  return getCatalogIndex().materials.get(goodKey);
}

export function getMaterialByNumericId(
  id: number
): MaterialCatalogEntry | undefined {
  return getCatalogIndex().materialsById.get(id);
}

export function getCharacterAscensionCosts(
  goodKey: string
): Record<string, Items[]> | null {
  const entry = getCharacterCatalogEntry(goodKey);
  if (!entry) return null;
  const charData = genshindb.characters(entry.costsKeyEn, {
    queryLanguages: [genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  });
  return (charData?.costs as Record<string, Items[]> | undefined) ?? null;
}

export function getCharacterTalentCosts(
  goodKey: string
): Record<string, Items[]> | null {
  const entry = getCharacterCatalogEntry(goodKey);
  if (!entry) return null;
  const talentData = genshindb.talents(entry.talentKeyEn, {
    queryLanguages: [genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  });
  return (talentData?.costs as Record<string, Items[]> | undefined) ?? null;
}

export function getWeaponAscensionCosts(
  goodKey: string
): Record<string, Items[]> | null {
  const entry = getWeaponCatalogEntry(goodKey);
  if (!entry) return null;
  const weaponData = genshindb.weapons(entry.lookupNameEn, {
    queryLanguages: [genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  });
  return (weaponData?.costs as Record<string, Items[]> | undefined) ?? null;
}

export type CatalogSearchType =
  | "characters"
  | "weapons"
  | "artifacts"
  | "materials";

export interface CatalogSearchResult {
  goodKey: string;
  namePt: string;
  nameEn: string;
  rarity?: number;
  subtitle: string;
  iconUrl: string | null;
  iconFilename?: string;
  slotIcons?: ArtifactCatalogEntry["slotIcons"];
}

export function searchCatalog(
  type: CatalogSearchType,
  query: string,
  limit = 25
): CatalogSearchResult[] {
  const idx = getCatalogIndex();
  const normQuery = normalizeLookupText(query);

  const scoreItem = (namePt: string, nameEn: string, goodKey: string): number => {
    if (!normQuery) return 1;
    const pt = normalizeLookupText(namePt);
    const en = normalizeLookupText(nameEn);
    const gk = goodKey.toLowerCase();
    if (pt === normQuery || en === normQuery || gk === normQuery) return 100;
    if (pt.startsWith(normQuery) || en.startsWith(normQuery)) return 80;
    if (pt.includes(normQuery) || en.includes(normQuery) || gk.includes(normQuery)) {
      return 60;
    }
    return 0;
  };

  const results: Array<{ score: number; item: CatalogSearchResult }> = [];

  if (type === "characters") {
    for (const c of idx.characters.values()) {
      const score = scoreItem(c.namePt, c.nameEn, c.goodKey);
      if (score > 0) {
        results.push({
          score,
          item: {
            goodKey: c.goodKey,
            namePt: c.namePt,
            nameEn: c.nameEn,
            rarity: c.rarity,
            subtitle: `${c.rarity}★ · ${c.elementPt} · ${c.weaponTextPt}`,
            iconUrl: c.iconUrl,
            iconFilename: c.iconFilename || undefined,
          },
        });
      }
    }
  } else if (type === "weapons") {
    for (const w of idx.weapons.values()) {
      const score = scoreItem(w.namePt, w.nameEn, w.goodKey);
      if (score > 0) {
        results.push({
          score,
          item: {
            goodKey: w.goodKey,
            namePt: w.namePt,
            nameEn: w.nameEn,
            rarity: w.rarity,
            subtitle: `${w.rarity}★ · ${w.weaponTextPt}${w.substatPt ? ` · ${w.substatPt}` : ""}`,
            iconUrl: w.iconUrl,
            iconFilename: w.iconFilename || undefined,
          },
        });
      }
    }
  } else if (type === "artifacts") {
    for (const a of idx.artifacts.values()) {
      const score = scoreItem(a.namePt, a.nameEn, a.goodKey);
      if (score > 0) {
        const maxRarity = Math.max(...a.rarityList);
        const defaultIcon =
          a.slotIcons.flower ||
          a.slotIcons.circlet ||
          a.slotIcons.plume ||
          a.slotIcons.sands ||
          a.slotIcons.goblet;
        results.push({
          score,
          item: {
            goodKey: a.goodKey,
            namePt: a.namePt,
            nameEn: a.nameEn,
            rarity: maxRarity,
            subtitle: `${a.rarityList.join("/")}★ · Conjunto de Artefatos`,
            iconUrl: a.iconUrl,
            iconFilename: defaultIcon,
            slotIcons: a.slotIcons,
          },
        });
      }
    }
  } else {
    for (const m of idx.materials.values()) {
      const score = scoreItem(m.namePt, m.nameEn, m.goodKey);
      if (score > 0) {
        results.push({
          score,
          item: {
            goodKey: m.goodKey,
            namePt: m.namePt,
            nameEn: m.nameEn,
            rarity: m.rarity,
            subtitle: m.typeTextPt || m.category,
            iconUrl: m.iconUrl,
            iconFilename: m.iconFilename || undefined,
          },
        });
      }
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.item.namePt.localeCompare(b.item.namePt))
    .slice(0, limit)
    .map((r) => r.item);
}

/**
 * Fallback ISR server-side via Project Amber API (gi.yatta.moe) com revalidate 86400s
 * caso um item recém-lançado ainda não conste no snapshot local do genshin-db.
 */
export async function fetchYattaCatalogFallback<T = unknown>(
  resourcePath: string
): Promise<T | null> {
  const cleanPath = resourcePath.replace(/^\/+/, "");
  const url = `https://gi.yatta.moe/api/v2/pt/${cleanPath}`;
  try {
    const res = await fetch(url, {
      next: { revalidate: 86400 },
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: T };
    return json.data ?? null;
  } catch {
    return null;
  }
}
