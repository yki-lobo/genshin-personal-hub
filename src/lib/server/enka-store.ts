import "server-only";

export interface EnkaCharacterStoreEntry {
  Element?: string;
  Consts?: string[];
  SkillOrder?: number[];
  Skills?: Record<string, string>;
  ProudMap?: Record<string, number>;
  NameTextMapHash?: number | string;
  SideIconName?: string;
  QualityType?: string;
  WeaponType?: string;
}

export interface EnkaLocalizationStore {
  en?: Record<string, string>;
  pt?: Record<string, string>;
}

export interface EnkaStoreData {
  characters: Record<string, EnkaCharacterStoreEntry>;
  loc: EnkaLocalizationStore;
  loadedAt: number;
}

const CHARACTERS_URL =
  "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/characters.json";
const LOC_URL =
  "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/loc.json";

const STORE_TTL_MS = 24 * 60 * 60 * 1000;

let cachedStore: EnkaStoreData | null = null;

export async function getEnkaStore(): Promise<EnkaStoreData> {
  if (cachedStore && Date.now() - cachedStore.loadedAt < STORE_TTL_MS) {
    return cachedStore;
  }

  const [charsRes, locRes] = await Promise.all([
    fetch(CHARACTERS_URL, {
      next: { revalidate: 86400 },
      headers: { Accept: "application/json" },
    }),
    fetch(LOC_URL, {
      next: { revalidate: 86400 },
      headers: { Accept: "application/json" },
    }),
  ]);

  if (!charsRes.ok || !locRes.ok) {
    if (cachedStore) {
      return cachedStore;
    }
    throw new Error(
      `Falha ao baixar metadados da Enka (characters=${charsRes.status}, loc=${locRes.status}).`
    );
  }

  const [characters, loc] = await Promise.all([
    charsRes.json() as Promise<Record<string, EnkaCharacterStoreEntry>>,
    locRes.json() as Promise<EnkaLocalizationStore>,
  ]);

  cachedStore = {
    characters,
    loc,
    loadedAt: Date.now(),
  };

  return cachedStore;
}
