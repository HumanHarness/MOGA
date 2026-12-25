// Camera recording metadata for import_file and link_reference. Read headers only. A display
// tag, camera model, file name or an embedded viewing LUT cannot identify the recording curve.
import fs from 'node:fs';
import path from 'node:path';
import { INTERPRETATIONS } from '../core/colour-interpretations.ts';

type Read = (at: number, n: number) => Buffer;
const MAX_XML = 512 * 1024;

function fromFile<T>(file: string, use: (read: Read, size: number) => T): T | undefined {
  try {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile()) return;
    const fd = fs.openSync(file, 'r');
    try {
      return use((at, n) => {
        const data = Buffer.alloc(n);
        return data.subarray(0, fs.readSync(fd, data, 0, n, at));
      }, stat.size);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Unreadable optional metadata must not prevent importing the footage.
    return;
  }
}

// MXF Picture Essence Descriptor, 3210 TransferCharacteristic and 3219 ColorPrimaries.
// ARRI MXF ProRes metadata specification, table 2. FUJIFILM GFX ETERNA white paper, p.22. Sony's by its recordings.
function mxf(b: Buffer): string | undefined {
  const partition = '060e2b34020501010d0102010102';
  if (b.toString('hex', 0, 14) !== partition) return;
  const results = new Set<string>();
  for (let at = 0; at + 17 <= b.length;) {
    const key = b.toString('hex', at, at + 16);
    if (!key.startsWith('060e2b34')) return;
    if (key.startsWith('060e2b34020501010d0102010103') || key.startsWith('060e2b34010201')) break;
    at += 16;
    let n = b[at++]!;
    if (n >= 128) {
      const bytes = n - 128;
      if (!bytes || bytes > 6 || at + bytes > b.length) return;
      n = b.readUIntBE(at, bytes);
      at += bytes;
    }
    const end = at + n;
    // ARRI can pad the header with a KLV Fill item of many MB. Its payload need not fit
    // our read window. A descriptor itself must be complete before we accept its labels.
    if (key.startsWith('060e2b34025301010d0101010101')) {
      if (end > b.length) return;
      let gamma: string | undefined, gamut: string | undefined;
      while (at < end) {
        if (at + 4 > end) return;
        const tag = b.readUInt16BE(at),
          length = b.readUInt16BE(at + 2);
        at += 4;
        if (at + length > end) return;
        if (tag === 0x3210 || tag === 0x3219) {
          if (length !== 16) return;
          // The registry version in byte eight can change without changing the label.
          if (b.toString('hex', at, at + 7) !== '060e2b34040101') return;
          const ul = b.toString('hex', at + 8, at + 16);
          if (tag === 0x3210) {
            if (gamma) return;
            gamma = ul;
          } else {
            if (gamut) return;
            gamut = ul;
          }
        }
        at += length;
      }
      if (gamma) {
        const colour = descriptor(gamma, gamut);
        if (!colour) return;
        results.add(colour);
      }
    }
    at = end;
  }
  return results.size === 1 ? [...results][0] : undefined;
}

function descriptor(gamma: string, gamut?: string) {
  const arri = '0e1704010301';
  const fuji = '0e240101';
  // Sony's own labels, as its cinema cameras write them (MediaInfo File_Mxf.cpp, Mxf_TransferCharacteristic_Sony_6 and
  // Mxf_ColorPrimaries): S-Log3 has one label for each gamut.
  const sonyGamma = '0e0604010101',
    sonyGamut = '0e0604010103';
  if (gamma === sonyGamma + '0604' && gamut === sonyGamut + '0104') return 'slog3-sgamut3';
  if (gamma === sonyGamma + '0604' && gamut === sonyGamut + '0105') return 'slog3-sgamut3cine';
  if (gamma === sonyGamma + '0605' && (!gamut || gamut === sonyGamut + '0105')) return 'slog3-sgamut3cine';
  if (gamma === arri + '0201' && (!gamut || gamut === arri + '0301')) return 'logc3-awg3';
  // ARRI's newer transfer and primaries labels (MediaInfo File_Mxf.cpp, Arri::ClipLabels).
  if (gamma === '0e17010204010000' && (!gamut || gamut === '0e17010203010000')) return 'logc3-awg3';
  if (gamma === '0e17010204020000' && (!gamut || gamut === '0e17010203020000')) return 'logc4-awg4';
  if (gamma === fuji + '01000000' && gamut === fuji + '03000000') return 'flog-fgamut';
  if (gamma === fuji + '01010000') {
    if (gamut === fuji + '03000000') return 'flog2-fgamut';
    if (gamut === fuji + '03010000') return 'flog2c-fgamutc';
  }
}

