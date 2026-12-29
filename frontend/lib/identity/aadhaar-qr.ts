/** Find the Aadhaar QR code in a picture, on the member's device. */

import { fileToCanvases } from "@/lib/identity/read-file";

/** `old`: the pre-2018 QR, which holds the full number unsigned. It is never sent anywhere. */
export type AadhaarQr = { kind: "secure"; digits: string } | { kind: "old" } | { kind: "none" };

export function classifyQrTexts(texts: readonly string[]): AadhaarQr {
  const digits = texts.map((t) => t.trim()).find((t) => /^[0-9]{600,7100}$/.test(t));
  if (digits) return { kind: "secure", digits };
  if (texts.some((t) => /PrintLetterBarcodeData|<QPDB|\buid="/i.test(t))) return { kind: "old" };
  return { kind: "none" };
}

async function readQrTexts(canvas: HTMLCanvasElement): Promise<string[]> {
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  // The library would otherwise fetch this file from a public CDN.
  const wasm = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).toString();
  prepareZXingModule({ overrides: { locateFile: () => wasm } });

  const context = canvas.getContext("2d");
  if (!context) return [];
  const found = await readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), {
    formats: ["QRCode"],
    tryHarder: true,
    maxNumberOfSymbols: 4,
  });
  return found.filter((code) => code.isValid).map((code) => code.text);
}

export async function findAadhaarQr(canvases: readonly HTMLCanvasElement[]): Promise<AadhaarQr> {
  const texts: string[] = [];
  for (const canvas of canvases) {
    texts.push(...(await readQrTexts(canvas)));
    const found = classifyQrTexts(texts);
    if (found.kind === "secure") return found;
  }
  return classifyQrTexts(texts);
}

export async function readAadhaarFile(file: File, password?: string): Promise<AadhaarQr> {
  return findAadhaarQr(await fileToCanvases(file, password));
}
