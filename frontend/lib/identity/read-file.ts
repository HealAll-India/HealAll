/** Turn a picked photo, PDF or Word file into canvases, all on the member's device. */

import { docxImages } from "@/lib/identity/docx-images";

export const ACCEPTED_FILES = "image/*,application/pdf,.pdf,.docx";
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_SIDE = 4000;
const MAX_PAGES = 3;
/** 300 dots per inch: enough for the small squares of an e-Aadhaar's QR code. */
const PDF_SCALE = 300 / 72;

/** A message the member can act on. */
export class FileProblem extends Error {}

/** The PDF needs a password. `wrong` when one was tried. */
export class PasswordNeeded extends Error {
  constructor(readonly wrong: boolean) {
    super("password");
  }
}

function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new FileProblem("This browser can't open pictures. Try another browser.");
  return { canvas, context };
}

async function imageToCanvas(image: Blob): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(image);
  } catch {
    throw new FileProblem("We couldn't open that picture. Save it as a JPG or PNG and try again.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const { canvas, context } = newCanvas(bitmap.width * scale, bitmap.height * scale);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

async function pdfToCanvases(file: Blob, password?: string): Promise<HTMLCanvasElement[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), password });
  try {
    const pdf = await task.promise;
    const pages: HTMLCanvasElement[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n += 1) {
      const page = await pdf.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const scale = Math.min(PDF_SCALE, MAX_SIDE / Math.max(size.width, size.height));
      const viewport = page.getViewport({ scale });
      const { canvas } = newCanvas(viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      pages.push(canvas);
    }
    return pages;
  } catch (err) {
    if (err instanceof Error && err.name === "PasswordException") throw new PasswordNeeded(password !== undefined);
    throw new FileProblem("We couldn't open that PDF. Download it again, or use a photo or screenshot.");
  } finally {
    await task.destroy();
  }
}

export async function fileToCanvases(file: File, password?: string): Promise<HTMLCanvasElement[]> {
  if (file.size > MAX_FILE_BYTES) throw new FileProblem("That file is over 20 MB. Try a smaller one.");
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return pdfToCanvases(file, password);
  if (name.endsWith(".docx")) {
    const images = await docxImages(file).catch(() => []);
    if (images.length === 0) throw new FileProblem("We found no picture in that Word file. Use a photo or PDF.");
    return Promise.all(images.map(imageToCanvas));
  }
  if (file.type.startsWith("image/")) return [await imageToCanvas(file)];
  throw new FileProblem("Use a photo, a PDF or a Word (.docx) file.");
}
