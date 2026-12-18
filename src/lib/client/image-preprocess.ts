"use client";

export interface ProcessedImageResult {
  fileName: string;
  mimeType: "image/png" | "image/webp" | "image/jpeg";
  base64: string;
  previewUrl: string;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  sizeKB: number;
}

const MAX_DIMENSION = 1536; // Evita múltiplos ladrilhos 768x768 preservando nitidez de vírgulas e %

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Não foi possível decodificar a imagem selecionada."));
    img.src = src;
  });
}

/**
 * Redimensiona capturas 4K no navegador via `<canvas>` usando PNG/WebP limpo
 * para preservar nitidez tipográfica em vírgulas decimais e no símbolo `%`.
 */
export async function preprocessScreenshotFile(
  file: File
): Promise<ProcessedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const originalWidth = img.naturalWidth || img.width;
    const originalHeight = img.naturalHeight || img.height;

    const maxSide = Math.max(originalWidth, originalHeight);
    const scale = maxSide > MAX_DIMENSION ? MAX_DIMENSION / maxSide : 1;
    const targetWidth = Math.max(1, Math.round(originalWidth * scale));
    const targetHeight = Math.max(1, Math.round(originalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Contexto 2D de canvas indisponível no navegador.");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    // WebP sem perdas agressivas (q=0.92) ou PNG caso WebP não seja suportado
    let dataUrl = canvas.toDataURL("image/webp", 0.92);
    let mimeType: ProcessedImageResult["mimeType"] = "image/webp";

    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/png");
      mimeType = "image/png";
    }

    const base64 = dataUrl.split(",")[1] ?? "";
    const sizeKB = Math.round((base64.length * 3) / 4 / 1024);

    return {
      fileName: file.name,
      mimeType,
      base64,
      previewUrl: dataUrl,
      originalWidth,
      originalHeight,
      width: targetWidth,
      height: targetHeight,
      sizeKB,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = () => reject(new Error("Falha ao ler arquivo."));
    reader.readAsDataURL(file);
  });
}
