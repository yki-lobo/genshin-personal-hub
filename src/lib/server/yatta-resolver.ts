import "server-only";

import type { ArtifactSlot } from "@/lib/schemas/good-firestore";
import type { FullAccountState } from "@/lib/shared/account-state";
import {
  getYattaIconUrl,
  normalizeIconFilename,
  toGoodKey,
} from "@/lib/shared/good-key";
import {
  getArtifactCatalogEntry,
  getCharacterCatalogEntry,
  getWeaponCatalogEntry,
} from "./genshin-catalog";

const YATTA_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const YATTA_TIMEOUT_MS = 4500;

export interface YattaAvatarMeta {
  id: number;
  goodKey: string;
  nameEn: string;
  namePt: string;
  elementEn: string;
  elementPt: string;
  rarity: 4 | 5;
  weaponType: string;
  weaponTextPt: string;
  icon: string;
  iconUrl: string | null;
  fetchedAt: number;
}

export interface YattaWeaponMeta {
  id: number;
  goodKey: string;
  nameEn: string;
  namePt: string;
  rarity: number;
  weaponType: string;
  weaponTextPt: string;
  icon: string;
  iconUrl: string | null;
  fetchedAt: number;
}

export interface YattaReliquaryMeta {
  id: number;
  goodKey: string;
  nameEn: string;
  namePt: string;
  icon: string;
  slotIcons: Partial<Record<ArtifactSlot, string>>;
  iconUrl: string | null;
  fetchedAt: number;
}

const ELEMENT_MAP: Record<string, { en: string; pt: string }> = {
  ice: { en: "Cryo", pt: "Cryo" },
  cryo: { en: "Cryo", pt: "Cryo" },
  fire: { en: "Pyro", pt: "Pyro" },
  pyro: { en: "Pyro", pt: "Pyro" },
  water: { en: "Hydro", pt: "Hydro" },
  hydro: { en: "Hydro", pt: "Hydro" },
  wind: { en: "Anemo", pt: "Anemo" },
  anemo: { en: "Anemo", pt: "Anemo" },
  rock: { en: "Geo", pt: "Geo" },
  geo: { en: "Geo", pt: "Geo" },
  electric: { en: "Electro", pt: "Electro" },
  electro: { en: "Electro", pt: "Electro" },
  grass: { en: "Dendro", pt: "Dendro" },
  dendro: { en: "Dendro", pt: "Dendro" },
};

const WEAPON_TYPE_PT: Record<string, string> = {
  WEAPON_SWORD_ONE_HAND: "Espada",
  Sword: "Espada",
  WEAPON_CLAYMORE: "Espadão",
  Claymore: "Espadão",
  WEAPON_POLE: "Lança",
  Pole: "Lança",
  WEAPON_BOW: "Arco",
  Bow: "Arco",
  WEAPON_CATALYST: "Catalisador",
  Catalyst: "Catalisador",
};

const SUIT_TO_SLOT: Record<string, ArtifactSlot> = {
  EQUIP_BRACER: "flower",
  EQUIP_NECKLACE: "plume",
  EQUIP_SHOES: "sands",
  EQUIP_RING: "goblet",
  EQUIP_DRESS: "circlet",
};

const avatarByIdCache = new Map<number, YattaAvatarMeta>();
const avatarByKeyCache = new Map<string, YattaAvatarMeta>();

const weaponByIdCache = new Map<number, YattaWeaponMeta>();
const weaponByKeyCache = new Map<string, YattaWeaponMeta>();

const reliquaryByIdCache = new Map<number, YattaReliquaryMeta>();
const reliquaryByKeyCache = new Map<string, YattaReliquaryMeta>();

const indexFetchCache = new Map<
  string,
  { items: Record<string, Record<string, unknown>>; fetchedAt: number }
>();

function isFresh(ts: number): boolean {
  return Date.now() - ts < YATTA_CACHE_TTL_MS;
}

