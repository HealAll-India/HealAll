/** Find the Aadhaar QR code in a picture, on the member's device. */

import { findBusyAreas, LOOKS, lookAt } from "@/lib/identity/qr-rescue";
import { fileToCanvases } from "@/lib/identity/read-file";

/** `old`: the pre-2018 QR, which holds the full number unsigned. It is never sent anywhere. */
export type AadhaarQr = { kind: "secure"; digits: string } | { kind: "old" } | { kind: "none" };

export function classifyQrTexts(texts: readonly string[]): AadhaarQr {
  const digits = texts.map((t) => t.trim()).find((t) => /^[0-9]{600,7100}$/.test(t));
  if (digits) return { kind: "secure", digits };
  if (texts.some((t) => /PrintLetterBarcodeData|<QPDB|\buid="/i.test(t))) return { kind: "old" };
  return { kind: "none" };
}

/** How long to keep trying one file. Slow phones need several seconds for a hard photo. */
const PATIENCE_MS = 15_000;

async function readQrTexts(image: ImageData): Promise<string[]> {
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  // The library would otherwise fetch this file from a public CDN.
  const wasm = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).toString();
  prepareZXingModule({ overrides: { locateFile: () => wasm } });

  const found = await readBarcodes(image, { formats: ["QRCode"], tryHarder: true, maxNumberOfSymbols: 4 });
  return found.filter((code) => code.isValid).map((code) => code.text);
}

/**
 * Look at every picture whole first, which reads most files. If the signed
 * code isn't there, look closer at the busiest parts of each, which reads
 * photos that are slanted, bent, a little blurred or badly lit.
 */
export async function findAadhaarQr(
  canvases: readonly HTMLCanvasElement[],
  patienceMs = PATIENCE_MS,
): Promise<AadhaarQr> {
  const until = performance.now() + patienceMs;
  const texts: string[] = [];
  for (const canvas of canvases) {
    const image = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);
    if (image) texts.push(...(await readQrTexts(image)));
    const found = classifyQrTexts(texts);
    if (found.kind === "secure") return found;
  }
  // The older code says enough about the card. No need to keep the member waiting.
  if (classifyQrTexts(texts).kind === "old") return { kind: "old" };
  const places = canvases.flatMap((canvas) => findBusyAreas(canvas).map((area) => ({ canvas, area })));
  for (const look of LOOKS) {
    for (const { canvas, area } of places) {
      if (performance.now() > until) return classifyQrTexts(texts);
      await new Promise((resolve) => setTimeout(resolve)); // let the page redraw
      const image = lookAt(canvas, area, look);
      if (image) texts.push(...(await readQrTexts(image)));
      const found = classifyQrTexts(texts);
      if (found.kind === "secure") return found;
    }
  }
  return classifyQrTexts(texts);
}

export async function readAadhaarFile(file: File, password?: string): Promise<AadhaarQr> {
  return findAadhaarQr(await fileToCanvases(file, password));
}
