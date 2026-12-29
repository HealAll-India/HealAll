/**
 * The pictures inside a Word file (.docx), which is a zip archive with its
 * images under word/media/. Read with the browser's own inflate, on the device.
 */

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

async function inflate(packed: Uint8Array<ArrayBuffer>): Promise<Blob> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(parts);
    size += value.length;
    if (size > MAX_IMAGE_BYTES) {
      await reader.cancel();
      throw new Error("Picture too large");
    }
    parts.push(value);
  }
}

export async function docxImages(file: Blob): Promise<Blob[]> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // The directory's address sits in a record at the very end of the file.
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== END_OF_DIRECTORY) end -= 1;
  if (end < 0) throw new Error("Not a Word file");

  const images: Blob[] = [];
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0 && images.length < MAX_IMAGES; left -= 1) {
    if (view.getUint32(at, true) !== DIRECTORY_ENTRY) throw new Error("Not a Word file");
    const method = view.getUint16(at + 10, true);
    const packedSize = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    if (/^word\/media\/[^/]+\.(jpe?g|png|webp)$/i.test(name)) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const packed = bytes.slice(start, start + packedSize);
      if (method === 0) images.push(new Blob([packed]));
      else if (method === 8) images.push(await inflate(packed));
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return images;
}
