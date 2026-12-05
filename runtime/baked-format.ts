// A baked frame's bytes (DP2): WeftCut's frame cache format (apps/desktop/native/src/motif_frame.rs, ADR 0078),
// ported from Rust. Straight-alpha RGBA rows cut into at most 8 bands, each its own zstd frame at level 1 with its
// content checksum, behind a header: "WCMFRM03", width and height (u32 LE), the band count and each band's length.
// Lossless, so a baked frame shows exactly the pixels it was made from; zstd-1 was the smallest at the speed of LZ4 in
// WeftCut's measurements and here (docs/decisions/studio.md#baked-frames). Pure: zstd comes in as functions (Node's
// zlib where frames are made, runtime/fzstd.js on the stage).
//
// WeftCut: The MIT License, Copyright (c) 2026 UncleChair.
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
// rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice
// and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS
// PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.

const MAGIC = [0x57, 0x43, 0x4d, 0x46, 0x52, 0x4d, 0x30, 0x33]; // WCMFRM03
const HEADER = 16;
const BANDS = 8;
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
/** Larger than any frame a preview shows (8K): a header that says more is not a frame. */
const MAX_SIDE = 8192;

/** An eighth of the rows, rounded up to a multiple of 4; a short frame has fewer bands. */
export const bandRows = (h: number) => Math.ceil(Math.ceil(h / BANDS) / 4) * 4;

/** Packs a frame's straight-alpha RGBA pixels, each band compressed by `zstd` (level 1, with its content checksum). */
export function packFrame(w: number, h: number, rgba: Uint8Array, zstd: (band: Uint8Array) => Uint8Array): Uint8Array {
  if (!(w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE) || rgba.length !== w * h * 4) throw new Error('baked frame: wrong size');
  const band = bandRows(h) * w * 4;
  const parts: Uint8Array[] = [];
  for (let at = 0; at < rgba.length; at += band) parts.push(zstd(rgba.subarray(at, Math.min(at + band, rgba.length))));
  const out = new Uint8Array(HEADER + 4 + 4 * parts.length + parts.reduce((s, p) => s + p.length, 0));
  const dv = new DataView(out.buffer);
  out.set(MAGIC, 0);
  dv.setUint32(8, w, true);
  dv.setUint32(12, h, true);
  dv.setUint32(HEADER, parts.length, true);
  let at = HEADER + 4 + 4 * parts.length;
  parts.forEach((p, i) => {
    dv.setUint32(HEADER + 4 + 4 * i, p.length, true);
    out.set(p, at);
    at += p.length;
  });
  return out;
}

/** The frame's size and its bands, checked: the magic, the band count for its height, every band a zstd frame that
 * carries its checksum (RFC 8878 Frame_Header_Descriptor bit 2), nothing after the last. Throws on anything else. */
export function readHeader(bytes: Uint8Array): { w: number; h: number; bands: Uint8Array[] } {
  if (bytes.length < HEADER + 4 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error('baked frame: not a frame');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const w = dv.getUint32(8, true),
    h = dv.getUint32(12, true),
    count = dv.getUint32(HEADER, true);
  if (!(w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE) || count !== Math.ceil(h / bandRows(h))) throw new Error('baked frame: bad header');
  let at = HEADER + 4 + 4 * count;
  const bands: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    if (HEADER + 8 + 4 * i > bytes.length) throw new Error('baked frame: bad header');
    const len = dv.getUint32(HEADER + 4 + 4 * i, true);
    const b = bytes.subarray(at, at + len);
    if (b.length !== len || len <= 4 || ZSTD_MAGIC.some((m, k) => b[k] !== m) || !(b[4] & 0x04)) throw new Error('baked frame: a band has no checksum');
    bands.push(b);
    at += len;
  }
  if (at !== bytes.length) throw new Error('baked frame: bad length');
  return { w, h, bands };
}

/** The frame's straight-alpha RGBA pixels, each band decompressed by `unzstd` into its place. */
export function unpackFrame(bytes: Uint8Array, unzstd: (band: Uint8Array, into: Uint8Array) => Uint8Array): { w: number; h: number; rgba: Uint8Array } {
  const { w, h, bands } = readHeader(bytes);
  const rgba = new Uint8Array(w * h * 4);
  const band = bandRows(h) * w * 4;
  bands.forEach((b, i) => {
    const into = rgba.subarray(i * band, Math.min((i + 1) * band, rgba.length));
    const got = unzstd(b, into);
    if (got.length !== into.length) throw new Error('baked frame: a band is the wrong size');
    if (got !== into) into.set(got);
  });
  return { w, h, rgba };
}
