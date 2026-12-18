import "server-only";

import type { Items } from "genshin-db";
import type { GoalItem, GoodMaterialsMap } from "@/lib/schemas/good-firestore";
import { WEEKDAY_LABELS_PT, toGoodKey } from "@/lib/shared/good-key";
import {
  getCharacterAscensionCosts,
  getCharacterCatalogEntry,
  getCharacterTalentCosts,
  getMaterialByNumericId,
  getMaterialCatalogEntry,
  getWeaponAscensionCosts,
  getWeaponCatalogEntry,
} from "./genshin-catalog";

export interface PlannedMaterialItem {
  goodKey: string;
  namePt: string;
  nameEn: string;
  category: string;
  typeTextPt: string;
  rarity: number;
  iconUrl: string | null;
  dropDomainNamePt: string | null;
  daysOfWeekIndices: number[];
  daysOfWeekPt: string[];
  required: number;
  owned: number;
  missing: number;
  neededBy: Array<{
    goalId: string;
    targetKey: string;
    targetNamePt: string;
    amount: number;
  }>;
}

export interface TodayDomainGroup {
  domainNamePt: string;
  items: PlannedMaterialItem[];
}

export interface FarmPlanSummary {
  dayOfWeek: number;
  dayLabelPt: string;
  activeGoalsCount: number;
  materials: PlannedMaterialItem[];
  todayDomains: TodayDomainGroup[];
  alwaysAvailableMissing: PlannedMaterialItem[];
  warnings: string[];
}

interface MaterialAccumulator {
  goodKey: string;
  numericId?: number;
  fallbackName: string;
  required: number;
  byGoal: Map<
    string,
    { goalId: string; targetKey: string; targetNamePt: string; amount: number }
  >;
}

function addCostList(
  map: Map<string, MaterialAccumulator>,
  items: Items[] | undefined,
  goal: GoalItem,
  targetNamePt: string
) {
  if (!items) return;
  for (const item of items) {
    const numId = Number(item.id);
    const catalogMat = Number.isFinite(numId)
      ? getMaterialByNumericId(numId)
      : undefined;
    const goodKey = catalogMat?.goodKey ?? toGoodKey(item.name);
    if (!goodKey) continue;

    let acc = map.get(goodKey);
    if (!acc) {
      acc = {
        goodKey,
        numericId: Number.isFinite(numId) ? numId : undefined,
        fallbackName: item.name,
        required: 0,
        byGoal: new Map(),
      };
      map.set(goodKey, acc);
    }

    acc.required += item.count;
    const existingGoalEntry = acc.byGoal.get(goal.id);
    if (existingGoalEntry) {
      existingGoalEntry.amount += item.count;
    } else {
      acc.byGoal.set(goal.id, {
        goalId: goal.id,
        targetKey: goal.key,
        targetNamePt,
        amount: item.count,
      });
    }
  }
}

export function getSaoPauloWeekday(date = new Date()): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
  });
  const shortDay = formatter.format(date).toLowerCase();
  const map: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };
  return map[shortDay] ?? date.getDay();
}

/**
 * Calcula de forma 100% determinística os custos exatos de ascensão e talentos
 * de todas as metas ativas via `genshin-db`, subtraindo `state/materials`.
 */
