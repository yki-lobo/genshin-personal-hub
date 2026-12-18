"use client";

import { useMemo, useState } from "react";
import {
  Lock,
  Unlock,
  Plus,
  Trash2,
  Star,
  Sparkles,
  Search,
} from "lucide-react";
import {
  ArtifactSlotSchema,
  ArtifactStatKeySchema,
  type ArtifactSlot,
  type ArtifactStatKey,
} from "@/lib/schemas/good-firestore";
import {
  ARTIFACT_MAX_LEVEL_BY_RARITY,
  SLOT_LABELS_PT,
  STAT_LABELS_PT,
  formatStatValue,
  minAscensionForLevel,
} from "@/lib/shared/good-key";
import type { AccountMutation } from "@/lib/schemas/api";
import type {
  CatalogItemOption,
  ClientAccountPayload,
  ClientArtifact,
  ClientCharacter,
  ClientWeapon,
} from "@/lib/client/types";
import { GameIcon } from "./GameIcon";
import { CatalogPicker } from "./CatalogPicker";

type SubTab = "characters" | "weapons" | "artifacts" | "materials";

interface AccountTabsProps {
  account: ClientAccountPayload;
  canAccessAccount: boolean;
  onMutateAccount: (mutation: AccountMutation) => Promise<ClientAccountPayload>;
}

