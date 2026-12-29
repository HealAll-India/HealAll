import { ANNOUNCEMENTS_ADDRESS, excerpt } from "@/lib/announcement-share";

import { TITLE_GAP, TITLE_LINE, bodyLineHeight, layoutStory } from "./story-layout";

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;

/* Instagram and WhatsApp put their own buttons over the top and bottom of a story, so words stay between these. */
const SAFE_TOP = 250;
const SAFE_BOTTOM = 1580;

const MARGIN = 72;
const PADDING = 60;
const MARK = 104;
const MARK_GAP = 56;
const LABEL = 88;
const ADDRESS = 160;
const CARD_WIDTH = STORY_WIDTH - 2 * MARGIN;
const TEXT_WIDTH = CARD_WIDTH - 2 * PADDING;
const TEXT_HEIGHT = SAFE_BOTTOM - SAFE_TOP - MARK - MARK_GAP - 2 * PADDING - LABEL - ADDRESS;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Couldn't load ${src}`));
    image.src = src;
  });
}

/**
 * Draw the announcement as a tall picture for a story and return it as a PNG.
 *
 * Drawn in the browser, not on the server: the browser shapes Hindi and other
 * scripts properly, and the words never leave the device.
 */
export async function drawStory(canvas: HTMLCanvasElement, item: { title: string; body: string }): Promise<File> {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  const c = context;

  // The site's own typefaces, by the names next/font gave them.
  const css = getComputedStyle(document.documentElement);
  const sans = [css.getPropertyValue("--font-noto-sans-face").trim(), "system-ui", "sans-serif"].filter(Boolean).join(", ");
  const display = [css.getPropertyValue("--font-fraunces-face").trim(), sans].filter(Boolean).join(", ");
  const titleFont = (size: number) => `600 ${size}px ${display}`;
  const bodyFont = (size: number) => `400 ${size}px ${sans}`;
  const boldFont = (size: number) => `700 ${size}px ${sans}`;

  const body = excerpt(item.body, 700);
  const [mark] = await Promise.all([
    loadImage("/icons/icon-192.png"),
    // A canvas doesn't wait for typefaces. One that can't load falls back to the phone's own.
    ...[titleFont(80), bodyFont(42), boldFont(42)].map((font) =>
      document.fonts.load(font, `${item.title}${body}HealAll`).catch(() => undefined),
    ),
  ]);

  const measure = (font: (size: number) => string) => (text: string, size: number) => {
    c.font = font(size);
    return c.measureText(text).width;
  };
  const text = layoutStory(
    { title: item.title, body },
    { width: TEXT_WIDTH, height: TEXT_HEIGHT },
    { title: measure(titleFont), body: measure(bodyFont) },
  );
  const titleLine = text.titleSize * TITLE_LINE;
  const bodyHeight = text.body.reduce((sum, words) => sum + bodyLineHeight(words, text.bodySize), 0);
  const cardHeight = 2 * PADDING + LABEL + text.title.length * titleLine + (bodyHeight ? TITLE_GAP + bodyHeight : 0);
  const height = MARK + MARK_GAP + cardHeight + ADDRESS;

  canvas.width = STORY_WIDTH;
  canvas.height = STORY_HEIGHT;
  c.textBaseline = "middle";

  const ground = c.createLinearGradient(0, 0, STORY_WIDTH, STORY_HEIGHT);
  ground.addColorStop(0, "#15803D");
  ground.addColorStop(1, "#14532D");
  c.fillStyle = ground;
  c.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

  let y = SAFE_TOP + (SAFE_BOTTOM - SAFE_TOP - height) / 2;

  c.save();
  roundedBox(c, MARGIN, y, MARK, MARK, 26);
  c.fillStyle = "#FFFFFF";
  c.fill();
  c.clip();
  c.drawImage(mark, MARGIN, y, MARK, MARK);
  c.restore();
  c.fillStyle = "#FFFFFF";
  c.font = titleFont(64);
  c.fillText("HealAll", MARGIN + MARK + 28, y + MARK / 2);
  y += MARK + MARK_GAP;

  roundedBox(c, MARGIN, y, CARD_WIDTH, cardHeight, 40);
  c.fill();
  let line = y + PADDING;
  c.fillStyle = "#15803D";
  c.font = boldFont(34);
  c.fillText("News from the HealAll team", MARGIN + PADDING, line + 20);
  line += LABEL;
  c.fillStyle = "#1C1F1B";
  c.font = titleFont(text.titleSize);
  for (const words of text.title) {
    c.fillText(words, MARGIN + PADDING, line + titleLine / 2);
    line += titleLine;
  }
  line += TITLE_GAP;
  c.fillStyle = "#484D45";
  c.font = bodyFont(text.bodySize);
  for (const words of text.body) {
    const tall = bodyLineHeight(words, text.bodySize);
    c.fillText(words, MARGIN + PADDING, line + tall / 2);
    line += tall;
  }
  y += cardHeight;

  c.fillStyle = "#FFFFFF";
  c.font = bodyFont(38);
  c.fillText("Read it at", MARGIN, y + 62);
  c.font = boldFont(50);
  c.fillText(ANNOUNCEMENTS_ADDRESS, MARGIN, y + 122);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("No picture");
  return new File([blob], "healall-announcement.png", { type: "image/png" });
}

/** `roundRect` is missing in some browsers people still use. */
function roundedBox(c: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  c.beginPath();
  c.moveTo(x + radius, y);
  c.arcTo(x + width, y, x + width, y + height, radius);
  c.arcTo(x + width, y + height, x, y + height, radius);
  c.arcTo(x, y + height, x, y, radius);
  c.arcTo(x, y, x + width, y, radius);
  c.closePath();
}
