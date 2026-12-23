// One frame of a composition written as a picture file: PNG, JPEG or WebP, the composition's background kept or left
// out (transparent). How a one-frame composition, laid out as a picture, goes out, and the Studio's Export dialog's
// 图片 (studio/features/export-frame.tsx). The frame is drawn as `still` draws it (a TSX composition by the engine,
// with `ground: false` when it is transparent; a JSON one in the stage, pinned without its ground), then encoded here,
// so the desktop, the CLI and the web version write the same file.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { rpcOperation } from '../operation.ts';
import { tsxTarget } from '../tsx-target.ts';
import { encodeJpeg } from '../jpeg.ts';
import { encodeWebp } from '../webp.ts';
import { shrink } from '../thumb.ts';
import { rel, target, toFrame } from './inputs.ts';
import { deliveryFor, viewAnswer } from '../colour-views.ts';
import { NO_VIEW } from '../../core/project-colour.ts';

type Format = 'png' | 'jpeg' | 'webp';
const EXT: Record<Format, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };
const EXTS: Record<Format, string[]> = { png: ['.png'], jpeg: ['.jpg', '.jpeg'], webp: ['.webp'] };

/** RGBA (straight alpha) over black, alpha dropped: what a JPEG shows of a transparent frame, as an MP4 shows it. */
function flatten(data: Uint8Array | Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    for (let c = 0; c < 3; c++) out[i + c] = a === 255 ? data[i + c]! : Math.round((data[i + c]! * a) / 255);
    out[i + 3] = 255;
  }
  return out;
}

/** Whether any pixel is less than opaque. */
const seeThrough = (data: Uint8Array | Uint8ClampedArray) => {
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
  return false;
};

export const EXPORT_FRAME = rpcOperation('export_frame', {
  writes: true,
  idempotent: true,
  fr: 'FR4',
  description:
    'Write one frame of a composition as a picture file: png (lossless), jpeg or webp. A picture laid out in MOGA (a title picture for a video platform, a poster) is a one-frame composition (new_composition duration "1f") exported this way. t picks the frame (default the first; seconds, "75f" or "4b", snapped to a whole frame at any frame rate, 29.97 and 23.976 included). transparent=true leaves out the composition\'s background and keeps the alpha channel (png or webp; jpeg has none); a composition whose background is "transparent" keeps its alpha in png and webp on its own, and shows black there in a jpeg. scale below 1 writes fewer pixels (0.5: 960×540 for 1080p). out names the file (default out/frames/<composition>-f<frame>.<ext>). view picks the OpenColorIO display and view it is written through (default: the project\'s delivery view; "monitor" matches this computer\'s preview; "none" MOGA\'s own output); a picture is SDR, so a view for HDR is refused. For a look at frames while working use still.',
  positional: ['composition', 't'],
  run: async (ctx, i) => {
    const format: Format = i.format ?? 'png';
    if (i.transparent && format === 'jpeg') throw new Error('a JPEG keeps no transparency: use format png or webp');
    if (i.out && !EXTS[format].includes(path.extname(i.out).toLowerCase()))
      throw new Error(`a ${format} picture is a ${EXTS[format].join(' or ')} file: name out <name>${EXTS[format][0]}`);
    const tsx = !!tsxTarget(ctx.project.dir, { composition: i.composition });
    if (tsx && i.lang) throw new Error('a TSX composition is drawn in the language it is written in: leave out lang');
    // a picture is 8-bit SDR: a view for HDR is refused here, before anything is drawn
    const view = await deliveryFor(ctx.project, i.view, 'sdr');
    if (view && !tsx) throw new Error(NO_VIEW);
    const frame = toFrame(ctx, i, i.t ?? 0);
    const name = path.basename(i.composition, '.tsx');
    const ext = EXT[format];
    const out = path.resolve(
      ctx.project.dir,
      i.out || path.join(ctx.outDir, 'frames', `${name}-f${frame}${i.lang ? '-' + i.lang : ''}${i.theme ? '-' + i.theme : ''}.${ext}`),
    );
    // a JSON composition without its ground is a changed copy: a pin of its own, let go of once drawn
    const pin = !tsx && i.transparent ? ctx.project.pin(i.composition, i.lang, { transparent: true }) : null;
    fs.mkdirSync(path.join(ctx.outDir, 'tmp'), { recursive: true });
    const tmp = fs.mkdtempSync(path.join(ctx.outDir, 'tmp', 'frame-'));
    try {
      const [drawn] = await ctx.renderer.stills(pin ? { composition: pin } : target(i), [frame], {
        theme: i.theme,
        outDir: tmp,
        // the stage draws at the size asked; the web version's stills are half size unless told
        scale: 1,
        ...(tsx && i.transparent ? { transparent: true } : {}),
        ...(view ? { view } : {}),
      });
      if (!drawn) throw new Error(`frame ${frame} was not drawn`);
      const full = PNG.sync.read(fs.readFileSync(drawn.file));
      const k = i.scale ?? 1;
      const w = Math.max(1, Math.round(full.width * k));
      const p = k < 1 && w < full.width ? shrink(full, w) : full;
      const alpha = format !== 'jpeg' && seeThrough(p.data);
      const q = i.quality ?? 92;
      const bytes =
        format === 'jpeg'
          ? await encodeJpeg(flatten(p.data), p.width, p.height, q)
          : format === 'webp'
            ? await encodeWebp(new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.length), p.width, p.height, q)
            : pngOf(p, alpha);
      // written beside its name and moved there once whole, so a reader never sees half a picture
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const partial = path.join(path.dirname(out), `.${path.basename(out)}.${process.pid}.partial`);
      try {
        fs.writeFileSync(partial, bytes);
        fs.renameSync(partial, out);
      } finally {
        fs.rmSync(partial, { force: true });
      }
      return {
        out: i.absolute_out ? out : rel(ctx, out),
        format,
        frame,
        t: +drawn.t.toFixed(3),
        width: p.width,
        height: p.height,
        bytes: bytes.length,
        alpha,
        ...(drawn.missing ? { missing: drawn.missing } : {}),
        ...(drawn.unsupportedGlyphs ? { unsupportedGlyphs: drawn.unsupportedGlyphs } : {}),
        ...(drawn.noGlyph ? { noGlyph: drawn.noGlyph } : {}),
        ...(view ? { view: viewAnswer(view) } : {}),
      };
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      if (pin) ctx.project.unpin(pin);
    }
  },
});

/** A PNG of the pixels: RGBA when any is see-through, else RGB, a quarter smaller. */
function pngOf(p: { width: number; height: number; data: Uint8Array | Uint8ClampedArray }, alpha: boolean): Buffer {
  const png = new PNG({ width: p.width, height: p.height, colorType: alpha ? 6 : 2, inputColorType: 6, inputHasAlpha: true });
  png.data = Buffer.from(p.data.buffer, p.data.byteOffset, p.data.length);
  return PNG.sync.write(png, { colorType: alpha ? 6 : 2, inputColorType: 6, inputHasAlpha: true });
}