export function calculateFarmPlan(
  goals: GoalItem[],
  ownedMaterials: GoodMaterialsMap,
  dayOfWeek = getSaoPauloWeekday()
): FarmPlanSummary {
  const safeDay = dayOfWeek >= 0 && dayOfWeek <= 6 ? dayOfWeek : 0;
  const activeGoals = goals
    .filter((g) => g.active)
    .sort((a, b) => a.priority - b.priority);

  const accMap = new Map<string, MaterialAccumulator>();
  const warnings: string[] = [];

  for (const goal of activeGoals) {
    if (goal.type === "character") {
      const charEntry = getCharacterCatalogEntry(goal.key);
      const targetNamePt = charEntry?.namePt ?? goal.key;

      const ascCosts = getCharacterAscensionCosts(goal.key);
      if (!ascCosts) {
        warnings.push(
          `Custos de ascensão não encontrados no catálogo para o personagem "${goal.key}".`
        );
      } else {
        const startAsc = Math.max(0, Math.min(6, goal.currentAscension));
        const endAsc = Math.max(startAsc, Math.min(6, goal.targetAscension));
        for (let a = startAsc + 1; a <= endAsc; a++) {
          addCostList(accMap, ascCosts[`ascend${a}`], goal, targetNamePt);
        }
      }

      if (goal.currentTalents && goal.targetTalents) {
        const talentCosts = getCharacterTalentCosts(goal.key);
        if (!talentCosts) {
          warnings.push(
            `Custos de talentos não encontrados para "${targetNamePt}".`
          );
        } else {
          const pairs: Array<[number, number]> = [
            [goal.currentTalents.auto, goal.targetTalents.auto],
            [goal.currentTalents.skill, goal.targetTalents.skill],
            [goal.currentTalents.burst, goal.targetTalents.burst],
          ];
          for (const [curLvl, tgtLvl] of pairs) {
            const start = Math.max(1, Math.min(10, curLvl));
            const end = Math.max(start, Math.min(10, tgtLvl));
            for (let lvl = start + 1; lvl <= end; lvl++) {
              addCostList(accMap, talentCosts[`lvl${lvl}`], goal, targetNamePt);
            }
          }
        }
      }
    } else {
      const weaponEntry = getWeaponCatalogEntry(goal.key);
      const targetNamePt = weaponEntry?.namePt ?? goal.key;
      const ascCosts = getWeaponAscensionCosts(goal.key);
      if (!ascCosts) {
        warnings.push(
          `Custos de ascensão não encontrados no catálogo para a arma "${goal.key}".`
        );
      } else {
        const startAsc = Math.max(0, Math.min(6, goal.currentAscension));
        const endAsc = Math.max(startAsc, Math.min(6, goal.targetAscension));
        for (let a = startAsc + 1; a <= endAsc; a++) {
          addCostList(accMap, ascCosts[`ascend${a}`], goal, targetNamePt);
        }
      }
    }
  }

  const materials: PlannedMaterialItem[] = [];
  for (const acc of accMap.values()) {
    const meta =
      (acc.numericId !== undefined
        ? getMaterialByNumericId(acc.numericId)
        : undefined) ?? getMaterialCatalogEntry(acc.goodKey);

    const owned = ownedMaterials[acc.goodKey] ?? 0;
    const missing = Math.max(0, acc.required - owned);

    materials.push({
      goodKey: acc.goodKey,
      namePt: meta?.namePt ?? acc.fallbackName,
      nameEn: meta?.nameEn ?? acc.fallbackName,
      category: meta?.category ?? "AVATAR_MATERIAL",
      typeTextPt: meta?.typeTextPt ?? "Material",
      rarity: meta?.rarity ?? 1,
      iconUrl: meta?.iconUrl ?? null,
      dropDomainNamePt: meta?.dropDomainNamePt ?? null,
      daysOfWeekIndices: meta?.daysOfWeekIndices ?? [],
      daysOfWeekPt: meta?.daysOfWeekPt ?? [],
      required: acc.required,
      owned,
      missing,
      neededBy: Array.from(acc.byGoal.values()),
    });
  }

  materials.sort(
    (a, b) =>
      b.missing - a.missing ||
      b.rarity - a.rarity ||
      a.namePt.localeCompare(b.namePt)
  );

  // Agrupamento "O que farmar hoje"
  const domainMap = new Map<string, PlannedMaterialItem[]>();
  const alwaysAvailableMissing: PlannedMaterialItem[] = [];

  for (const item of materials) {
    if (item.missing <= 0) continue;
    if (item.daysOfWeekIndices.length > 0) {
      if (item.daysOfWeekIndices.includes(safeDay)) {
        const domainName =
          item.dropDomainNamePt || "Domínio de Talentos / Armas";
        const list = domainMap.get(domainName) ?? [];
        list.push(item);
        domainMap.set(domainName, list);
      }
    } else if (item.goodKey !== "Mora") {
      alwaysAvailableMissing.push(item);
    }
  }

  const todayDomains: TodayDomainGroup[] = Array.from(domainMap.entries())
    .map(([domainNamePt, items]) => ({ domainNamePt, items }))
    .sort((a, b) => a.domainNamePt.localeCompare(b.domainNamePt));

  return {
    dayOfWeek: safeDay,
    dayLabelPt: WEEKDAY_LABELS_PT[safeDay] ?? "Hoje",
    activeGoalsCount: activeGoals.length,
    materials,
    todayDomains,
    alwaysAvailableMissing,
    warnings,
  };
}
