import "server-only";

import genshindb from "genshin-db";
import { normalizeLookupText, toGoodKey } from "@/lib/shared/good-key";
import {
  getArtifactCatalogEntry,
  getCatalogIndex,
  getCharacterCatalogEntry,
  getMaterialCatalogEntry,
  getWeaponCatalogEntry,
} from "./genshin-catalog";

export interface NameResolutionResult {
  resolved: boolean;
  goodKey: string | null;
  namePt: string | null;
  nameEn: string | null;
  iconUrl: string | null;
  warnings: string[];
}

const TRAVELER_ALIAS_MAP: Record<string, string> = {
  "viajante anemo": "TravelerAnemo",
  "traveler anemo": "TravelerAnemo",
  "viajante geo": "TravelerGeo",
  "traveler geo": "TravelerGeo",
  "viajante electro": "TravelerElectro",
  "traveler electro": "TravelerElectro",
  "viajante dendro": "TravelerDendro",
  "traveler dendro": "TravelerDendro",
  "viajante hydro": "TravelerHydro",
  "traveler hydro": "TravelerHydro",
  "viajante pyro": "TravelerPyro",
  "traveler pyro": "TravelerPyro",
  "viajante cryo": "TravelerCryo",
  "traveler cryo": "TravelerCryo",
};

const CHARACTER_ALIAS_MAP: Record<string, string> = {
  andarilho: "Wanderer",
  wanderer: "Wanderer",
  scaramouche: "Wanderer",
  kunikuzushi: "Wanderer",
  "shogun raiden": "RaidenShogun",
  "raiden shogun": "RaidenShogun",
  raiden: "RaidenShogun",
  hutao: "HuTao",
  "hu tao": "HuTao",
  tartaglia: "Tartaglia",
  childe: "Tartaglia",
  aether: "Aether",
  lumine: "Lumine",
};

function similarityScore(aRaw: string, bRaw: string): number {
  const a = normalizeLookupText(aRaw);
  const b = normalizeLookupText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);

  for (let i = 1; i <= m; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = temp;
    }
  }

  const distance = dp[n] ?? Math.max(m, n);
  return 1 - distance / Math.max(m, n);
}

export function resolveCharacterName(rawName: string): NameResolutionResult {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return {
      resolved: false,
      goodKey: null,
      namePt: null,
      nameEn: null,
      iconUrl: null,
      warnings: ["Nome do personagem vazio."],
    };
  }

  const norm = normalizeLookupText(trimmed);

  // Caso especial 1: Viajante / Traveler com elemento explicito
  const travelerExact = TRAVELER_ALIAS_MAP[norm];
  if (travelerExact) {
    const entry = getCharacterCatalogEntry(travelerExact);
    return {
      resolved: Boolean(entry),
      goodKey: entry?.goodKey ?? travelerExact,
      namePt: entry?.namePt ?? travelerExact,
      nameEn: entry?.nameEn ?? travelerExact,
      iconUrl: entry?.iconUrl ?? null,
      warnings: [],
    };
  }

  // Caso especial 2: Viajante generico sem elemento (nome costumizado ou "Viajante")
  if (norm === "viajante" || norm === "traveler") {
    const entry = getCharacterCatalogEntry("TravelerAnemo");
    return {
      resolved: true,
      goodKey: "TravelerAnemo",
      namePt: entry?.namePt ?? "Viajante (Anemo)",
      nameEn: entry?.nameEn ?? "Traveler (Anemo)",
      iconUrl: entry?.iconUrl ?? null,
      warnings: [
        'Personagem renomeável "Viajante" detectado sem elemento explícito. Confirme o elemento correto (Anemo/Geo/Electro/Dendro/Hydro/Pyro) antes de salvar.',
      ],
    };
  }

  // Caso especial 3: Andarilho e apelidos comuns
  const charAlias = CHARACTER_ALIAS_MAP[norm];
  if (charAlias) {
    const entry = getCharacterCatalogEntry(charAlias);
    if (entry) {
      return {
        resolved: true,
        goodKey: entry.goodKey,
        namePt: entry.namePt,
        nameEn: entry.nameEn,
        iconUrl: entry.iconUrl,
        warnings:
          charAlias === "Wanderer"
            ? [
                "Andarilho (Wanderer) pode ter nome personalizado no jogo. Confirme se o personagem identificado é o Andarilho.",
              ]
            : [],
      };
    }
  }

  const idx = getCatalogIndex();

  // Match direto por chave GOOD ou nome exato PT-BR/EN
  const asGoodKey = toGoodKey(trimmed);
  const byKey = idx.characters.get(asGoodKey);
  if (byKey) {
    return {
      resolved: true,
      goodKey: byKey.goodKey,
      namePt: byKey.namePt,
      nameEn: byKey.nameEn,
      iconUrl: byKey.iconUrl,
      warnings: [],
    };
  }

  for (const c of idx.characters.values()) {
    if (
      normalizeLookupText(c.namePt) === norm ||
      normalizeLookupText(c.nameEn) === norm
    ) {
      return {
        resolved: true,
        goodKey: c.goodKey,
        namePt: c.namePt,
        nameEn: c.nameEn,
        iconUrl: c.iconUrl,
        warnings: [],
      };
    }
  }

  // Busca controlada no genshin-db PT-BR + EN com limiar de similaridade
  const candidate = genshindb.characters(trimmed, {
    queryLanguages: [genshindb.Language.Portuguese, genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  });
  if (candidate) {
    const candidateGoodKey = toGoodKey(candidate.name);
    const entry = idx.characters.get(candidateGoodKey);
    const bestSim = Math.max(
      similarityScore(trimmed, candidate.name),
      entry ? similarityScore(trimmed, entry.namePt) : 0
    );
    if (entry && bestSim >= 0.72) {
      const warnings =
        bestSim < 0.92
          ? [
              `Nome "${trimmed}" aproximado para "${entry.namePt}" (${entry.goodKey}). Confira na revisão.`,
            ]
          : [];
      return {
        resolved: true,
        goodKey: entry.goodKey,
        namePt: entry.namePt,
        nameEn: entry.nameEn,
        iconUrl: entry.iconUrl,
        warnings,
      };
    }
  }

  return {
    resolved: false,
    goodKey: null,
    namePt: null,
    nameEn: null,
    iconUrl: null,
    warnings: [
      `Personagem "${trimmed}" não encontrado no catálogo oficial. Se for um nome personalizado do Viajante ou Andarilho, selecione manualmente abaixo.`,
    ],
  };
}

