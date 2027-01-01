/** Black boxes over an ID number, burnt into the picture that is sent. */

/** Corners as shares of the picture's width and height, 0 to 1. */
export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const MAX_SIDE = 1600;
/** Matches the API's limit on base64 characters. */
const MAX_BASE64 = 3_400_000;

export function drawCovered(source: HTMLCanvasElement, boxes: readonly Box[], target: HTMLCanvasElement) {
  const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
  target.width = Math.round(source.width * scale);
  target.height = Math.round(source.height * scale);
  const context = target.getContext("2d");
  if (!context) return;
  context.fillStyle = "#fff"; // JPEG has no transparency
  context.fillRect(0, 0, target.width, target.height);
  context.drawImage(source, 0, 0, target.width, target.height);
  context.fillStyle = "#000";
  for (const b of boxes) {
    const x = Math.min(b.x1, b.x2) * target.width;
    const y = Math.min(b.y1, b.y2) * target.height;
    context.fillRect(x, y, Math.abs(b.x2 - b.x1) * target.width, Math.abs(b.y2 - b.y1) * target.height);
  }
}

/** The same box after the picture is turned a quarter to the right. */
export function turnBox(b: Box): Box {
  return { x1: 1 - b.y1, y1: b.x1, x2: 1 - b.y2, y2: b.x2 };
}

/** The picture turned a quarter to the right. */
export function turnPicture(source: HTMLCanvasElement): HTMLCanvasElement {
  const turned = document.createElement("canvas");
  turned.width = source.height;
  turned.height = source.width;
  const context = turned.getContext("2d");
  if (!context) return source;
  context.translate(turned.width, 0);
  context.rotate(Math.PI / 2);
  context.drawImage(source, 0, 0);
  return turned;
}

/** The covered picture as base64 JPEG. Redrawn from pixels, so no file details survive. */
export function coveredJpeg(source: HTMLCanvasElement, boxes: readonly Box[]): string {
  const canvas = document.createElement("canvas");
  drawCovered(source, boxes, canvas);
  for (const quality of [0.85, 0.7, 0.5]) {
    const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if (base64.length <= MAX_BASE64) return base64;
  }
  throw new Error("Picture too large");
}