function mapElement(raw?: unknown): { en: string; pt: string } {
  if (typeof raw !== "string") return { en: "None", pt: "Nenhum" };
  return (
    ELEMENT_MAP[raw.trim().toLowerCase()] ?? {
      en: raw.trim() || "None",
      pt: raw.trim() || "Nenhum",
    }
  );
}

function mapWeaponTextPt(raw?: unknown): string {
  if (typeof raw !== "string") return "";
  return WEAPON_TYPE_PT[raw.trim()] ?? raw.trim();
}

async function fetchYattaJson<T>(path: string): Promise<T | null> {
  const cleanPath = path.replace(/^\/+/, "");
  const url = `https://gi.yatta.moe/api/v2/${cleanPath}`;
  try {
    const res = await fetch(url, {
      next: { revalidate: 86400 },
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(YATTA_TIMEOUT_MS),
    } as RequestInit);
    if (!res.ok) return null;
    const json = (await res.json()) as { response?: number; data?: T };
    return json?.data ?? null;
  } catch {
    return null;
  }
}

interface RawYattaAvatar {
  id?: number;
  rank?: number;
  name?: string;
  element?: string;
  weaponType?: string;
  icon?: string;
}

export async function fetchYattaAvatarById(
  avatarId: number
): Promise<YattaAvatarMeta | null> {
  const cached = avatarByIdCache.get(avatarId);
  if (cached && isFresh(cached.fetchedAt)) {
    return cached;
  }

  const [enData, ptData] = await Promise.all([
    fetchYattaJson<RawYattaAvatar>(`en/avatar/${avatarId}`),
    fetchYattaJson<RawYattaAvatar>(`pt/avatar/${avatarId}`),
  ]);

  const base = enData ?? ptData;
  if (!base?.name) return null;

  const goodKey = toGoodKey(enData?.name || base.name);
  if (!goodKey) return null;

  const icon = normalizeIconFilename(base.icon) ?? "";
  const el = mapElement(base.element);
  const weaponType =
    typeof base.weaponType === "string" ? base.weaponType : "";

  const meta: YattaAvatarMeta = {
    id: avatarId,
    goodKey,
    nameEn: enData?.name || base.name,
    namePt: ptData?.name || base.name,
    elementEn: el.en,
    elementPt: el.pt,
    rarity: base.rank === 4 ? 4 : 5,
    weaponType,
    weaponTextPt: mapWeaponTextPt(weaponType),
    icon,
    iconUrl: getYattaIconUrl(icon),
    fetchedAt: Date.now(),
  };

  avatarByIdCache.set(avatarId, meta);
  avatarByKeyCache.set(goodKey, meta);
  return meta;
}

interface RawYattaWeapon {
  id?: number;
  rank?: number;
  type?: string;
  name?: string;
  icon?: string;
}

export async function fetchYattaWeaponById(
  itemId: number
): Promise<YattaWeaponMeta | null> {
  const cached = weaponByIdCache.get(itemId);
  if (cached && isFresh(cached.fetchedAt)) {
    return cached;
  }

  const [enData, ptData] = await Promise.all([
    fetchYattaJson<RawYattaWeapon>(`en/weapon/${itemId}`),
    fetchYattaJson<RawYattaWeapon>(`pt/weapon/${itemId}`),
  ]);

  const base = enData ?? ptData;
  if (!base?.name) return null;

  const goodKey = toGoodKey(enData?.name || base.name);
  if (!goodKey) return null;

  const icon = normalizeIconFilename(base.icon) ?? "";
  const weaponType = typeof base.type === "string" ? base.type : "";

  const meta: YattaWeaponMeta = {
    id: itemId,
    goodKey,
    nameEn: enData?.name || base.name,
    namePt: ptData?.name || base.name,
    rarity: typeof base.rank === "number" ? base.rank : 4,
    weaponType,
    weaponTextPt: mapWeaponTextPt(weaponType),
    icon,
    iconUrl: getYattaIconUrl(icon),
    fetchedAt: Date.now(),
  };

  weaponByIdCache.set(itemId, meta);
  weaponByKeyCache.set(goodKey, meta);
  return meta;
}

