import "server-only";

import {
  GoogleGenAI,
  Type,
  type Content,
  type Part,
  type Schema,
} from "@google/genai";
import {
  ArtifactSlotSchema,
  ArtifactStatKeySchema,
} from "@/lib/schemas/good-firestore";
import type { IntakeExtractRequest } from "@/lib/schemas/api";
import {
  getCoachModel,
  getExtractionModel,
  getGeminiApiKey,
} from "./env";

const GEMINI_EXTRACTION_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    characters: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rawName: {
            type: Type.STRING,
            description: "Nome exatamente como aparece na tela (PT-BR ou EN).",
          },
          level: { type: Type.INTEGER },
          ascension: { type: Type.INTEGER },
          constellation: { type: Type.INTEGER },
          talentAuto: { type: Type.INTEGER },
          talentSkill: { type: Type.INTEGER },
          talentBurst: { type: Type.INTEGER },
        },
        required: ["rawName", "level"],
      },
    },
    weapons: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rawName: {
            type: Type.STRING,
            description: "Nome da arma exatamente como aparece na tela (PT-BR ou EN).",
          },
          level: { type: Type.INTEGER },
          ascension: { type: Type.INTEGER },
          refinement: { type: Type.INTEGER },
          equippedByRawName: { type: Type.STRING },
          lock: { type: Type.BOOLEAN },
        },
        required: ["rawName", "level"],
      },
    },
    artifacts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rawSetName: {
            type: Type.STRING,
            description: "Nome do conjunto de artefato (PT-BR ou EN).",
          },
          slotKey: {
            type: Type.STRING,
            format: "enum",
            enum: [...ArtifactSlotSchema.options],
          },
          level: { type: Type.INTEGER },
          rarity: { type: Type.INTEGER },
          mainStatKey: {
            type: Type.STRING,
            format: "enum",
            enum: [...ArtifactStatKeySchema.options],
          },
          substats: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                key: {
                  type: Type.STRING,
                  format: "enum",
                  enum: [...ArtifactStatKeySchema.options],
                },
                value: { type: Type.NUMBER },
              },
              required: ["key", "value"],
            },
          },
          equippedByRawName: { type: Type.STRING },
          lock: { type: Type.BOOLEAN },
        },
        required: [
          "rawSetName",
          "slotKey",
          "level",
          "rarity",
          "mainStatKey",
          "substats",
        ],
      },
    },
    materials: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          rawName: {
            type: Type.STRING,
            description: "Nome do material, livro, gema ou drop (PT-BR ou EN).",
          },
          count: { type: Type.INTEGER },
        },
        required: ["rawName", "count"],
      },
    },
    confidence: {
      type: Type.STRING,
      format: "enum",
      enum: ["high", "medium", "low"],
    },
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Campos borrados, ambíguos, sem símbolo % legível ou personagens renomeáveis.",
    },
  },
  required: [
    "characters",
    "weapons",
    "artifacts",
    "materials",
    "confidence",
    "warnings",
  ],
};

// Nota: Não repetir a estrutura JSON no texto do prompt para preservar acurácia do Structured Output.
const EXTRACTION_SYSTEM_INSTRUCTION = [
  "Você é um extrator preciso de dados de Genshin Impact a partir de capturas de tela (PT-BR ou EN), áudio curto ou notas do jogador.",
  "Transcreva os nomes exatamente como aparecem na tela ou áudio, sem traduzir nem abreviar.",
  "Diferencie rigorosamente valores planos de valores percentuais (%): atributos com símbolo % devem usar a chave com sufixo '_' (ex.: atk_, hp_, def_, critRate_, critDMG_, enerRech_, heal_).",
  "Converta vírgula decimal em PT-BR para ponto decimal numérico (ex.: 10,5% -> 10.5).",
  "Em artefatos, leia a raridade pelas estrelas visíveis (1 a 5) e o nível (+0 a +20 -> 0 a 20). Em armas, leia o nível, ascensão (se visível pelas estrelas de ascensão) e refino (1 a 5).",
  "Se algum texto estiver borrado, cortado, sem símbolo % nítido, for grade compacta sem texto por extenso, ou envolver personagem renomeável (Viajante / Andarilho), registre uma observação objetiva na lista de avisos.",
].join(" ");

function getAiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY não configurada. Adicione sua chave no .env.local para usar o Scanner IA e o Coach IA."
    );
  }
  return new GoogleGenAI({ apiKey });
}

export async function extractGameEntitiesWithGemini(
  input: IntakeExtractRequest
): Promise<{ rawJson: unknown; modelUsed: string }> {
  const ai = getAiClient();
  const model = getExtractionModel();

  const parts: Part[] = [];
  for (const img of input.images) {
    parts.push({
      inlineData: {
        data: img.base64,
        mimeType: img.mimeType,
      },
    });
  }

  if (input.audio) {
    parts.push({
      inlineData: {
        data: input.audio.base64,
        mimeType: input.audio.mimeType,
      },
    });
  }

  const noteLine = input.notes?.trim()
    ? `Contexto adicional informado pelo jogador: ${input.notes.trim()}`
    : "Extraia todas as entidades de Genshin Impact visíveis ou mencionadas nos anexos.";
  parts.push({ text: noteLine });

  const response = await ai.models.generateContent({
    model,
    contents: [{ role: "user", parts }],
    config: {
      systemInstruction: EXTRACTION_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: GEMINI_EXTRACTION_RESPONSE_SCHEMA,
      maxOutputTokens: 8192,
      temperature: 0.1,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error(
      "O Gemini retornou uma resposta vazia na extração multimodal."
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      "A resposta do Gemini não pôde ser interpretada como JSON válido (possível truncamento por limite de tokens)."
    );
  }

  return { rawJson: parsed, modelUsed: model };
}

export async function generateCoachReply(params: {
  systemInstruction: string;
  messages: Array<{ role: "user" | "model"; text: string }>;
  fastMode?: boolean;
}): Promise<{ text: string; usedModel: string; fallbackUsed: boolean }> {
  const ai = getAiClient();
  const primaryModel = params.fastMode ? getExtractionModel() : getCoachModel();
  const fallbackModel = getExtractionModel();

  const contents: Content[] = params.messages.map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  const callModel = async (modelName: string) => {
    const response = await ai.models.generateContent({
      model: modelName,
      contents,
      config: {
        systemInstruction: params.systemInstruction,
        maxOutputTokens: 4096,
        temperature: 0.4,
      },
    });
    const text = response.text?.trim();
    if (!text) {
      throw new Error("O Coach IA retornou uma resposta vazia.");
    }
    return text;
  };

  try {
    const text = await callModel(primaryModel);
    return { text, usedModel: primaryModel, fallbackUsed: false };
  } catch (err) {
    if (primaryModel !== fallbackModel) {
      try {
        const text = await callModel(fallbackModel);
        return { text, usedModel: fallbackModel, fallbackUsed: true };
      } catch (fallbackErr) {
        throw fallbackErr;
      }
    }
    throw err;
  }
}
