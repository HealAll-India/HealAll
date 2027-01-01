/**
 * Second looks at a photo whose QR code didn't read straight away: find the
 * part that looks like a code, then turn, enlarge and sharpen just that part.
 */

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Look {
  /** How much to enlarge. */
  scale: number;
  /** How far to turn, in degrees. */
  turn: number;
  sharpen: "no" | "crisp" | "denoise";
}

/** Ordered by how many slanted, bent, blurred and dark test photos each one rescued. */
export const LOOKS: readonly Look[] = [
  { scale: 2, turn: 20, sharpen: "no" },
  { scale: 2, turn: 20, sharpen: "crisp" },
  { scale: 2, turn: 20, sharpen: "denoise" },
  { scale: 3, turn: 0, sharpen: "crisp" },
  { scale: 2, turn: 0, sharpen: "denoise" },
  { scale: 2, turn: 70, sharpen: "no" },
  { scale: 1.5, turn: 0, sharpen: "no" },
  { scale: 3, turn: 20, sharpen: "crisp" },
  { scale: 3, turn: 0, sharpen: "denoise" },
  { scale: 3, turn: 0, sharpen: "no" },
  { scale: 1.5, turn: 20, sharpen: "crisp" },
];

const CELL = 16;
/** A cell belongs to a code when it has this share of the busiest cells' changes. */
const SHARE = 0.4;
const MAX_AREAS = 2;
const LOCATE_SIDE = 2000;
const MAX_LOOK_SIDE = 3000;
const MARGIN = 1.12;

/** Red, green and blue bytes to one brightness per pixel. */
export function toGrey(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const grey = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, p = 0; i < grey.length; i += 1, p += 4) {
    grey[i] = rgba[p] * 0.3 + rgba[p + 1] * 0.59 + rgba[p + 2] * 0.11;
  }
  return grey;
}

/** The largest areas packed with light and dark changes, as a QR code is. */
export function busyAreas(picture: Uint8ClampedArray, width: number, height: number): Area[] {
  const grey = average(picture, width, height, 1); // evens out the grain of a dark photo
  const columns = Math.floor(width / CELL);
  const rows = Math.floor(height / CELL);
  const busy = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let changes = 0;
      for (let y = row * CELL; y < (row + 1) * CELL - 2; y += 1) {
        for (let x = column * CELL; x < (column + 1) * CELL - 2; x += 1) {
          const at = y * width + x;
          changes += Math.abs(grey[at] - grey[at + 2]) + Math.abs(grey[at] - grey[at + 2 * width]);
        }
      }
      busy[row * columns + column] = changes;
    }
  }
  const busiest = busy.slice().sort((a, b) => b - a)[Math.floor(busy.length * 0.02)] ?? 0;
  const enough = Math.max(busiest * SHARE, 1);

  const areas: { cells: number; area: Area }[] = [];
  for (let first = 0; first < busy.length; first += 1) {
    if (busy[first] < enough) continue;
    let [cells, left, top, right, bottom] = [0, columns, rows, 0, 0];
    const queue = [first];
    busy[first] = 0;
    for (let cell = queue.pop(); cell !== undefined; cell = queue.pop()) {
      const x = cell % columns;
      const y = (cell - x) / columns;
      cells += 1;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const next = [x > 0 ? cell - 1 : -1, x < columns - 1 ? cell + 1 : -1, cell - columns, cell + columns];
      for (const n of next) {
        if (n < 0 || n >= busy.length || busy[n] < enough) continue;
        busy[n] = 0;
        queue.push(n);
      }
    }
    const area = {
      x: left * CELL,
      y: top * CELL,
      width: (right - left + 1) * CELL,
      height: (bottom - top + 1) * CELL,
    };
    if (cells >= 16) areas.push({ cells, area });
  }
  return areas
    .sort((a, b) => b.cells - a.cells)
    .slice(0, MAX_AREAS)
    .map(({ area }) => area);
}

/** Each pixel as the average of the square around it. */
function average(grey: ArrayLike<number>, width: number, height: number, reach: number): Float32Array {
  const across = new Float32Array(grey.length);
  const result = new Float32Array(grey.length);
  const size = 2 * reach + 1;
  const clamp = (value: number, last: number) => Math.min(last, Math.max(0, value));
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let x = -reach; x <= reach; x += 1) sum += grey[row + clamp(x, width - 1)];
    for (let x = 0; x < width; x += 1) {
      across[row + x] = sum / size;
      sum += grey[row + clamp(x + reach + 1, width - 1)] - grey[row + clamp(x - reach, width - 1)];
    }
  }
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let y = -reach; y <= reach; y += 1) sum += across[clamp(y, height - 1) * width + x];
    for (let y = 0; y < height; y += 1) {
      result[y * width + x] = sum / size;
      sum += across[clamp(y + reach + 1, height - 1) * width + x] - across[clamp(y - reach, height - 1) * width + x];
    }
  }
  return result;
}

/** Push each pixel away from the average around it. `denoise` evens out grain first, for dark or blurred photos. */
export function sharpenGrey(
  grey: Uint8ClampedArray,
  width: number,
  height: number,
  scale: number,
  denoise: boolean,
): Uint8ClampedArray {
  const base = denoise ? average(grey, width, height, Math.max(1, Math.round(1.5 * scale))) : grey;
  const around = average(base, width, height, Math.max(1, Math.round((denoise ? 4 : 1.5) * scale)));
  const strength = denoise ? 3 : 2;
  const sharp = new Uint8ClampedArray(grey.length);
  for (let i = 0; i < sharp.length; i += 1) sharp[i] = base[i] + strength * (base[i] - around[i]);
  return sharp;
}

function draw(width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): ImageData | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  paint(context);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** Where a code may be, in the picture's own pixels. */
export function findBusyAreas(picture: HTMLCanvasElement): Area[] {
  const scale = Math.min(1, LOCATE_SIDE / Math.max(picture.width, picture.height));
  const small = draw(picture.width * scale, picture.height * scale, (context) =>
    context.drawImage(picture, 0, 0, context.canvas.width, context.canvas.height),
  );
  if (!small) return [];
  return busyAreas(toGrey(small.data), small.width, small.height).map((area) => ({
    x: area.x / scale,
    y: area.y / scale,
    width: area.width / scale,
    height: area.height / scale,
  }));
}

/** One area of the picture, turned, enlarged and maybe sharpened. */
export function lookAt(picture: HTMLCanvasElement, area: Area, look: Look): ImageData | null {
  const angle = (look.turn * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const width = (area.width * cos + area.height * sin) * MARGIN;
  const height = (area.width * sin + area.height * cos) * MARGIN;
  const scale = Math.min(look.scale, MAX_LOOK_SIDE / Math.max(width, height));
  const image = draw(width * scale, height * scale, (context) => {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
    context.translate(context.canvas.width / 2, context.canvas.height / 2);
    context.rotate(angle);
    context.scale(scale, scale);
    context.drawImage(picture, -(area.x + area.width / 2), -(area.y + area.height / 2));
  });
  if (!image || look.sharpen === "no") return image;
  const sharp = sharpenGrey(toGrey(image.data), image.width, image.height, scale, look.sharpen === "denoise");
  for (let i = 0, p = 0; i < sharp.length; i += 1, p += 4) {
    image.data[p] = image.data[p + 1] = image.data[p + 2] = sharp[i];
  }
  return image;
}