interface RawYattaReliquary {
  id?: number;
  name?: string;
  icon?: string;
  suit?: Record<string, { icon?: string }>;
}

export async function fetchYattaReliquaryById(
  setId: number
): Promise<YattaReliquaryMeta | null> {
  const cached = reliquaryByIdCache.get(setId);
  if (cached && isFresh(cached.fetchedAt)) {
    return cached;
  }

  const [enData, ptData] = await Promise.all([
    fetchYattaJson<RawYattaReliquary>(`en/reliquary/${setId}`),
    fetchYattaJson<RawYattaReliquary>(`pt/reliquary/${setId}`),
  ]);

  const base = enData ?? ptData;
  if (!base?.name) return null;

  const goodKey = toGoodKey(enData?.name || base.name);
  if (!goodKey) return null;

  const slotIcons: Partial<Record<ArtifactSlot, string>> = {};
  if (base.suit) {
    for (const [equipType, slotKey] of Object.entries(SUIT_TO_SLOT)) {
      const cleaned = normalizeIconFilename(base.suit[equipType]?.icon);
      if (cleaned) {
        slotIcons[slotKey] = cleaned;
      }
    }
  }

  const primaryIcon =
    normalizeIconFilename(base.icon) ||
    slotIcons.flower ||
    slotIcons.circlet ||
    slotIcons.plume ||
    slotIcons.sands ||
    slotIcons.goblet ||
    "";

  const meta: YattaReliquaryMeta = {
    id: setId,
    goodKey,
    nameEn: enData?.name || base.name,
    namePt: ptData?.name || base.name,
    icon: primaryIcon,
    slotIcons,
    iconUrl: getYattaIconUrl(primaryIcon),
    fetchedAt: Date.now(),
  };

  reliquaryByIdCache.set(setId, meta);
  reliquaryByKeyCache.set(goodKey, meta);
  return meta;
}

export function getDynamicCharacterByKey(
  goodKey: string
): YattaAvatarMeta | undefined {
  const meta = avatarByKeyCache.get(goodKey);
  return meta && isFresh(meta.fetchedAt) ? meta : undefined;
}

export function getDynamicWeaponByKey(
  goodKey: string
): YattaWeaponMeta | undefined {
  const meta = weaponByKeyCache.get(goodKey);
  return meta && isFresh(meta.fetchedAt) ? meta : undefined;
}

export function getDynamicArtifactByKey(
  goodKey: string
): YattaReliquaryMeta | undefined {
  const meta = reliquaryByKeyCache.get(goodKey);
  return meta && isFresh(meta.fetchedAt) ? meta : undefined;
}

async function getYattaListItems(
  endpoint: string
): Promise<Record<string, Record<string, unknown>>> {
  const cached = indexFetchCache.get(endpoint);
  if (cached && isFresh(cached.fetchedAt)) {
    return cached.items;
  }

  const data = await fetchYattaJson<{
    items?: Record<string, Record<string, unknown>>;
  }>(endpoint);
  const items = data?.items ?? {};
  if (Object.keys(items).length > 0) {
    indexFetchCache.set(endpoint, { items, fetchedAt: Date.now() });
  }
  return items;
}

function findItemIdInIndex(
  items: Record<string, Record<string, unknown>>,
  goodKey: string
): number | null {
  for (const [idStr, item] of Object.entries(items)) {
    const rawName = typeof item.name === "string" ? item.name : "";
    if (!rawName) continue;
    if (toGoodKey(rawName) === goodKey) {
      const numericId =
        typeof item.id === "number"
          ? item.id
          : Number.parseInt(idStr.split("-")[0] ?? "", 10);
      if (Number.isFinite(numericId)) return numericId;
    }
  }
  return null;
}

