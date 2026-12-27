import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { classifyQrTexts } from "@/lib/identity/aadhaar-qr";
import { docxImages } from "@/lib/identity/docx-images";
import { FileProblem, fileToCanvases } from "@/lib/identity/read-file";

describe("classifyQrTexts", () => {
  it("picks the signed code out of several", () => {
    const digits = "7".repeat(3000);
    expect(classifyQrTexts(["https://example.com", ` ${digits} `])).toEqual({ kind: "secure", digits });
  });

  it("never passes on the older code, which holds the full number", () => {
    const old = '<?xml version="1.0"?><PrintLetterBarcodeData uid="000000000000" name="Asha Rao"/>';
    expect(classifyQrTexts([old])).toEqual({ kind: "old" });
  });

  it("says when there is none", () => {
    expect(classifyQrTexts([])).toEqual({ kind: "none" });
    expect(classifyQrTexts(["123456789012", "hello"])).toEqual({ kind: "none" });
  });
});

/** The smallest zip that holds these files. */
function zip(files: Record<string, Buffer>, deflate: boolean): Blob {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const packed = deflate ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), packed);
    directory.push(entry, Buffer.from(name));
    offset += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  const whole = Buffer.concat([...parts, ...directory, end]);
  // jsdom's Blob has no arrayBuffer(); this is all docxImages asks of it.
  return { arrayBuffer: async () => new Uint8Array(whole).buffer } as unknown as Blob;
}

describe("docxImages", () => {
  const files = {
    "word/document.xml": Buffer.from("<w/>"),
    "word/media/image1.png": Buffer.from("picture"),
    "word/media/notes.txt": Buffer.from("no"),
  };

  it("finds stored pictures and nothing else", async () => {
    const images = await docxImages(zip(files, false));
    expect(images.map((i) => i.size)).toEqual([7]);
  });

  it("refuses a file that isn't a zip", async () => {
    const text = { arrayBuffer: async () => new TextEncoder().encode("hello, not a zip at all").buffer };
    await expect(docxImages(text as unknown as Blob)).rejects.toThrow("Not a Word file");
  });
});

describe("fileToCanvases", () => {
  it("explains which files work", async () => {
    await expect(fileToCanvases(new File(["x"], "id.zip", { type: "application/zip" }))).rejects.toThrow(FileProblem);
  });
});
