// What the preview prepares first, and what it asks for once: the elements on screen around the playhead (and every
// element of a nested composition on screen then), whose clips start decoding while the fonts load; and the glyphs of
// each font, each asked for once per page, so loading a composition again after an edit asks for none it already has.
import { layerProps, layersOf, nestedTime } from '../core/core.ts';
import type { Compiled, CompiledLayer } from '../core/types.ts';

/** How far around the playhead, in seconds, the first frame's fonts and clips are loaded before it is drawn. */
export const AROUND = 2;
/** At most this many times sampled across a stretch to tell whether a nested composition shows in it. */
const SAMPLES = 120;

/**
 * The elements of `C` that can be on screen at any time from `t - span` to `t + span` (its own seconds): each one whose
 * window meets it, and of a nested composition, only if it shows then (not faded out, not past its end), with the
 * elements of the stretch of its own time it shows. Sampled, so a flash shorter than a sample can be left out: what
 * this leaves out still loads, only later.
 */
export function layersAround(C: Compiled, t: number, span = AROUND, theme: 'light' | 'dark' = 'light'): CompiledLayer[] {
  const out = new Set<CompiledLayer>();
  const visit = (c: Compiled, from: number, to: number, depth: number) => {
    for (const l of layersOf(c)) {
      // past its end it plays on under its group's transition out: a second more
      if (l.end + 1 < from || l.start > to) continue;
      const child = l.type === 'composition' ? c.nested?.[String(l.props.composition)] : undefined;
      if (!child || depth >= 8) {
        out.add(l);
        continue;
      }
      const a = Math.max(from, l.start),
        b = Math.min(to, l.end + 1);
      const step = Math.max(1 / c.meta.fps, (b - a) / SAMPLES);
      let lo = Infinity,
        hi = -Infinity;
      for (let at = a; at <= b + 1e-9; at += step) {
        const p = layerProps(l, at - l.start, c, theme);
        if (!(Number(p.opacity) > 0.001 && Number(p.scale) > 0.001)) continue;
        const ct = nestedTime(p, at - l.start, child);
        if (ct === null) continue;
        lo = Math.min(lo, ct);
        hi = Math.max(hi, ct);
      }
      if (lo > hi) continue;
      out.add(l);
      // a sample apart on either side, at the nested composition's own rate
      const k = step * (Number(l.props.rate) || 1);
      visit(child, lo - k, hi + k, depth + 1);
    }
  };
  visit(C, t - span, t + span, 0);
  return [...out];
}

/** The words a set of elements draws: their text and their component attributes (where a component's labels are). */
export const wordsOf = (layers: CompiledLayer[]) => layers.map((l) => String(l.props.text || '') + JSON.stringify(l.props.attrs || '')).join('');

/** The stage's font families by name, as a text element's `font` names them; any other name is a family of its own. */
export const FONTS: Record<string, string> = {
  sans: '',
  serif: "'Noto Serif', 'Noto Sans SC', serif",
  mono: "'JetBrains Mono', 'Noto Sans SC', monospace",
  // M3 Expressive's own face (runtime/m3e.css): a variable font, so fontWeight can move smoothly from 1 to 1000
  flex: "'Google Sans Flex Variable', 'Noto Sans SC', sans-serif",
};

/**
 * The glyphs a set of elements draws, in every face the stage may draw them in: the bundled ones in each weight they
 * come in, and each family the documents name that the stage does not bundle (a kept site's own). Asked as the stage
 * always asked (every face, the whole text, group after group, which is what WebKit is measured to scrub fastest
 * after), except that a face that already has every character of the text loaded is not asked again: a load again (an
 * edit, a tab back) asks for nothing it has.
 */
export function stageFonts(load: (face: string, text: string) => Promise<unknown>) {
  const have = new Map<string, Set<string>>();
  const has = (face: string, text: string) => {
    const s = have.get(face);
    if (!s) return false;
    for (const ch of text) if (!s.has(ch)) return false;
    return true;
  };
  const ask = (faces: string[], text: string, quiet = false) =>
    Promise.all(
      faces.map((face) =>
        has(face, text)
          ? null
          : load(face, text).then(
              // a face with nothing for these characters (yet: a kept site's stylesheet can come with a later document)
              // is asked again next time
              (got) => {
                if (!Array.isArray(got) || !got.length) return;
                const s = have.get(face) ?? new Set<string>();
                for (const ch of text) s.add(ch);
                have.set(face, s);
              },
              (e) => {
                if (!quiet) throw e;
              },
            ),
      ),
    );
  return async (docs: Compiled[], layers: CompiledLayer[]) => {
    const families = [...new Set(docs.flatMap((c) => layersOf(c).map((l) => String(l.props.font || 'sans'))))].filter((f) => !(f in FONTS));
    const text = wordsOf(layers);
    await ask(
      ['400', '500', '600', '700', '800'].flatMap((w) => [`${w} 40px Roboto`, `${w} 40px "Noto Sans SC"`, `${w} 40px "Google Sans Flex Variable"`]),
      text,
    );
    await ask(
      ['400', '500'].flatMap((w) => [`${w} 40px "Noto Serif"`, `${w} 40px "JetBrains Mono"`]),
      text,
    );
    await ask(
      families.flatMap((f) => ['400', '700'].map((w) => `${w} 40px "${f}"`)),
      text,
      true,
    );
  };
}