/**
 * Em reinício frio do servidor ou após leitura do Firestore, aquece o cache
 * em memória com metadados da Project Amber API apenas para chaves que ainda
 * não constam no snapshot local do `genshin-db`.
 */
export async function warmDynamicMetadataForUnknownKeys(
  state: FullAccountState
): Promise<void> {
  const unknownCharKeys = Object.keys(state.roster.characters).filter(
    (key) => !getCharacterCatalogEntry(key) && !getDynamicCharacterByKey(key)
  );
  const unknownWeaponKeys = Array.from(
    new Set(
      Object.values(state.roster.weapons)
        .map((w) => w.key)
        .filter(
          (key) => !getWeaponCatalogEntry(key) && !getDynamicWeaponByKey(key)
        )
    )
  );
  const unknownArtifactKeys = Array.from(
    new Set(
      Object.values(state.artifacts)
        .map((a) => a.setKey)
        .filter(
          (key) =>
            !getArtifactCatalogEntry(key) && !getDynamicArtifactByKey(key)
        )
    )
  );

  const tasks: Promise<void>[] = [];

  if (unknownCharKeys.length > 0) {
    tasks.push(
      (async () => {
        const directIds = new Set<number>();
        const namedKeys: string[] = [];
        for (const k of unknownCharKeys) {
          const m = /^Avatar(\d+)$/.exec(k);
          if (m?.[1]) directIds.add(Number(m[1]));
          else namedKeys.push(k);
        }

        if (namedKeys.length > 0) {
          let list = await getYattaListItems("en/avatar");
          let missingAfterDefault = false;
          for (const k of namedKeys) {
            const foundId = findItemIdInIndex(list, k);
            if (foundId !== null) directIds.add(foundId);
            else missingAfterDefault = true;
          }
          if (missingAfterDefault) {
            list = await getYattaListItems("en/avatar?vh=");
            for (const k of namedKeys) {
              const foundId = findItemIdInIndex(list, k);
              if (foundId !== null) directIds.add(foundId);
            }
          }
        }

        await Promise.all(
          Array.from(directIds).map((id) => fetchYattaAvatarById(id))
        );
      })()
    );
  }

  if (unknownWeaponKeys.length > 0) {
    tasks.push(
      (async () => {
        let list = await getYattaListItems("en/weapon");
        const resolvedIds = new Set<number>();
        let missing = false;
        for (const k of unknownWeaponKeys) {
          const id = findItemIdInIndex(list, k);
          if (id !== null) resolvedIds.add(id);
          else missing = true;
        }
        if (missing) {
          list = await getYattaListItems("en/weapon?vh=");
          for (const k of unknownWeaponKeys) {
            const id = findItemIdInIndex(list, k);
            if (id !== null) resolvedIds.add(id);
          }
        }
        await Promise.all(
          Array.from(resolvedIds).map((id) => fetchYattaWeaponById(id))
        );
      })()
    );
  }

  if (unknownArtifactKeys.length > 0) {
    tasks.push(
      (async () => {
        const directIds = new Set<number>();
        const namedKeys: string[] = [];
        for (const k of unknownArtifactKeys) {
          const m = /^ArtifactSet(\d+)$/.exec(k);
          if (m?.[1]) directIds.add(Number(m[1]));
          else namedKeys.push(k);
        }

        if (namedKeys.length > 0) {
          let list = await getYattaListItems("en/reliquary");
          let missing = false;
          for (const k of namedKeys) {
            const id = findItemIdInIndex(list, k);
            if (id !== null) directIds.add(id);
            else missing = true;
          }
          if (missing) {
            list = await getYattaListItems("en/reliquary?vh=");
            for (const k of namedKeys) {
              const id = findItemIdInIndex(list, k);
              if (id !== null) directIds.add(id);
            }
          }
        }

        await Promise.all(
          Array.from(directIds).map((id) => fetchYattaReliquaryById(id))
        );
      })()
    );
  }

  await Promise.allSettled(tasks);
}
