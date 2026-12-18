"use client";

import { useEffect, useState } from "react";
import { Calendar, Plus, Trash2, CheckSquare, Square } from "lucide-react";
import { WEEKDAY_LABELS_PT, minAscensionForLevel } from "@/lib/shared/good-key";
import { apiFetch } from "@/lib/client/api-client";
import type {
  CatalogItemOption,
  ClientAccountPayload,
  ClientFarmPlan,
} from "@/lib/client/types";
import { CatalogPicker } from "./CatalogPicker";
import { GameIcon } from "./GameIcon";

interface FarmPlannerPanelProps {
  account: ClientAccountPayload;
  onAccountUpdated: (next: ClientAccountPayload) => void;
  canAccessAccount: boolean;
  authMode: "single-user" | "google";
  firebaseReady: boolean;
  onSignIn: () => void;
}

export function FarmPlannerPanel({
  account,
  onAccountUpdated,
  canAccessAccount,
  authMode,
  firebaseReady,
  onSignIn,
}: FarmPlannerPanelProps) {
  const [dayOfWeek, setDayOfWeek] = useState<number>(() => new Date().getDay());
  const [plan, setPlan] = useState<ClientFarmPlan | null>(null);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Formulario nova meta
  const [goalType, setGoalType] = useState<"character" | "weapon">("character");
  const [selectedTarget, setSelectedTarget] =
    useState<CatalogItemOption | null>(null);
  const [curLvl, setCurLvl] = useState(1);
  const [tgtLvl, setTgtLvl] = useState(90);
  const [curAsc, setCurAsc] = useState(0);
  const [tgtAsc, setTgtAsc] = useState(6);
  const [curAuto, setCurAuto] = useState(1);
  const [curSkill, setCurSkill] = useState(1);
  const [curBurst, setCurBurst] = useState(1);
  const [tgtAuto, setTgtAuto] = useState(8);
  const [tgtSkill, setTgtSkill] = useState(9);
  const [tgtBurst, setTgtBurst] = useState(9);
  const [priority, setPriority] = useState(1);

  useEffect(() => {
    if (!canAccessAccount) {
      return;
    }

    let cancelled = false;
    apiFetch<{ plan: ClientFarmPlan }>(
      `/api/planner/calculate?dayOfWeek=${dayOfWeek}`
    )
      .then((res) => {
        if (cancelled) return;
        setPlan(res.plan);
        setErrorMsg(null);
        setLoadingPlan(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Erro ao calcular plano de farm."
        );
        setLoadingPlan(false);
      });

    return () => {
      cancelled = true;
    };
  }, [canAccessAccount, dayOfWeek, account.goals, account.materials]);

  function handleSelectTarget(item: CatalogItemOption) {
    setSelectedTarget(item);
    if (goalType === "character") {
      const owned = account.characters.find((c) => c.key === item.goodKey);
      if (owned) {
        setCurLvl(owned.level);
        setCurAsc(owned.ascension);
        setCurAuto(Math.min(10, owned.talent.auto));
        setCurSkill(Math.min(10, owned.talent.skill));
        setCurBurst(Math.min(10, owned.talent.burst));
      } else {
        setCurLvl(1);
        setCurAsc(0);
        setCurAuto(1);
        setCurSkill(1);
        setCurBurst(1);
      }
    } else {
      const owned = account.weapons.find((w) => w.key === item.goodKey);
      if (owned) {
        setCurLvl(owned.level);
        setCurAsc(owned.ascension);
      } else {
        setCurLvl(1);
        setCurAsc(0);
      }
    }
  }

  async function handleAddGoal() {
    if (!selectedTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const goalPayload = {
        id: `goal_${goalType}_${selectedTarget.goodKey}_${Date.now()}`,
        type: goalType,
        key: selectedTarget.goodKey,
        currentLevel: curLvl,
        targetLevel: Math.max(curLvl, tgtLvl),
        currentAscension: Math.max(minAscensionForLevel(curLvl, goalType === "weapon"), curAsc),
        targetAscension: Math.max(curAsc, tgtAsc),
        ...(goalType === "character"
          ? {
              currentTalents: {
                auto: curAuto,
                skill: curSkill,
                burst: curBurst,
              },
              targetTalents: {
                auto: Math.max(curAuto, tgtAuto),
                skill: Math.max(curSkill, tgtSkill),
                burst: Math.max(curBurst, tgtBurst),
              },
            }
          : {}),
        priority,
        active: true,
      };

      const res = await apiFetch<{ account: ClientAccountPayload }>(
        "/api/account",
        {
          method: "PATCH",
          body: JSON.stringify({
            action: "upsert_goal",
            goal: goalPayload,
          }),
        }
      );
      onAccountUpdated(res.account);
      setSelectedTarget(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao salvar meta."
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggleGoalActive(goalId: string) {
    const target = account.goals.find((g) => g.id === goalId);
    if (!target) return;
    setBusy(true);
    try {
      const { namePt, iconUrl, ...rawGoal } = target;
      void namePt;
      void iconUrl;
      const res = await apiFetch<{ account: ClientAccountPayload }>(
        "/api/account",
        {
          method: "PATCH",
          body: JSON.stringify({
            action: "upsert_goal",
            goal: { ...rawGoal, active: !rawGoal.active },
          }),
        }
      );
      onAccountUpdated(res.account);
    } finally {
      setBusy(false);
    }
  }

  async function deleteGoal(goalId: string) {
    setBusy(true);
    try {
      const res = await apiFetch<{ account: ClientAccountPayload }>(
        "/api/account",
        {
          method: "PATCH",
          body: JSON.stringify({
            action: "delete_goal",
            id: goalId,
          }),
        }
      );
      onAccountUpdated(res.account);
    } finally {
      setBusy(false);
    }
  }

  async function updateMaterialStock(goodKey: string, count: number) {
    setBusy(true);
    try {
      const res = await apiFetch<{ account: ClientAccountPayload }>(
        "/api/account",
        {
          method: "PATCH",
          body: JSON.stringify({
            action: "set_material",
            key: goodKey,
            count: Math.max(0, count),
          }),
        }
      );
      onAccountUpdated(res.account);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* WIDGET O QUE FARMAR HOJE */}
      <section className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Calendar className="h-4 w-4 text-amber-400" />
              O que farmar hoje (Cálculo Determinístico)
            </h2>
            <p className="text-xs text-slate-400">
              Cruza suas metas ativas com os custos oficiais do{" "}
              <code>genshin-db</code> e desconta seu estoque atual em{" "}
              <code>state/materials</code>.
            </p>
          </div>

          <select
            value={dayOfWeek}
            onChange={(e) => setDayOfWeek(Number(e.target.value))}
            className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-100"
          >
            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
              <option key={d} value={d}>
                {WEEKDAY_LABELS_PT[d]}
              </option>
            ))}
          </select>
        </div>

        {errorMsg && (
          <div className="mt-3 rounded border border-rose-800 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {!canAccessAccount ? (
          <div className="mt-4 rounded-md border border-slate-800 bg-slate-950 p-4 text-center text-xs text-slate-300">
            <p>
              {authMode === "google"
                ? "Entre com sua conta Google para carregar suas metas e calcular os materiais faltantes e domínios abertos de hoje."
                : "Configure o Firestore para carregar suas metas e calcular os materiais faltantes."}
            </p>
            {authMode === "google" && (
              <button
                type="button"
                disabled={!firebaseReady}
                onClick={onSignIn}
                className="mt-3 rounded-md bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                {firebaseReady
                  ? "Entrar com Google"
                  : "Aguardando firebase-applet-config.json"}
              </button>
            )}
          </div>
        ) : loadingPlan && !plan ? (
          <p className="mt-4 text-xs text-slate-400">Calculando custos...</p>
        ) : plan ? (
          <div className="mt-4 space-y-4">
            {plan.activeGoalsCount === 0 ? (
              <p className="rounded border border-slate-800 bg-slate-950 p-4 text-center text-xs text-slate-400">
                Cadastre ao menos uma meta ativa abaixo para ver os domínios de
                hoje e os materiais faltantes.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-md border border-emerald-800/60 bg-emerald-950/20 p-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                      Domínios Abertos ({plan.dayLabelPt})
                    </h3>
                    {plan.todayDomains.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-400">
                        Nenhum livro de talento ou material de arma pendente
                        para este dia da semana.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-3">
                        {plan.todayDomains.map((dom) => (
                          <div
                            key={dom.domainNamePt}
                            className="rounded border border-slate-800 bg-slate-950 p-2.5 text-xs"
                          >
                            <div className="font-semibold text-slate-100">
                              {dom.domainNamePt}
                            </div>
                            <div className="mt-1.5 space-y-1.5">
                              {dom.items.map((item) => (
                                <div
                                  key={item.goodKey}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <GameIcon
                                      src={item.iconUrl}
                                      alt={item.namePt}
                                      size={24}
                                    />
                                    <span className="truncate text-slate-200">
                                      {item.namePt}
                                    </span>
                                  </div>
                                  <span className="shrink-0 font-mono text-amber-300">
                                    falta {item.missing}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-sky-300">
                      Sempre Disponíveis (Chefes / Semanais / Mundo)
                    </h3>
                    {plan.alwaysAvailableMissing.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-400">
                        Nenhum drop de chefe ou especialidade pendente.
                      </p>
                    ) : (
                      <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1 text-xs">
                        {plan.alwaysAvailableMissing.map((item) => (
                          <div
                            key={item.goodKey}
                            className="flex items-center justify-between gap-2 border-b border-slate-900 pb-1"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <GameIcon
                                src={item.iconUrl}
                                alt={item.namePt}
                                size={22}
                              />
                              <span className="truncate text-slate-200">
                                {item.namePt}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-amber-300">
                              falta {item.missing}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {plan.warnings.length > 0 && (
                  <div className="rounded border border-amber-800 bg-amber-950/30 p-2.5 text-xs text-amber-200">
                    {plan.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </section>

      {/* METAS DE ASCENSAO */}
      <section className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
        <h3 className="text-sm font-semibold text-slate-100">
          Metas de Ascensão & Talentos
        </h3>

        <div className="mt-3 space-y-3 rounded-md border border-slate-800 bg-slate-950 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={goalType}
              onChange={(e) => {
                setGoalType(e.target.value as "character" | "weapon");
                setSelectedTarget(null);
              }}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
            >
              <option value="character">Personagem</option>
              <option value="weapon">Arma</option>
            </select>
            <div className="min-w-60 flex-1">
              <CatalogPicker
                type={goalType === "character" ? "characters" : "weapons"}
                value={selectedTarget?.namePt ?? null}
                placeholder={`Escolher ${goalType === "character" ? "personagem" : "arma"} para meta...`}
                onSelect={handleSelectTarget}
              />
            </div>
          </div>

          {selectedTarget && (
            <div className="space-y-2 border-t border-slate-800 pt-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">Nível Atual</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={curLvl}
                    onChange={(e) => setCurLvl(Number(e.target.value))}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">Nível Alvo</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={tgtLvl}
                    onChange={(e) => setTgtLvl(Number(e.target.value))}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">
                    Ascensão Atual
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={6}
                    value={curAsc}
                    onChange={(e) => setCurAsc(Number(e.target.value))}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">
                    Ascensão Alvo
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={6}
                    value={tgtAsc}
                    onChange={(e) => setTgtAsc(Number(e.target.value))}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-slate-400">Prioridade</span>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                  >
                    <option value={1}>P1 (Alta)</option>
                    <option value={2}>P2 (Média)</option>
                    <option value={3}>P3 (Baixa)</option>
                  </select>
                </label>
              </div>

              {goalType === "character" && (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-400">Auto Atual</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={curAuto}
                      onChange={(e) => setCurAuto(Number(e.target.value))}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-400">Auto Alvo</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={tgtAuto}
                      onChange={(e) => setTgtAuto(Number(e.target.value))}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-400">
                      Skill Atual
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={curSkill}
                      onChange={(e) => setCurSkill(Number(e.target.value))}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-400">Skill Alvo</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={tgtSkill}
                      onChange={(e) => setTgtSkill(Number(e.target.value))}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-400">
                      Burst Atual
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={curBurst}
                      onChange={(e) => setCurBurst(Number(e.target.value))}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-400">Burst Alvo</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={tgtBurst}
                      onChange={(e) => setTgtBurst(Number(e.target.value))}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1"
                    />
                  </label>
                </div>
              )}

              <button
                type="button"
                disabled={busy || !canAccessAccount}
                onClick={handleAddGoal}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Cadastrar Meta
              </button>
            </div>
          )}
        </div>

        {/* LISTA DE METAS */}
        <div className="mt-3 space-y-2">
          {account.goals.map((g) => (
            <div
              key={g.id}
              className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950 p-2.5 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={busy || !canAccessAccount}
                  onClick={() => toggleGoalActive(g.id)}
                  className="text-slate-300 hover:text-amber-400 disabled:opacity-50"
                  title={g.active ? "Desativar meta" : "Ativar meta"}
                >
                  {g.active ? (
                    <CheckSquare className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-500" />
                  )}
                </button>
                <GameIcon src={g.iconUrl} alt={g.namePt} size={32} />
                <div>
                  <div className="font-semibold text-slate-100">
                    [P{g.priority}] {g.namePt}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Nv.{g.currentLevel}→{g.targetLevel} · A{g.currentAscension}→A
                    {g.targetAscension}
                    {g.currentTalents && g.targetTalents
                      ? ` · Tal (${g.currentTalents.auto}/${g.currentTalents.skill}/${g.currentTalents.burst}) → (${g.targetTalents.auto}/${g.targetTalents.skill}/${g.targetTalents.burst})`
                      : ""}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={busy || !canAccessAccount}
                onClick={() => deleteGoal(g.id)}
                className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* TABELA COMPLETA DE DEFICIT */}
        {plan && plan.materials.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <h4 className="mb-2 text-xs font-semibold text-slate-300">
              Resumo Completo de Materiais Necessários
            </h4>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-2 pr-3">Material</th>
                  <th className="py-2 pr-3">Origem / Dias</th>
                  <th className="py-2 pr-3 text-right">Necessário</th>
                  <th className="py-2 pr-3 text-right">Estoque</th>
                  <th className="py-2 text-right">Faltam</th>
                </tr>
              </thead>
              <tbody>
                {plan.materials.map((m) => (
                  <tr
                    key={m.goodKey}
                    className="border-b border-slate-900 text-slate-200"
                  >
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <GameIcon
                          src={m.iconUrl}
                          alt={m.namePt}
                          size={24}
                        />
                        <span>{m.namePt}</span>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-[11px] text-slate-400">
                      {m.dropDomainNamePt
                        ? `${m.dropDomainNamePt} (${m.daysOfWeekPt.join(", ")})`
                        : m.typeTextPt}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {m.required.toLocaleString("pt-BR")}
                    </td>
                    <td className="py-2 pr-3 text-right">
                      <input
                        type="number"
                        min={0}
                        defaultValue={m.owned}
                        key={`${m.goodKey}-${m.owned}`}
                        onBlur={(e) => {
                          const val = Math.max(
                            0,
                            Math.floor(Number(e.target.value) || 0)
                          );
                          if (val !== m.owned) {
                            void updateMaterialStock(m.goodKey, val);
                          }
                        }}
                        className="w-20 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-right font-mono text-slate-100"
                      />
                    </td>
                    <td
                      className={`py-2 text-right font-mono font-semibold ${
                        m.missing > 0 ? "text-amber-300" : "text-emerald-400"
                      }`}
                    >
                      {m.missing === 0
                        ? "OK"
                        : m.missing.toLocaleString("pt-BR")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
