// Design lint, style/concentric: nested corners share one centre. A box with rounded corners and even padding holds
// rounded children whose corners are its own less that padding (inner radius = outer radius - padding), as the
// palette's sheet (--radius-xl 28 = the field's --radius-lg 16 + its --space-4 12). A child rounder or squarer than
// that leaves a wedge or a sliver between the two curves. Fully round children (pills, dots) are left alone, and so
// is a box with no padding all round (p-…, or px-… and py-… alike), or with more than 12 px of it, where the curves no
// longer sit side by side. A wrapper with no corner, padding or margin (a section's column) is looked through.
import fs from 'node:fs';
import path from 'node:path';

const THEME = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'studio', 'theme.json'), 'utf8')) as {
  cssVars: { theme: Record<string, string> };
};
const tokens = THEME.cssVars.theme;
const px = (name: string) => {
  const v = tokens[name];
  return v && /^\d+(\.\d+)?px$/.test(v) ? parseFloat(v) : null;
};
/** Components that draw a rounded box of their own, by the corner they draw. */
const COMPONENT_RADIUS: Record<string, (tag: string) => string> = {
  TextField: (tag) => (/\blarge\b/.test(tag) ? 'radius-lg' : 'radius'),
};

/** Padding up to this close puts the two curves side by side, where a mismatch shows; a roomier box (a dialog's 20 px)
 * leaves its children's corners clear of its own. */
const NEAR = 12;

export type Corner = { line: number; message: string; fix: string };

const radiusOf = (cls: string) => cls.match(/(?:^|\s)rounded-\(--(radius(?:-[a-z-]+)?)\)(?=\s|$)/)?.[1] ?? null;
const paddingOf = (cls: string) => {
  const all = cls.match(/(?:^|\s)p-\(--(space-\d+)\)(?=\s|$)/)?.[1];
  if (all) return all;
  const x = cls.match(/(?:^|\s)px-\(--(space-\d+)\)(?=\s|$)/)?.[1];
  const y = cls.match(/(?:^|\s)py-\(--(space-\d+)\)(?=\s|$)/)?.[1];
  return x && x === y ? x : null;
};
/** The class an opening tag sets, when it is a plain string or a template's fixed text. */
const classOf = (tag: string) =>
  tag
    .match(/\bclass=(?:"([^"]*)"|\{`([^`]*)`\})/)
    ?.slice(1)
    .find((x) => x !== undefined) ?? '';

/** A JSX element's opening tag from its `<`: up to the first `>` outside its `{ }` attribute values. */
function openingTag(code: string, start: number): string {
  let depth = 0;
  for (let i = start; i < code.length; i++) {
    const c = code[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return code.slice(start, i + 1);
  }
  return code.slice(start);
}

/** Every JSX tag in order: its name, where it starts and ends, whether it closes or closes itself. */
function tags(code: string) {
  const out: { name: string; start: number; end: number; closing: boolean; self: boolean }[] = [];
  for (const m of code.matchAll(/<(\/?)([A-Za-z][\w.]*)?(?=[\s>/])/g)) {
    const closing = m[1] === '/';
    let depth = 0;
    let end = code.length;
    for (let i = m.index; i < code.length; i++) {
      const c = code[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) {
        end = i + 1;
        break;
      }
    }
    // a comparison (a < b) is not a tag: a tag's name is followed by its attributes or its end
    if (!m[2] && !closing && code[m.index + 1] !== '>') continue;
    out.push({ name: m[2] ?? '', start: m.index, end, closing, self: code[end - 2] === '/' });
  }
  return out;
}

/** The corner a component of this file draws: its first element's, when that element is rounded. */
function localRadius(code: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of code.matchAll(/\bfunction ([A-Z]\w*)\s*\(/g)) {
    const ret = code.slice(m.index).match(/\breturn\s*\(?\s*<[A-Za-z]/);
    const r = ret ? radiusOf(classOf(openingTag(code, m.index + ret.index! + ret[0].length - 2))) : null;
    if (r) out[m[1]!] = r;
  }
  return out;
}

export function checkConcentric(code: string): Corner[] {
  const out: Corner[] = [];
  const local = localRadius(code);
  const list = tags(code);
  // the open elements, fragments (no name) passing their children up to the element around them
  const stack: { name: string; outer: string | null; pad: string | null; inset: boolean }[] = [];
  // a wrapper with no corner, padding or margin of its own (a section's column) leaves its children where the box is
  const parent = () => [...stack].reverse().find((s) => s.name !== '' && (s.outer || s.inset));
  for (const t of list) {
    if (t.closing) {
      const k = stack.map((s) => s.name).lastIndexOf(t.name);
      if (k >= 0) stack.length = k;
      continue;
    }
    const tag = code.slice(t.start, t.end);
    const cls = classOf(tag);
    const radius = radiusOf(cls) ?? COMPONENT_RADIUS[t.name]?.(tag) ?? local[t.name] ?? null;
    const p = parent();
    if (p?.outer && p.pad && radius && radius !== 'radius-full') {
      const outer = px(p.outer);
      const pad = px(p.pad);
      const inner = px(radius);
      if (outer !== null && pad !== null && inner !== null && outer < 1000 && pad <= NEAR && inner !== outer - pad) {
        const fits = Object.keys(tokens).filter((n) => n.startsWith('radius') && px(n) === outer - pad);
        out.push({
          line: code.slice(0, t.start).split('\n').length,
          message: `${t.name || 'this element'} has --${radius} (${inner} px) inside --${p.outer} (${outer} px) with --${p.pad} (${pad} px) padding: the corners are not concentric`,
          fix: fits.length
            ? `Inner radius = outer - padding: use rounded-(--${fits[0]}) here, or change the box's corner or padding.`
            : `Inner radius = outer - padding = ${outer - pad} px, which no corner token has: change the box's padding (as the palette: --radius-xl, --space-4, children --radius-lg) or its corner.`,
        });
      }
    }
    if (!t.self)
      stack.push({ name: t.name, outer: radiusOf(cls), pad: paddingOf(cls), inset: /(?:^|\s)-?(?:p|m)[xytblrse]?-/.test(cls) || /\bstyle=/.test(tag) });
  }
  return out;
}

// ------------------------------------------------------------------ the ratchet
/** Corners that were off before the rule came, by file, in design/concentric.json: a file may keep that many and no
 * more, and `pnpm design` lowers the count as they are fixed, so they go one change at a time. */
export type KnownCorners = Record<string, number>;
export type CornerFinding = { rule: string; file: string; line?: number; message: string; fix: string };

export function checkCorners(files: { rel: string; text: string }[], known: KnownCorners): CornerFinding[] {
  const out: CornerFinding[] = [];
  for (const { rel, text } of files) {
    if (!rel.startsWith('studio/') || !rel.endsWith('.tsx')) continue;
    const found = checkConcentric(text);
    if (found.length > (known[rel] ?? 0))
      out.push(
        ...found.map((c) => ({
          rule: 'style/concentric',
          file: rel,
          line: c.line,
          message: known[rel] ? `${c.message} (this file may keep ${known[rel]} from before the rule, it has ${found.length})` : c.message,
          fix: c.fix,
        })),
      );
  }
  return out;
}

export function tightenCorners(files: { rel: string; text: string }[], known: KnownCorners): KnownCorners {
  const now = new Map(files.map((f) => [f.rel, checkConcentric(f.text).length]));
  return Object.fromEntries(
    Object.entries(known)
      .map(([rel, n]) => [rel, Math.min(n, now.get(rel) ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );
}
