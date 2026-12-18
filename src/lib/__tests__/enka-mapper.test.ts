import { describe, expect, it } from "vitest";
import {
  mapEnkaHttpError,
  mergeEnkaIntoAccount,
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
    expect(translated.artifacts[0]?.slotKey).toBe("flower");
    expect(translated.artifacts[0]?.level).toBe(20);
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
    // Nova arma e personagem atualizados
    expect(merged.characters.RaidenShogun?.constellation).toBe(2);
    expect(merged.weapons.new_catch?.key).toBe("TheCatch");
  });
});
