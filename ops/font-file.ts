// A font file's own description, read from its tables (OpenType: TTF, OTF, and each face of a TTC collection): its
// family, its weight and whether it is italic, as @font-face describes a face, and whether its licence lets it travel
// with a project (OS/2 fsType). And one face of a collection written out as a font file of its own, since a
// stylesheet and the engine take one face a file. WOFF and WOFF2 are not read: a system's installed fonts are not in them.
import fs from 'node:fs';

export type FontFace = {
  /** the family a stylesheet names it by: the typographic family (name 16), else the family (name 1) */
  family: string;
  /** its style's own name (name 17, else 2): Regular, Bold Italic… */
  style: string;
  /** usWeightClass, 1–1000 */
  weight: number;
  italic: boolean;
  /** OS/2 fsType's embedding bits: 'installable' (0), 'restricted' (bit 1: may not be embedded at all), 'preview'
   * (bit 2), 'editable' (bit 3); a face marked restricted is not copied into a project */
  licence: 'installable' | 'restricted' | 'preview' | 'editable';
  /** the face's index in its file (0 unless a collection) */
  index: number;
};

type Table = { tag: string; checksum: number; offset: number; length: number };

/** The table directory of the face whose offset table is at `at`. */
function tables(b: Buffer, at: number): Map<string, Table> {
  const n = b.readUInt16BE(at + 4);
  const out = new Map<string, Table>();
  for (let k = 0; k < n; k++) {
    const e = at + 12 + 16 * k;
    out.set(b.toString('latin1', e, e + 4), {
      tag: b.toString('latin1', e, e + 4),
      checksum: b.readUInt32BE(e + 4),
      offset: b.readUInt32BE(e + 8),
      length: b.readUInt32BE(e + 12),
    });
  }
  return out;
}

/** Where each face's offset table starts: one for a font, each listed one for a collection (`ttcf`). */
function faceOffsets(b: Buffer): number[] {
  const tag = b.toString('latin1', 0, 4);
  if (tag === 'ttcf') return Array.from({ length: b.readUInt32BE(8) }, (_, k) => b.readUInt32BE(12 + 4 * k));
  if (tag === 'OTTO' || tag === 'true' || b.readUInt32BE(0) === 0x00010000) return [0];
  return [];
}

/** A name record's text: Windows Unicode (UTF-16BE), English first; else Macintosh Roman. */
function nameOf(b: Buffer, t: Table | undefined, id: number): string | undefined {
  if (!t) return undefined;
  const count = b.readUInt16BE(t.offset + 2);
  const strings = t.offset + b.readUInt16BE(t.offset + 4);
  let best: { rank: number; text: string } | undefined;
  for (let k = 0; k < count; k++) {
    const r = t.offset + 6 + 12 * k;
    const [platform, encoding, language, nameId, length, offset] = [0, 2, 4, 6, 8, 10].map((o) => b.readUInt16BE(r + o)) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (nameId !== id) continue;
    const raw = b.subarray(strings + offset, strings + offset + length);
    let rank: number, text: string;
    if (platform === 3 && (encoding === 1 || encoding === 10)) {
      rank = language === 0x409 ? 0 : 2;
      text = Buffer.from(raw).swap16().toString('utf16le');
    } else if (platform === 0) {
      rank = 1;
      text = Buffer.from(raw).swap16().toString('utf16le');
    } else if (platform === 1 && encoding === 0) {
      rank = language === 0 ? 3 : 4;
      text = raw.toString('latin1');
    } else continue;
    if (!best || rank < best.rank) best = { rank, text };
  }
  return best?.text.trim() || undefined;
}

/** The faces in a font file's bytes; none for what is not an OpenType font or collection. */
export function readFaces(b: Buffer): FontFace[] {
  const faces: FontFace[] = [];
  faceOffsets(b).forEach((at, index) => {
    try {
      const t = tables(b, at);
      const name = t.get('name');
      const family = nameOf(b, name, 16) ?? nameOf(b, name, 1);
      if (!family) return;
      const style = nameOf(b, name, 17) ?? nameOf(b, name, 2) ?? 'Regular';
      const os2 = t.get('OS/2');
      const weight = os2 ? b.readUInt16BE(os2.offset + 4) : /bold/i.test(style) ? 700 : 400;
      const fsType = os2 ? b.readUInt16BE(os2.offset + 8) : 0;
      const italic = os2 ? (b.readUInt16BE(os2.offset + 62) & 1) === 1 : /italic|oblique/i.test(style);
      // the least restrictive bit set wins (OpenType: bits 1–3 are exclusive; a font setting more than one is read so)
      const licence = fsType & 8 ? 'editable' : fsType & 4 ? 'preview' : fsType & 2 ? 'restricted' : 'installable';
      faces.push({ family, style, weight, italic, licence, index });
    } catch {
      // a damaged face says nothing
    }
  });
  return faces;
}

/** The faces of the font file at `file`. */
export const readFontFile = (file: string): FontFace[] => {
  try {
    return readFaces(fs.readFileSync(file));
  } catch {
    return [];
  }
};

/** Face `index` of a font file's bytes as a font file of its own: a collection's face with only its own tables (which
 * it may share with other faces in the collection), each copied once, 4-byte aligned; a single font as it is. */
export function faceFile(b: Buffer, index: number): Buffer {
  if (b.toString('latin1', 0, 4) !== 'ttcf') return b;
  const at = faceOffsets(b)[index];
  if (at === undefined) throw new Error(`no face ${index} in this collection`);
  const t = [...tables(b, at).values()].sort((x, y) => (x.tag < y.tag ? -1 : 1));
  const head = 12 + 16 * t.length;
  const pad = (n: number) => (n + 3) & ~3;
  let size = head;
  for (const x of t) size += pad(x.length);
  const out = Buffer.alloc(size);
  b.copy(out, 0, at, at + 12);
  out.writeUInt16BE(t.length, 4);
  let p = head;
  t.forEach((x, k) => {
    const e = 12 + 16 * k;
    out.write(x.tag, e, 'latin1');
    out.writeUInt32BE(x.checksum, e + 4);
    out.writeUInt32BE(p, e + 8);
    out.writeUInt32BE(x.length, e + 12);
    b.copy(out, p, x.offset, x.offset + x.length);
    p += pad(x.length);
  });
  return out;
}
