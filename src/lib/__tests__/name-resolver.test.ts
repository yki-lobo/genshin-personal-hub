import { describe, expect, it } from "vitest";
import {
  resolveArtifactSetName,
  resolveCharacterName,
  resolveMaterialName,
  resolveWeaponName,
} from "@/lib/server/name-resolver";
import { toGoodKey } from "@/lib/shared/good-key";

describe("name-resolver (PT-BR / EN -> GOOD PascalCase via genshin-db)", () => {
  it("converte nomes em inglês para PascalCase GOOD limpo", () => {
    expect(toGoodKey('"The Catch"')).toBe("TheCatch");
    expect(toGoodKey("Hu Tao")).toBe("HuTao");
    expect(toGoodKey("Emblem of Severed Fate")).toBe("EmblemOfSeveredFate");
  });

  it("resolve armas em PT-BR e EN para chave GOOD oficial", () => {
    const catchRes = resolveWeaponName("A Fisgada");
    expect(catchRes.resolved).toBe(true);
    expect(catchRes.goodKey).toBe("TheCatch");

    const homaRes = resolveWeaponName("Báculo de Homa");
    expect(homaRes.resolved).toBe(true);
    expect(homaRes.goodKey).toBe("StaffOfHoma");
  });

  it("resolve conjuntos de artefatos em PT-BR", () => {
    const res = resolveArtifactSetName("Selo da Insulação");
    expect(res.resolved).toBe(true);
    expect(res.goodKey).toBe("EmblemOfSeveredFate");
  });

  it("resolve casos especiais Andarilho e Viajante com avisos adequados", () => {
    const wanderer = resolveCharacterName("Andarilho");
    expect(wanderer.resolved).toBe(true);
    expect(wanderer.goodKey).toBe("Wanderer");
    expect(wanderer.warnings.length).toBeGreaterThan(0);

    const travelerDendro = resolveCharacterName("Viajante Dendro");
    expect(travelerDendro.resolved).toBe(true);
    expect(travelerDendro.goodKey).toBe("TravelerDendro");

    const genericTraveler = resolveCharacterName("Viajante");
    expect(genericTraveler.resolved).toBe(true);
    expect(genericTraveler.warnings.length).toBeGreaterThan(0);
  });

  it("resolve materiais PT-BR preservando chave GOOD", () => {
    const res = resolveMaterialName("Coroa da Sabedoria");
    expect(res.resolved).toBe(true);
    expect(res.goodKey).toBe("CrownOfInsight");
  });

  it("sinaliza nomes desconhecidos sem inventar chave GOOD", () => {
    const unknown = resolveCharacterName("PersonagemInventadoXYZ123");
    expect(unknown.resolved).toBe(false);
    expect(unknown.goodKey).toBeNull();
    expect(unknown.warnings.length).toBeGreaterThan(0);
  });
});
