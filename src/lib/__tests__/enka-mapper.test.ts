import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractArtifactSetId,
  mapEnkaHttpError,
  mergeEnkaIntoAccount,
  resolveEnkaFallbacks,
  translateEnkaShowcase,
} from "@/lib/server/enka-mapper";
import type { EnkaStoreData } from "@/lib/server/enka-store";
import type { EnkaApiResponse } from "@/lib/schemas/enka";

const MOCK_STORE: EnkaStoreData = {
  loadedAt: Date.now(),
  characters: {
    "10000052": {
      Element: "Electric",
      SkillOrder: [10521, 10522, 10525],
      NameTextMapHash: 2650209148,
      SideIconName: "UI_AvatarIcon_Side_Shougun",
    },
    "10000007-708": {
      Element: "Grass",
      SkillOrder: [100558, 10077, 10078],
      NameTextMapHash: 3816664530,
      SideIconName: "UI_AvatarIcon_Side_PlayerGirl",
    },
  },
  loc: {
    en: {
      "2650209148": "Raiden Shogun",
      "3816664530": "Traveler",
      "111111": '"The Catch"',
      "222222": "Emblem of Severed Fate",
    },
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("enka-mapper & merge seletivo não destrutivo", () => {
  it("traduz status HTTP oficiais incluindo 429 sem corpo JSON", () => {
    expect(mapEnkaHttpError(400).code).toBe("wrong_uid");
    expect(mapEnkaHttpError(404).code).toBe("not_found");
    expect(mapEnkaHttpError(424).code).toBe("maintenance");
    expect(mapEnkaHttpError(429, "").code).toBe("upstream_busy");
    expect(mapEnkaHttpError(503).httpStatus).toBe(503);
  });

  it("traduz avatarInfoList (C0 sem talentIdList, Viajante por skillDepotId, R5 e +20)", () => {
    const payload: EnkaApiResponse = {
      ttl: 60,
      avatarInfoList: [
        {
          avatarId: 10000052,
          propMap: {
            "1002": { ival: "6" },
            "4001": { ival: "90" },
          },
          talentIdList: [521, 522],
          skillLevelMap: {
            "10521": 6,
            "10522": 9,
            "10525": 10,
          },
          equipList: [
            {
              itemId: 13415,
              weapon: {
                level: 90,
                promoteLevel: 6,
                affixMap: { "113415": 4 }, // 0..4 -> R5
              },
              flat: {
                itemType: "ITEM_WEAPON",
                nameTextMapHash: 111111,
                icon: "UI_EquipIcon_Pole_Mori_Awaken",
              },
            },
            {
              itemId: 94543,
              reliquary: {
                level: 21, // 1..21 -> +20
              },
              flat: {
                itemType: "ITEM_RELIQUARY",
                equipType: "EQUIP_BRACER",
                rankLevel: 5,
                icon: "UI_RelicIcon_15020_4",
                setNameTextMapHash: 222222,
                reliquaryMainstat: {
                  mainPropId: "FIGHT_PROP_HP",
                  statValue: 4780,
                },
                reliquarySubstats: [
                  { appendPropId: "FIGHT_PROP_CRITICAL", statValue: 10.5 },
                  { appendPropId: "FIGHT_PROP_CRITICAL_HURT", statValue: 21.0 },
                ],
              },
            },
          ],
        },
        {
          avatarId: 10000007,
          skillDepotId: 708,
          propMap: {
            "1002": { ival: "5" },
            "4001": { ival: "80" },
          },
          // sem talentIdList -> C0
          skillLevelMap: {
            "100558": 1,
            "10077": 8,
            "10078": 8,
          },
          equipList: [],
        },
      ],
    };

    const translated = translateEnkaShowcase(payload, MOCK_STORE, 1700000000000);
    expect(translated.characters).toHaveLength(2);

    const raiden = translated.characters.find((c) => c.key === "RaidenShogun");
    expect(raiden?.constellation).toBe(2);
    expect(raiden?.talent).toEqual({ auto: 6, skill: 9, burst: 10 });

    const traveler = translated.characters.find(
      (c) => c.key === "TravelerDendro"
    );
    expect(traveler?.constellation).toBe(0);

    expect(translated.weapons[0]?.key).toBe("TheCatch");
    expect(translated.weapons[0]?.refinement).toBe(5);
    expect(translated.weapons[0]?.icon).toBe("UI_EquipIcon_Pole_Mori_Awaken");
    expect(translated.artifacts[0]?.slotKey).toBe("flower");
    expect(translated.artifacts[0]?.level).toBe(20);
    expect(translated.artifacts[0]?.icon).toBe("UI_RelicIcon_15020_4");
  });

  it("resolve personagem novo (Anastasya 10000149) via Yatta API e armas/artefatos sem nome em loc.json (incluindo artefatos sem substats)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("/avatar/10000149")) {
          return new Response(
            JSON.stringify({
              response: 200,
              data: {
                id: 10000149,
                rank: 5,
                name: "Anastasya",
                element: "Ice",
                weaponType: "WEAPON_BOW",
                icon: "UI_AvatarIcon_Anastasya",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/reliquary/99001")) {
          return new Response(
            JSON.stringify({
              response: 200,
              data: {
                id: 99001,
                name: "Snezhnayan Crown",
                icon: "UI_RelicIcon_99001_4",
                suit: {
                  EQUIP_BRACER: { icon: "UI_RelicIcon_99001_4" },
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const payload: EnkaApiResponse = {
      ttl: 60,
      avatarInfoList: [
        // Anastasya (10000149) ausente de store.characters + arma 15403 sem hash no loc + artefatos +0/3★ sem reliquarySubstats
        {
          avatarId: 10000149,
          propMap: {
            "1002": { ival: "6" },
            "4001": { ival: "90" },
          },
          skillLevelMap: { "11491": 8, "11492": 9, "11495": 10 },
          equipList: [
            {
              itemId: 15403, // Sacrificial Bow (sem nameTextMapHash no MOCK_STORE.loc)
              weapon: { level: 80, promoteLevel: 5, affixMap: { "115403": 2 } },
              flat: {
                itemType: "ITEM_WEAPON",
                nameTextMapHash: 999000111,
                icon: "UI_EquipIcon_Bow_Fossil_Awaken",
              },
            },
            {
              // Artefato +0 3★ com reliquarySubstats ausente e setNameTextMapHash ausente no loc.json (resolvido via UI_RelicIcon_15020_4)
              itemId: 94341,
              reliquary: { level: 1 },
              flat: {
                itemType: "ITEM_RELIQUARY",
                equipType: "EQUIP_BRACER",
                rankLevel: 3,
                icon: "UI_RelicIcon_15020_4",
                setNameTextMapHash: 999000222,
                reliquaryMainstat: {
                  mainPropId: "FIGHT_PROP_HP",
                  statValue: 430,
                },
              },
            },
            {
              // Conjunto futuro não presente em loc.json nem genshin-db, resolvido via Yatta reliquary/99001 e substats: []
              itemId: 990010,
              reliquary: { level: 1 },
              flat: {
                itemType: "ITEM_RELIQUARY",
                equipType: "EQUIP_BRACER",
                rankLevel: 4,
                icon: "UI_RelicIcon_99001_4",
                setNameTextMapHash: 999000333,
                reliquaryMainstat: {
                  mainPropId: "FIGHT_PROP_HP",
                  statValue: 645,
                },
                reliquarySubstats: [],
              },
            },
          ],
        },
        // Raiden apenas para validar os demais itemIds citados (11405, 14403, 13416) via genshin-db sem loc.json
        {
          avatarId: 10000052,
          propMap: { "1002": { ival: "6" }, "4001": { ival: "90" } },
          equipList: [
            {
              itemId: 11405, // Lion's Roar
              weapon: { level: 70, promoteLevel: 4 },
              flat: {
                itemType: "ITEM_WEAPON",
                nameTextMapHash: 888111,
                icon: "UI_EquipIcon_Sword_Rockkiller",
              },
            },
            {
              itemId: 14403, // Sacrificial Fragments
              weapon: { level: 60, promoteLevel: 3 },
              flat: {
                itemType: "ITEM_WEAPON",
                nameTextMapHash: 888222,
                icon: "UI_EquipIcon_Catalyst_Fossil",
              },
            },
            {
              itemId: 13416, // Wavebreaker's Fin
              weapon: { level: 50, promoteLevel: 2 },
              flat: {
                itemType: "ITEM_WEAPON",
                nameTextMapHash: 888333,
                icon: "UI_EquipIcon_Pole_Maria",
              },
            },
            {
              // Artefato inválido por faltar mainStatKey -> deve ser ignorado com aviso
              itemId: 999991,
              reliquary: { level: 1 },
              flat: {
                itemType: "ITEM_RELIQUARY",
                equipType: "EQUIP_SHOES",
                rankLevel: 4,
              },
            },
          ],
        },
      ],
    };

    expect(
      extractArtifactSetId({
        itemId: 94341,
        flat: { icon: "UI_RelicIcon_15020_4" },
      })
    ).toBe(15020);

    const fallbacks = await resolveEnkaFallbacks(payload, MOCK_STORE);
    const translated = translateEnkaShowcase(
      payload,
      MOCK_STORE,
      1700000001000,
      fallbacks
    );

    const anastasya = translated.characters.find((c) => c.key === "Anastasya");
    expect(anastasya).toBeDefined();
    expect(anastasya?.icon).toBe("UI_AvatarIcon_Anastasya");
    expect(anastasya?.talent).toEqual({ auto: 8, skill: 9, burst: 10 });

    const weaponKeys = translated.weapons.map((w) => w.key);
    expect(weaponKeys).toEqual([
      "SacrificialBow",
      "LionsRoar",
      "SacrificialFragments",
      "WavebreakersFin",
    ]);
    expect(translated.weapons[0]?.icon).toBe("UI_EquipIcon_Bow_Fossil_Awaken");

    expect(translated.artifacts).toHaveLength(2);
    expect(translated.artifacts[0]?.setKey).toBe("EmblemOfSeveredFate");
    expect(translated.artifacts[0]?.level).toBe(0);
    expect(translated.artifacts[0]?.rarity).toBe(3);
    expect(translated.artifacts[0]?.substats).toEqual([]);
    expect(translated.artifacts[0]?.icon).toBe("UI_RelicIcon_15020_4");

    expect(translated.artifacts[1]?.setKey).toBe("SnezhnayanCrown");
    expect(translated.artifacts[1]?.icon).toBe("UI_RelicIcon_99001_4");
  });

  it("executa merge não destrutivo preservando personagens fora da vitrine e itens da mochila", () => {
    const existingChars = {
      HuTao: {
        key: "HuTao",
        level: 90,
        ascension: 6,
        constellation: 1,
        talent: { auto: 10, skill: 10, burst: 9 },
        source: "manual" as const,
      },
      RaidenShogun: {
        key: "RaidenShogun",
        level: 80,
        ascension: 5,
        constellation: 0,
        talent: { auto: 1, skill: 6, burst: 8 },
        source: "vision" as const,
      },
    };
    const existingWeapons = {
      w_old_raiden: {
        id: "w_old_raiden",
        key: "FavoniusLance",
        level: 80,
        ascension: 5,
        refinement: 3,
        location: "RaidenShogun",
        lock: true,
        source: "vision" as const,
      },
    };
    const existingArtifacts = {
      a_hutao: {
        id: "a_hutao",
        setKey: "CrimsonWitchOfFlames",
        slotKey: "flower" as const,
        level: 20,
        rarity: 5,
        mainStatKey: "hp" as const,
        location: "HuTao",
        lock: true,
        substats: [],
        source: "vision" as const,
      },
    };

    const merged = mergeEnkaIntoAccount(
      existingChars,
      existingWeapons,
      existingArtifacts,
      {
        characters: [
          {
            key: "RaidenShogun",
            level: 90,
            ascension: 6,
            constellation: 2,
            talent: { auto: 6, skill: 9, burst: 10 },
            icon: "UI_AvatarIcon_Shougun",
            source: "enka",
          },
        ],
        weapons: [
          {
            id: "new_catch",
            key: "TheCatch",
            level: 90,
            ascension: 6,
            refinement: 5,
            location: "RaidenShogun",
            lock: false,
            icon: "UI_EquipIcon_Pole_Mori_Awaken",
            source: "enka",
            enkaFingerPrint: "fp1",
          },
        ],
        artifacts: [],
        warnings: [],
      }
    );

    // HuTao e seu artefato permanecem intactos
    expect(merged.characters.HuTao?.level).toBe(90);
    expect(merged.artifacts.a_hutao?.location).toBe("HuTao");
    // Arma anterior da Raiden vai para a mochila sem ser apagada
    expect(merged.weapons.w_old_raiden?.location).toBe("");
    // Nova arma e personagem atualizados com icon salvo
    expect(merged.characters.RaidenShogun?.constellation).toBe(2);
    expect(merged.characters.RaidenShogun?.icon).toBe("UI_AvatarIcon_Shougun");
    expect(merged.weapons.new_catch?.key).toBe("TheCatch");
    expect(merged.weapons.new_catch?.icon).toBe("UI_EquipIcon_Pole_Mori_Awaken");
  });
});
