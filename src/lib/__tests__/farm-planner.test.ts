import { describe, expect, it } from "vitest";
import { calculateFarmPlan } from "@/lib/server/farm-planner";

describe("farm-planner (100% determinístico via genshin-db)", () => {
  it("soma custos de personagem + arma, subtrai estoque e filtra domínios por dia da semana", () => {
    const planMonday = calculateFarmPlan(
      [
        {
          id: "g1",
          type: "character",
          key: "Amber",
          currentLevel: 20,
          targetLevel: 40,
          currentAscension: 0,
          targetAscension: 1,
          currentTalents: { auto: 1, skill: 1, burst: 1 },
          targetTalents: { auto: 1, skill: 2, burst: 1 },
          priority: 1,
          active: true,
        },
        {
          id: "g2",
          type: "weapon",
          key: "TheCatch",
          currentLevel: 20,
          targetLevel: 40,
          currentAscension: 0,
          targetAscension: 1,
          priority: 2,
          active: true,
        },
      ],
      {
        TeachingsofFreedom: 1, // Amber skill 1->2 exige 3 Teachings of Freedom -> faltam 2
        TeachingsOfFreedom: 1, // garante cobertura da chave PascalCase
      },
      1 // Segunda-feira (Freedom abre Segunda/Quinta/Domingo)
    );

    expect(planMonday.activeGoalsCount).toBe(2);
    const freedom = planMonday.materials.find(
      (m) => m.goodKey === "TeachingsOfFreedom"
    );
    expect(freedom).toBeDefined();
    expect(freedom!.required).toBe(3);
    expect(freedom!.owned).toBe(1);
    expect(freedom!.missing).toBe(2);

    // Segunda-feira inclui o domínio de Freedom
    const hasFreedomDomainMonday = planMonday.todayDomains.some((d) =>
      d.items.some((i) => i.goodKey === "TeachingsOfFreedom")
    );
    expect(hasFreedomDomainMonday).toBe(true);

    // Terça-feira NÃO inclui Freedom, e Domingo inclui todos
    const planTuesday = calculateFarmPlan(
      [
        {
          id: "g1",
          type: "character",
          key: "Amber",
          currentLevel: 20,
          targetLevel: 40,
          currentAscension: 0,
          targetAscension: 1,
          currentTalents: { auto: 1, skill: 1, burst: 1 },
          targetTalents: { auto: 1, skill: 2, burst: 1 },
          priority: 1,
          active: true,
        },
      ],
      {},
      2
    );
    expect(
      planTuesday.todayDomains.some((d) =>
        d.items.some((i) => i.goodKey === "TeachingsOfFreedom")
      )
    ).toBe(false);

    const planSunday = calculateFarmPlan(
      [
        {
          id: "g1",
          type: "character",
          key: "Amber",
          currentLevel: 20,
          targetLevel: 40,
          currentAscension: 0,
          targetAscension: 1,
          currentTalents: { auto: 1, skill: 1, burst: 1 },
          targetTalents: { auto: 1, skill: 2, burst: 1 },
          priority: 1,
          active: true,
        },
      ],
      {},
      0
    );
    expect(
      planSunday.todayDomains.some((d) =>
        d.items.some((i) => i.goodKey === "TeachingsOfFreedom")
      )
    ).toBe(true);
  });
});