export function AccountTabs({
  account,
  canAccessAccount,
  onMutateAccount,
}: AccountTabsProps) {
  const [subTab, setSubTab] = useState<SubTab>("characters");
  const [search, setSearch] = useState("");
  const [slotFilter, setSlotFilter] = useState<ArtifactSlot | "all">("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estado para inclusão manual rápida
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedCatalog, setSelectedCatalog] =
    useState<CatalogItemOption | null>(null);
  const [newLevel, setNewLevel] = useState(90);
  const [newConstellation, setNewConstellation] = useState(0);
  const [newRefinement, setNewRefinement] = useState(1);
  const [newArtSlot, setNewArtSlot] = useState<ArtifactSlot>("flower");
  const [newArtMainStat, setNewArtMainStat] = useState<ArtifactStatKey>("hp");
  const [newArtRarity, setNewArtRarity] = useState(5);
  const [newMaterialCount, setNewMaterialCount] = useState(10);

  async function mutate(mutation: AccountMutation, busyId: string) {
    if (!canAccessAccount) {
      setErrorMsg("Entre com sua conta Google antes de editar itens da conta.");
      return;
    }
    setBusyKey(busyId);
    setErrorMsg(null);
    try {
      await onMutateAccount(mutation);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao atualizar conta."
      );
    } finally {
      setBusyKey(null);
    }
  }

  const normSearch = search.trim().toLowerCase();

  const filteredChars = useMemo(
    () =>
      account.characters.filter(
        (c) =>
          !normSearch ||
          c.namePt.toLowerCase().includes(normSearch) ||
          c.key.toLowerCase().includes(normSearch)
      ),
    [account.characters, normSearch]
  );

  const filteredWeapons = useMemo(
    () =>
      account.weapons.filter(
        (w) =>
          !normSearch ||
          w.namePt.toLowerCase().includes(normSearch) ||
          w.key.toLowerCase().includes(normSearch) ||
          w.location.toLowerCase().includes(normSearch)
      ),
    [account.weapons, normSearch]
  );

  const filteredArtifacts = useMemo(
    () =>
      account.artifacts.filter((a) => {
        if (slotFilter !== "all" && a.slotKey !== slotFilter) return false;
        if (!normSearch) return true;
        return (
          a.setNamePt.toLowerCase().includes(normSearch) ||
          a.setKey.toLowerCase().includes(normSearch) ||
          a.location.toLowerCase().includes(normSearch) ||
          STAT_LABELS_PT[a.mainStatKey].toLowerCase().includes(normSearch)
        );
      }),
    [account.artifacts, slotFilter, normSearch]
  );

  const filteredMaterials = useMemo(
    () =>
      account.materials.filter(
        (m) =>
          !normSearch ||
          m.namePt.toLowerCase().includes(normSearch) ||
          m.key.toLowerCase().includes(normSearch) ||
          m.typeTextPt.toLowerCase().includes(normSearch)
      ),
    [account.materials, normSearch]
  );

  async function handleQuickCharUpdate(
    char: ClientCharacter,
    patch: Partial<ClientCharacter>
  ) {
    const nextLevel = patch.level ?? char.level;
    const nextAsc = Math.max(
      minAscensionForLevel(nextLevel, false),
      patch.ascension ?? char.ascension
    );
    await mutate(
      {
        action: "upsert_character",
        character: {
          key: char.key,
          level: nextLevel,
          ascension: nextAsc,
          constellation: patch.constellation ?? char.constellation,
          talent: patch.talent ?? char.talent,
          ...(char.icon ? { icon: char.icon } : {}),
          source: "manual",
        },
      },
      char.key
    );
  }

  async function handleQuickWeaponUpdate(
    weapon: ClientWeapon,
    patch: Partial<ClientWeapon>
  ) {
    const nextLevel = patch.level ?? weapon.level;
    const nextAsc = Math.max(
      minAscensionForLevel(nextLevel, true),
      patch.ascension ?? weapon.ascension
    );
    await mutate(
      {
        action: "upsert_weapon",
        weapon: {
          id: weapon.id,
          key: weapon.key,
          level: nextLevel,
          ascension: nextAsc,
          refinement: patch.refinement ?? weapon.refinement,
          location: patch.location ?? weapon.location,
          lock: patch.lock ?? weapon.lock,
          ...(weapon.icon ? { icon: weapon.icon } : {}),
          source: "manual",
        },
      },
      weapon.id
    );
  }

  async function handleQuickArtifactUpdate(
    art: ClientArtifact,
    patch: Partial<ClientArtifact>
  ) {
    await mutate(
      {
        action: "upsert_artifact",
        artifact: {
          id: art.id,
          setKey: art.setKey,
          slotKey: art.slotKey,
          level: patch.level ?? art.level,
          rarity: art.rarity,
          mainStatKey: art.mainStatKey,
          location: patch.location ?? art.location,
          lock: patch.lock ?? art.lock,
          substats: art.substats,
          favorite: patch.favorite ?? art.favorite,
          discard: patch.discard ?? art.discard,
          elixirCrafted: patch.elixirCrafted ?? art.elixirCrafted,
          ...(art.icon ? { icon: art.icon } : {}),
          source: "manual",
        },
      },
      art.id
    );
  }

  async function handleAddSubmit() {
    if (!selectedCatalog) return;
    const now = Date.now();
    if (subTab === "characters") {
      const lvl = Math.max(1, Math.min(100, newLevel));
      await mutate(
        {
          action: "upsert_character",
          character: {
            key: selectedCatalog.goodKey,
            level: lvl,
            ascension: minAscensionForLevel(lvl, false),
            constellation: Math.max(0, Math.min(6, newConstellation)),
            talent: { auto: 1, skill: 1, burst: 1 },
            ...(selectedCatalog.iconFilename
              ? { icon: selectedCatalog.iconFilename }
              : {}),
            source: "manual",
          },
        },
        "add"
      );
    } else if (subTab === "weapons") {
      const lvl = Math.max(1, Math.min(90, newLevel));
      await mutate(
        {
          action: "upsert_weapon",
          weapon: {
            id: `manual_w_${selectedCatalog.goodKey}_${now}`,
            key: selectedCatalog.goodKey,
            level: lvl,
            ascension: minAscensionForLevel(lvl, true),
            refinement: Math.max(1, Math.min(5, newRefinement)),
            location: "",
            lock: false,
            ...(selectedCatalog.iconFilename
              ? { icon: selectedCatalog.iconFilename }
              : {}),
            source: "manual",
          },
        },
        "add"
      );
    } else if (subTab === "artifacts") {
      const maxLvl = ARTIFACT_MAX_LEVEL_BY_RARITY[newArtRarity] ?? 20;
      const lvl = Math.max(0, Math.min(maxLvl, newLevel));
      const mainStat: ArtifactStatKey =
        newArtSlot === "flower"
          ? "hp"
          : newArtSlot === "plume"
            ? "atk"
            : newArtMainStat;
      const artIcon =
        selectedCatalog.slotIcons?.[newArtSlot] ??
        selectedCatalog.iconFilename;
      await mutate(
        {
          action: "upsert_artifact",
          artifact: {
            id: `manual_a_${selectedCatalog.goodKey}_${newArtSlot}_${now}`,
            setKey: selectedCatalog.goodKey,
            slotKey: newArtSlot,
            level: lvl,
            rarity: newArtRarity,
            mainStatKey: mainStat,
            location: "",
            lock: false,
            substats: [],
            ...(artIcon ? { icon: artIcon } : {}),
            source: "manual",
          },
        },
        "add"
      );
    } else {
      await mutate(
        {
          action: "set_material",
          key: selectedCatalog.goodKey,
          count: Math.max(0, newMaterialCount),
        },
        "add"
      );
    }
    setShowAddForm(false);
    setSelectedCatalog(null);
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex flex-col gap-3 border-b border-slate-800 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["characters", `Personagens (${account.characters.length})`],
              ["weapons", `Armas (${account.weapons.length})`],
              ["artifacts", `Artefatos (${account.artifacts.length})`],
              ["materials", `Materiais (${account.materials.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id);
                setShowAddForm(false);
                setSelectedCatalog(null);
                if (id === "artifacts") setNewLevel(20);
                else setNewLevel(90);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                subTab === id
                  ? "bg-amber-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar..."
              className="w-full rounded-md border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {subTab === "artifacts" && (
            <select
              value={slotFilter}
              onChange={(e) =>
                setSlotFilter(e.target.value as ArtifactSlot | "all")
              }
              className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
            >
              <option value="all">Todos os slots</option>
              {ArtifactSlotSchema.options.map((slot) => (
                <option key={slot} value={slot}>
                  {SLOT_LABELS_PT[slot]}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setSelectedCatalog(null);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mt-3 rounded border border-rose-800 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {showAddForm && (
        <div className="mt-3 space-y-3 rounded-md border border-slate-700 bg-slate-950 p-3">
          <div className="text-xs font-semibold text-amber-300">
            Adicionar manualmente ({subTab})
          </div>
          <CatalogPicker
            type={subTab}
            value={selectedCatalog?.namePt ?? null}
            onSelect={(item) => setSelectedCatalog(item)}
          />
          {selectedCatalog && (
            <div className="flex flex-wrap items-end gap-3 text-xs">
              {subTab === "characters" && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Nível</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={newLevel}
                      onChange={(e) => setNewLevel(Number(e.target.value))}
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Constelação (0-6)</span>
                    <input
                      type="number"
                      min={0}
                      max={6}
                      value={newConstellation}
                      onChange={(e) =>
                        setNewConstellation(Number(e.target.value))
                      }
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                    />
                  </label>
                </>
              )}

              {subTab === "weapons" && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Nível</span>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={newLevel}
                      onChange={(e) => setNewLevel(Number(e.target.value))}
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Refino (1-5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={newRefinement}
                      onChange={(e) => setNewRefinement(Number(e.target.value))}
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                    />
                  </label>
                </>
              )}

              {subTab === "artifacts" && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Slot</span>
                    <select
                      value={newArtSlot}
                      onChange={(e) => {
                        const s = e.target.value as ArtifactSlot;
                        setNewArtSlot(s);
                        if (s === "flower") setNewArtMainStat("hp");
                        if (s === "plume") setNewArtMainStat("atk");
                      }}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                    >
                      {ArtifactSlotSchema.options.map((s) => (
                        <option key={s} value={s}>
                          {SLOT_LABELS_PT[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Raridade</span>
                    <select
                      value={newArtRarity}
                      onChange={(e) => setNewArtRarity(Number(e.target.value))}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                    >
                      {[5, 4, 3].map((r) => (
                        <option key={r} value={r}>
                          {r}★
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Nível</span>
                    <input
                      type="number"
                      min={0}
                      max={ARTIFACT_MAX_LEVEL_BY_RARITY[newArtRarity] ?? 20}
                      value={newLevel}
                      onChange={(e) => setNewLevel(Number(e.target.value))}
                      className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-400">Status Principal</span>
                    <select
                      value={
                        newArtSlot === "flower"
                          ? "hp"
                          : newArtSlot === "plume"
                            ? "atk"
                            : newArtMainStat
                      }
                      disabled={
                        newArtSlot === "flower" || newArtSlot === "plume"
                      }
                      onChange={(e) =>
                        setNewArtMainStat(e.target.value as ArtifactStatKey)
                      }
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100 disabled:opacity-60"
                    >
                      {ArtifactStatKeySchema.options.map((st) => (
                        <option key={st} value={st}>
                          {STAT_LABELS_PT[st]}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              {subTab === "materials" && (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Quantidade</span>
                  <input
                    type="number"
                    min={0}
                    value={newMaterialCount}
                    onChange={(e) =>
                      setNewMaterialCount(Number(e.target.value))
                    }
                    className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                  />
                </label>
              )}

              <button
                type="button"
                disabled={busyKey === "add"}
                onClick={handleAddSubmit}
                className="rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {busyKey === "add" ? "Salvando..." : "Salvar Item"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ABA PERSONAGENS */}
      {subTab === "characters" && (
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredChars.length === 0 ? (
            <p className="col-span-full py-6 text-center text-xs text-slate-400">
              Nenhum personagem cadastrado. Sincronize pela Enka, use o Scanner
              IA ou adicione manualmente.
            </p>
          ) : (
            filteredChars.map((c) => (
              <div
                key={c.key}
                className="rounded-md border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <GameIcon
                      src={c.iconUrl}
                      rawIcon={c.icon}
                      alt={c.namePt}
                      size={44}
                    />
                    <div>
                      <div className="font-semibold text-slate-100">
                        {c.namePt}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {c.rarity}★ · {c.elementPt} · Fonte:{" "}
                        {c.source ?? "manual"}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === c.key}
                    onClick={() =>
                      mutate({ action: "delete_character", key: c.key }, c.key)
                    }
                    className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    title="Remover personagem"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  <label className="flex flex-col gap-0.5 text-[11px] text-slate-400">
                    Nível
                    <input
                      type="number"
                      min={1}
                      max={100}
                      defaultValue={c.level}
                      onBlur={(e) => {
                        const val = Number(e.target.value);
                        if (val >= 1 && val <= 100 && val !== c.level) {
                          void handleQuickCharUpdate(c, { level: val });
                        }
                      }}
                      className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[11px] text-slate-400">
                    Constelação
                    <select
                      value={c.constellation}
                      disabled={busyKey === c.key}
                      onChange={(e) =>
                        handleQuickCharUpdate(c, {
                          constellation: Number(e.target.value),
                        })
                      }
                      className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                    >
                      {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          C{n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-col justify-end text-[11px] text-slate-300">
                    <span className="text-slate-400">Talentos</span>
                    <span className="rounded border border-slate-800 bg-slate-900 px-2 py-1 font-mono">
                      {c.talent.auto}/{c.talent.skill}/{c.talent.burst}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ABA ARMAS */}
      {subTab === "weapons" && (
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredWeapons.length === 0 ? (
            <p className="col-span-full py-6 text-center text-xs text-slate-400">
              Nenhuma arma cadastrada ainda.
            </p>
          ) : (
            filteredWeapons.map((w) => (
              <div
                key={w.id}
                className="rounded-md border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <GameIcon
                      src={w.iconUrl}
                      rawIcon={w.icon}
                      alt={w.namePt}
                      size={42}
                    />
                    <div>
                      <div className="font-semibold text-slate-100">
                        {w.namePt}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {w.rarity}★ ·{" "}
                        {w.location ? `Equipada: ${w.location}` : "Na mochila"}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busyKey === w.id}
                      onClick={() =>
                        handleQuickWeaponUpdate(w, { lock: !w.lock })
                      }
                      className="rounded p-1 text-slate-400 hover:bg-slate-800"
                      title="Travar/Destravar"
                    >
                      {w.lock ? (
                        <Lock className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === w.id}
                      onClick={() =>
                        mutate({ action: "delete_weapon", id: w.id }, w.id)
                      }
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-0.5 text-[11px] text-slate-400">
                    Nível
                    <input
                      type="number"
                      min={1}
                      max={90}
                      defaultValue={w.level}
                      onBlur={(e) => {
                        const val = Number(e.target.value);
                        if (val >= 1 && val <= 90 && val !== w.level) {
                          void handleQuickWeaponUpdate(w, { level: val });
                        }
                      }}
                      className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[11px] text-slate-400">
                    Refino
                    <select
                      value={w.refinement}
                      disabled={busyKey === w.id}
                      onChange={(e) =>
                        handleQuickWeaponUpdate(w, {
                          refinement: Number(e.target.value),
                        })
                      }
                      className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                    >
                      {[1, 2, 3, 4, 5].map((r) => (
                        <option key={r} value={r}>
                          R{r}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ABA ARTEFATOS */}
      {subTab === "artifacts" && (
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredArtifacts.length === 0 ? (
            <p className="col-span-full py-6 text-center text-xs text-slate-400">
              Nenhum artefato encontrado para este filtro.
            </p>
          ) : (
            filteredArtifacts.map((a) => (
              <div
                key={a.id}
                className="rounded-md border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <GameIcon
                      src={a.iconUrl}
                      rawIcon={a.icon}
                      alt={a.setNamePt}
                      size={42}
                    />
                    <div>
                      <div className="font-semibold text-slate-100">
                        {a.setNamePt}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {SLOT_LABELS_PT[a.slotKey]} · {a.rarity}★ · +{a.level} ·{" "}
                        {a.location || "Mochila"}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickArtifactUpdate(a, {
                          favorite: !a.favorite,
                        })
                      }
                      title="Favorito (GOOD v3)"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          a.favorite
                            ? "fill-amber-400 text-amber-400"
                            : "text-slate-500"
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickArtifactUpdate(a, {
                          elixirCrafted: !a.elixirCrafted,
                        })
                      }
                      title="Transmutador de Artefatos / Elixir (GOOD v3)"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800"
                    >
                      <Sparkles
                        className={`h-3.5 w-3.5 ${
                          a.elixirCrafted ? "text-violet-400" : "text-slate-500"
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleQuickArtifactUpdate(a, { lock: !a.lock })
                      }
                      className="rounded p-1 text-slate-400 hover:bg-slate-800"
                    >
                      {a.lock ? (
                        <Lock className="h-3.5 w-3.5 text-amber-400" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        mutate({ action: "delete_artifact", id: a.id }, a.id)
                      }
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2 rounded bg-slate-900 px-2.5 py-1.5 font-medium text-amber-300">
                  Principal: {STAT_LABELS_PT[a.mainStatKey]}
                </div>

                {a.substats.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-[11px] text-slate-300">
                    {a.substats.map((sub, i) => (
                      <li key={i} className="flex justify-between">
                        <span>{STAT_LABELS_PT[sub.key]}</span>
                        <span className="font-mono text-slate-100">
                          {formatStatValue(sub.key, sub.value)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ABA MATERIAIS */}
      {subTab === "materials" && (
        <div className="mt-3 space-y-2">
          {filteredMaterials.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              Nenhum material cadastrado. Use &quot;Adicionar&quot;, importe um
              JSON GOOD/SEELIE ou escaneie seu inventário.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {filteredMaterials.map((m) => (
                <div
                  key={m.key}
                  className="flex items-center justify-between gap-3 rounded-md border border-slate-800 bg-slate-950 p-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <GameIcon src={m.iconUrl} alt={m.namePt} size={36} />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-100">
                        {m.namePt}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {m.typeTextPt} ·{" "}
                        <span className="font-mono">{m.key}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={busyKey === m.key}
                      onClick={() =>
                        mutate(
                          {
                            action: "set_material",
                            key: m.key,
                            count: Math.max(0, m.count - 1),
                          },
                          m.key
                        )
                      }
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-1 hover:bg-slate-700"
                    >
                      -1
                    </button>
                    <input
                      type="number"
                      min={0}
                      defaultValue={m.count}
                      key={`${m.key}-${m.count}`}
                      onBlur={(e) => {
                        const val = Math.max(
                          0,
                          Math.floor(Number(e.target.value) || 0)
                        );
                        if (val !== m.count) {
                          void mutate(
                            { action: "set_material", key: m.key, count: val },
                            m.key
                          );
                        }
                      }}
                      className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-center font-mono text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={busyKey === m.key}
                      onClick={() =>
                        mutate(
                          {
                            action: "set_material",
                            key: m.key,
                            count: m.count + 1,
                          },
                          m.key
                        )
                      }
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-1 hover:bg-slate-700"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === m.key}
                      onClick={() =>
                        mutate(
                          {
                            action: "set_material",
                            key: m.key,
                            count: m.count + 10,
                          },
                          m.key
                        )
                      }
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-1 hover:bg-slate-700"
                    >
                      +10
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