export function resolveWeaponName(rawName: string): NameResolutionResult {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return {
      resolved: false,
      goodKey: null,
      namePt: null,
      nameEn: null,
      iconUrl: null,
      warnings: ["Nome da arma vazio."],
    };
  }

  const idx = getCatalogIndex();
  const norm = normalizeLookupText(trimmed);
  const asGoodKey = toGoodKey(trimmed);

  const byKey = idx.weapons.get(asGoodKey);
  if (byKey) {
    return {
      resolved: true,
      goodKey: byKey.goodKey,
      namePt: byKey.namePt,
      nameEn: byKey.nameEn,
      iconUrl: byKey.iconUrl,
      warnings: [],
    };
  }

  for (const w of idx.weapons.values()) {
    if (
      normalizeLookupText(w.namePt) === norm ||
      normalizeLookupText(w.nameEn) === norm
    ) {
      return {
        resolved: true,
        goodKey: w.goodKey,
        namePt: w.namePt,
        nameEn: w.nameEn,
        iconUrl: w.iconUrl,
        warnings: [],
      };
    }
  }

  const candidate = genshindb.weapons(trimmed, {
    queryLanguages: [genshindb.Language.Portuguese, genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  });

  if (candidate) {
    const candidateGoodKey = toGoodKey(candidate.name);
    const entry = getWeaponCatalogEntry(candidateGoodKey);
    const bestSim = Math.max(
      similarityScore(trimmed, candidate.name),
      entry ? similarityScore(trimmed, entry.namePt) : 0
    );
    if (entry && bestSim >= 0.72) {
      return {
        resolved: true,
        goodKey: entry.goodKey,
        namePt: entry.namePt,
        nameEn: entry.nameEn,
        iconUrl: entry.iconUrl,
        warnings:
          bestSim < 0.92
            ? [
                `Arma "${trimmed}" aproximada para "${entry.namePt}" (${entry.goodKey}). Confira na revisão.`,
              ]
            : [],
      };
    }
  }

  return {
    resolved: false,
    goodKey: null,
    namePt: null,
    nameEn: null,
    iconUrl: null,
    warnings: [
      `Arma "${trimmed}" não encontrada no catálogo oficial. Selecione a arma manualmente.`,
    ],
  };
}