function sony(xml: string): string | undefined {
  const clean = xml.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!/^(?:<\?xml[^>]*>\s*)?<NonRealTimeMeta\b[^>]*>/.test(clean) || !clean.endsWith('</NonRealTimeMeta>') || clean.includes('<!')) return;
  const groups = [...clean.matchAll(/<Group\s+name=["']CameraUnitMetadataSet["']\s*>([\s\S]*?)<\/Group>/g)];
  if (groups.length !== 1) return;
  const fields = new Map<string, string>();
  for (const [item] of groups[0]![1]!.matchAll(/<Item\s+[^<>]*\/>/g)) {
    const name = /\sname=["']([^"']+)["']/.exec(item)?.[1];
    const value = /\svalue=["']([^"']+)["']/.exec(item)?.[1];
    if (name !== 'CaptureGammaEquation' && name !== 'CaptureColorPrimaries') continue;
    if (!value || fields.has(name)) return;
    fields.set(name, value.toLowerCase());
  }
  const gamma = fields.get('CaptureGammaEquation'),
    gamut = fields.get('CaptureColorPrimaries');
  if (gamma === 's-log3' && gamut === 's-gamut3') return 'slog3-sgamut3';
  if ((gamma === 's-log3-cine' || gamma === 's-log3') && gamut === 's-gamut3-cine') return 'slog3-sgamut3cine';
}

// Skip mdat by its declared length even if the recording is many GB long. Only descend into
// metadata containers. A string in a video packet or a subtitle is not camera metadata.
function embedded(read: Read, size: number): string | undefined {
  let budget = 512;
  function boxes(at: number, end: number, depth: number): string | undefined {
    while (at + 8 <= end && depth <= 5 && budget-- > 0) {
      const header = read(at, Math.min(16, end - at));
      const type = header.toString('ascii', 4, 8);
      const length = header.readUInt32BE(0);
      const next = length === 0 ? end : at + (length === 1 ? Number(header.readBigUInt64BE(8)) : length);
      const body = at + (length === 1 ? 16 : 8);
      if (next < body || next > end) return;
      if (type === 'xml ' && next - body > 4 && next - body <= MAX_XML) {
        const xml = read(body + 4, next - body - 4)
          .toString('utf8')
          .replace(/\0+$/, '');
        if (xml.includes('<NonRealTimeMeta')) return xml;
      }
      if (type === 'moov' || type === 'udta' || type === 'meta' || type === 'uuid') {
        const skip = type === 'meta' ? 4 : type === 'uuid' ? 16 : 0;
        if (type !== 'uuid' || (next - body >= 16 && read(body, 16).toString('hex') === '55534d5421d24fcebb88695cfac9c740')) {
          const xml = boxes(body + skip, next, depth + 1);
          if (xml) return xml;
        }
      }
      at = next;
    }
  }
  return boxes(0, size, 0);
}

/** Sony's NonRealTimeMeta of a camera MP4/MOV/M4V: in the file, or beside the original it was copied from. */
function sonyXml(file: string, original?: string): string | undefined {
  if (!/\.(mp4|mov|m4v)$/i.test(file)) return;
  const xml = fromFile(file, embedded);
  if (xml) return xml;
  if (!original || !/\.(mp4|mov|m4v)$/i.test(original)) return;
  const stem = original.slice(0, -path.extname(original).length);
  for (const suffix of ['M01.XML', 'M01.xml', 'm01.xml']) {
    const sidecar = fromFile(stem + suffix, (read, n) => (n <= MAX_XML ? read(0, n).toString('utf8') : undefined));
    if (sidecar !== undefined) return sidecar;
  }
}

export function recordedColour(file: string, original?: string): string | undefined {
  if (/\.mxf$/i.test(file)) return fromFile(file, (read, n) => mxf(read(0, Math.min(n, 2 * 1024 * 1024))));
  const xml = sonyXml(file, original);
  return xml === undefined ? undefined : sony(xml);
}

// QuickTime's make: the user data's ©mak text (Panasonic, Canon, Fujifilm, ffmpeg's `make`) or the metadata item keyed
// com.apple.quicktime.make (an iPhone, DJI). QuickTime File Format, "User data atoms" and "Metadata item keys atom".
function quicktimeMake(read: Read, size: number): string | undefined {
  let budget = 512;
  let keys: string[] = [];
  function boxes(at: number, end: number, depth: number): string | undefined {
    while (at + 8 <= end && depth <= 5 && budget-- > 0) {
      const header = read(at, Math.min(16, end - at));
      const type = header.toString('latin1', 4, 8);
      const length = header.readUInt32BE(0);
      const next = length === 0 ? end : at + (length === 1 ? Number(header.readBigUInt64BE(8)) : length);
      const body = at + (length === 1 ? 16 : 8);
      if (next < body || next > end) return;
      const small = next - body <= 4096;
      if (type === '\xa9mak' && small && next - body > 4) {
        const b = read(body, next - body);
        const n = b.readUInt16BE(0);
        if (4 + n <= b.length) return b.toString('utf8', 4, 4 + n);
      }
      if (type === 'keys' && small && next - body >= 8) {
        const b = read(body, next - body);
        keys = [];
        for (let k = 8; k + 8 <= b.length;) {
          const n = b.readUInt32BE(k);
          if (n < 8 || k + n > b.length) break;
          keys.push(b.toString('utf8', k + 8, k + n));
          k += n;
        }
      }
      // an item of the metadata list is named by its key's place in keys, from 1
      if (depth >= 2 && small && keys[header.readUInt32BE(4) - 1] === 'com.apple.quicktime.make') {
        const b = read(body, next - body);
        if (b.length >= 16 && b.toString('latin1', 4, 8) === 'data') return b.toString('utf8', 16, Math.min(b.length, b.readUInt32BE(0)));
      }
      if (type === 'moov' || type === 'udta' || type === 'meta' || type === 'ilst') {
        // a QuickTime meta holds its boxes straight away; an ISO one has a version and flags first
        const skip = type === 'meta' && read(body + 4, 4).toString('latin1') !== 'hdlr' ? 4 : 0;
        const found = boxes(body + skip, next, depth + 1);
        if (found) return found;
      }
      at = next;
    }
  }
  return boxes(0, size, 0);
}

/** The camera's maker, one of the colour interpretations' makers (core/colour-interpretations.json), when the file
 * names it: QuickTime's make, or Sony's NonRealTimeMeta. It only orders the curves a person is offered for a clip that
 * looks like Log (colour_hint): a maker's cameras record more than one curve, and its files any curve once graded. */
export function cameraMaker(file: string, original?: string): string | undefined {
  const xml = sonyXml(file, original);
  const named =
    (xml && /<Device\s[^>]*manufacturer=["']([^"']+)["']/.exec(xml)?.[1]) || (/\.(mp4|mov|m4v)$/i.test(file) ? fromFile(file, quicktimeMake) : undefined);
  if (!named) return;
  const word = named.trim().toLowerCase();
  return [...new Set(INTERPRETATIONS.map((i) => i.maker))].find((m) => word.startsWith(m.toLowerCase()));
}
