import "server-only";

import type { FullAccountState } from "@/lib/shared/account-state";
import {
  getArtifactCatalogEntry,
  getCharacterCatalogEntry,
  getWeaponCatalogEntry,
} from "./genshin-catalog";

export interface AccountSnapshotStats {
  adventureRank: number;
  worldLevel: number;
  charactersCount: number;
  weaponsCount: number;
  artifactsCount: number;
  activeGoalsCount: number;
}

export function buildCompactAccountSnapshot(state: FullAccountState): {
  promptText: string;
  stats: AccountSnapshotStats;
} {
  const chars = Object.values(state.roster.characters).sort(
    (a, b) => b.level - a.level || b.constellation - a.constellation
  );
  const weapons = Object.values(state.roster.weapons).sort(
    (a, b) => b.level - a.level || b.refinement - a.refinement
  );
  const artifacts = Object.values(state.artifacts);
  const activeGoals = state.goals.items
    .filter((g) => g.active)
    .sort((a, b) => a.priority - b.priority);

  // Resume conjuntos equipados por personagem para manter tokens enxutos
  const equippedSetsByChar = new Map<string, Map<string, number>>();
  for (const art of artifacts) {
    if (!art.location) continue;
    const setMap = equippedSetsByChar.get(art.location) ?? new Map<string, number>();
    setMap.set(art.setKey, (setMap.get(art.setKey) ?? 0) + 1);
    equippedSetsByChar.set(art.location, setMap);
  }

  const equippedWeaponByChar = new Map<string, string>();
  for (const w of weapons) {
    if (!w.location) continue;
    const wMeta = getWeaponCatalogEntry(w.key);
    equippedWeaponByChar.set(
      w.location,
      `${wMeta?.namePt ?? w.key} Nv.${w.level} R${w.refinement}`
    );
  }

  const charLines = chars.slice(0, 60).map((c) => {
    const meta = getCharacterCatalogEntry(c.key);
    const name = meta?.namePt ?? c.key;
    const el = meta?.elementPt ?? "";
    const wLabel = equippedWeaponByChar.get(c.key);
    const sets = equippedSetsByChar.get(c.key);
    const setText = sets
      ? Array.from(sets.entries())
          .filter(([, count]) => count >= 2)
          .map(
            ([setKey, count]) =>
              `${count}p ${getArtifactCatalogEntry(setKey)?.namePt ?? setKey}`
          )
          .join("+")
      : "";

    return `- ${name} (${el}): Nv.${c.level}/A${c.ascension} C${c.constellation} Tal(${c.talent.auto}/${c.talent.skill}/${c.talent.burst})${wLabel ? ` | Arma: ${wLabel}` : ""}${setText ? ` | Sets: ${setText}` : ""}`;
  });

  const bagWeapons = weapons.filter((w) => !w.location).slice(0, 40);
  const weaponLines = bagWeapons.map((w) => {
    const meta = getWeaponCatalogEntry(w.key);
    return `- ${meta?.namePt ?? w.key} (${meta?.rarity ?? "?"}★): Nv.${w.level}/A${w.ascension} R${w.refinement} [Na mochila]`;
  });

  const goalLines = activeGoals.map((g) => {
    const name =
      g.type === "character"
        ? getCharacterCatalogEntry(g.key)?.namePt ?? g.key
        : getWeaponCatalogEntry(g.key)?.namePt ?? g.key;
    const talentPart =
      g.currentTalents && g.targetTalents
        ? ` | Talentos ${g.currentTalents.auto}/${g.currentTalents.skill}/${g.currentTalents.burst} -> ${g.targetTalents.auto}/${g.targetTalents.skill}/${g.targetTalents.burst}`
        : "";
    return `- [P${g.priority}] ${name}: Nv.${g.currentLevel}->${g.targetLevel} (A${g.currentAscension}->A${g.targetAscension})${talentPart}`;
  });

  const lines: string[] = [
    `PERFIL: Nickname="${state.profile.nickname || "Viajante"}" | Servidor=${state.profile.server} | AR=${state.profile.adventureRank} | Nível de Mundo=${state.profile.worldLevel}`,
    state.profile.notes ? `NOTAS DO JOGADOR: ${state.profile.notes}` : "",
    "",
    `PERSONAGENS (${chars.length}):`,
    ...(charLines.length > 0 ? charLines : ["- Nenhum personagem cadastrado ainda."]),
    "",
    `ARMAS DISPONÍVEIS NA MOCHILA (${bagWeapons.length} listadas de ${weapons.filter((w) => !w.location).length}):`,
    ...(weaponLines.length > 0 ? weaponLines : ["- Nenhuma arma solta na mochila."]),
    "",
    `METAS ATIVAS (${activeGoals.length}):`,
    ...(goalLines.length > 0 ? goalLines : ["- Nenhuma meta ativa cadastrada."]),
  ].filter(Boolean);

  return {
    promptText: lines.join("\n"),
    stats: {
      adventureRank: state.profile.adventureRank,
      worldLevel: state.profile.worldLevel,
      charactersCount: chars.length,
      weaponsCount: weapons.length,
      artifactsCount: artifacts.length,
      activeGoalsCount: activeGoals.length,
    },
  };
}