export function resolveArtifactSetName(rawSetName: string): NameResolutionResult {
  const trimmed = rawSetName.trim();
  if (!trimmed) {
    return {
      resolved: false,
      goodKey: null,
      namePt: null,
      nameEn: null,
      iconUrl: null,
      warnings: ["Nome do conjunto de artefatos vazio."],
    };
  }

  const idx = getCatalogIndex();
  const norm = normalizeLookupText(trimmed);
  const asGoodKey = toGoodKey(trimmed);

  const byKey = idx.artifacts.get(asGoodKey);
  if (byKey) {
    return {
      resolved: true,
      goodKey: byKey.goodKey,
      namePt: byKey.namePt,
      nameEn: byKey.nameEn,
      iconUrl: byKey.iconUrl,
      warnings: [],
    };
  }

  for (const a of idx.artifacts.values()) {
    if (
      normalizeLookupText(a.namePt) === norm ||
      normalizeLookupText(a.nameEn) === norm
    ) {
      return {
        resolved: true,
        goodKey: a.goodKey,
        namePt: a.namePt,
        nameEn: a.nameEn,
        iconUrl: a.iconUrl,
        warnings: [],
      };
    }
  }

  const candidate = genshindb.artifacts(trimmed, {
    queryLanguages: [genshindb.Language.Portuguese, genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  });

  if (candidate) {
    const candidateGoodKey = toGoodKey(candidate.name);
    const entry = getArtifactCatalogEntry(candidateGoodKey);
    const bestSim = Math.max(
      similarityScore(trimmed, candidate.name),
      entry ? similarityScore(trimmed, entry.namePt) : 0
    );
    if (entry && bestSim >= 0.72) {
      return {
        resolved: true,
        goodKey: entry.goodKey,
        namePt: entry.namePt,
        nameEn: entry.nameEn,
        iconUrl: entry.iconUrl,
        warnings:
          bestSim < 0.92
            ? [
                `Conjunto "${trimmed}" aproximado para "${entry.namePt}" (${entry.goodKey}). Confira na revisão.`,
              ]
            : [],
      };
    }
  }

  return {
    resolved: false,
    goodKey: null,
    namePt: null,
    nameEn: null,
    iconUrl: null,
    warnings: [
      `Conjunto "${trimmed}" não encontrado no catálogo oficial. Selecione o conjunto manualmente.`,
    ],
  };
}

export function resolveMaterialName(rawName: string): NameResolutionResult {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return {
      resolved: false,
      goodKey: null,
      namePt: null,
      nameEn: null,
      iconUrl: null,
      warnings: ["Nome do material vazio."],
    };
  }

  const idx = getCatalogIndex();
  const norm = normalizeLookupText(trimmed);
  const asGoodKey = toGoodKey(trimmed);

  const byKey = idx.materials.get(asGoodKey);
  if (byKey) {
    return {
      resolved: true,
      goodKey: byKey.goodKey,
      namePt: byKey.namePt,
      nameEn: byKey.nameEn,
      iconUrl: byKey.iconUrl,
      warnings: [],
    };
  }

  for (const m of idx.materials.values()) {
    if (
      normalizeLookupText(m.namePt) === norm ||
      normalizeLookupText(m.nameEn) === norm
    ) {
      return {
        resolved: true,
        goodKey: m.goodKey,
        namePt: m.namePt,
        nameEn: m.nameEn,
        iconUrl: m.iconUrl,
        warnings: [],
      };
    }
  }

  const candidate = genshindb.materials(trimmed, {
    queryLanguages: [genshindb.Language.Portuguese, genshindb.Language.English],
    resultLanguage: genshindb.Language.English,
  });

  if (candidate) {
    const candidateGoodKey = toGoodKey(candidate.name);
    const entry = getMaterialCatalogEntry(candidateGoodKey);
    const bestSim = Math.max(
      similarityScore(trimmed, candidate.name),
      entry ? similarityScore(trimmed, entry.namePt) : 0
    );
    if (entry && bestSim >= 0.72) {
      return {
        resolved: true,
        goodKey: entry.goodKey,
        namePt: entry.namePt,
        nameEn: entry.nameEn,
        iconUrl: entry.iconUrl,
        warnings:
          bestSim < 0.92
            ? [
                `Material "${trimmed}" aproximado para "${entry.namePt}" (${entry.goodKey}). Confira na revisão.`,
              ]
            : [],
      };
    }
  }

  return {
    resolved: false,
    goodKey: null,
    namePt: null,
    nameEn: null,
    iconUrl: null,
    warnings: [
      `Material "${trimmed}" não encontrado no catálogo oficial. Selecione manualmente.`,
    ],
  };
}
