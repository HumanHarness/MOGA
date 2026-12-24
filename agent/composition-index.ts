// The composition index (DP8): what a chat's message carries of the composition the person is on, and the lists a
// request picks from, so the agent need not read the whole document or ask.
import { MEDIA_REF } from '../ops/media-ids.ts';
import type { Project } from '../ops/project.ts';
import { notesOf } from '../ops/feedback.ts';
import { describedLine, descriptionOf, readDescriptions } from '../ops/descriptions.ts';
import { docLayers, flattenTokens, isGroup, layersOf, migrate, toFrames } from '../core/core.ts';
import type { Layer, Time } from '../core/types.ts';
import { tsxSource, tsxSummary } from '../ops/tsx-list.ts';
import { denseTree, overview } from './tsx-read.ts';
import { labelOf, POINT_STYLE } from './tsx-pointed.ts';
import { tsxElements, tsxWhere } from '../ops/tsx-where.ts';

/** How much of a TSX composition's source its index carries; past it, read gives the rest. */
export const TSX_SHOWN = 12_000;

/** How many of a TSX composition's lines its index carries whole: 0 when it is not TSX, or when a POINT_STYLE that
 * repeats them (dedupe off) has what points into it give its lines anyway (agent/tsx-pointed.ts). */
export function tsxShownLines(project: Project, name: string, pointed = false): number {
  const src = tsxSource(project, name);
  if (src === null || !POINT_STYLE.dedupe || indexFor(pointed) !== 'whole' || denseTree(src)) return 0;
  return src.length <= TSX_SHOWN ? src.split('\n').length : src.slice(0, TSX_SHOWN).split('\n').length - 1;
}

/** A TSX composition's elements one line each, indented as they nest: its id or path, its tag and label, the
 * lines that write it and its stretch; read and the lines give the rest. */
function tsxOutline(project: Project, name: string): string {
  try {
    const w = tsxWhere(project, name)!;
    return tsxElements(w)
      .map(
        (e) =>
          `${'  '.repeat(e.ref.split('/').length - 1)}${e.name} ${e.tag}${labelOf(w, e) ? ` "${labelOf(w, e)}"` : ''} ${e.in ? `${e.in.file}:` : ''}${e.to > e.from ? `${e.from}-${e.to}` : e.from} ${e.start}–${e.end}s`,
      )
      .join('\n');
  } catch (err) {
    return `(does not read: ${(err as Error).message})`;
  }
}

/** A TSX composition as it is now: its format, then its source, which is short enough to be its own index. */
/** What <composition-now> carries of a TSX composition for a message: auto gives the source when the message points at
 * nothing (a film from scratch, an edit said in words) and only the format when it quotes or mentions something. */
export const indexFor = (pointed: boolean): 'whole' | 'outline' | 'none' => (POINT_STYLE.index === 'auto' ? (pointed ? 'none' : 'whole') : POINT_STYLE.index);

/** A TSX composition's source as the prompt carries it: whole, or cut at TSX_SHOWN with how to read the rest. */
export function tsxShownSource(name: string, src: string): string {
  const tree = denseTree(src);
  if (tree) return overview(src, {}, TSX_SHOWN, tree);
  return src.length > TSX_SHOWN ? `${src.slice(0, TSX_SHOWN)}\n… (cut: read compositions/${name}.tsx by line or element)` : src.trimEnd();
}

/** An @-mentioned TSX composition: its header and, when the person pointed at it (not the one they are on, which
 * comes as composition-now), its source, as an open tab's comes (POINT_STYLE.mention). null when it is not TSX. */
export function tsxMention(project: Project, name: string, tag: string, pointed: boolean): string | null {
  const src = tsxSource(project, name);
  if (src === null) return null;
  const s = tsxSummary(project, name);
  const head = `<${tag} kind="composition" name="${name}" file="compositions/${name}.tsx" title="${s.title.replace(/"/g, "'")}" size="${s.width}x${s.height}" duration="${s.duration}" elements="${s.elements}" open-notes="${s.openNotes}"`;
  return pointed && POINT_STYLE.mention === 'source' ? `${head}>\n${tsxShownSource(name, src)}\n</${tag}>` : `${head}/>`;
}

function tsxNow(project: Project, name: string, src: string, pointed: boolean): string {
  const index = indexFor(pointed);
  const s = tsxSummary(project, name);
  const head = `<composition-now name="${name}" format="tsx" file="compositions/${name}.tsx" size="${s.width}x${s.height}" fps="${s.fps}" duration="${s.duration}" lines="${src.split('\n').length}"${s.openNotes ? ` open-feedback="${s.openNotes}"` : ''}`;
  if (index === 'none') return `${head}/>`;
  if (index === 'outline') return [`${head} outline="each element: id, label, lines, time">`, tsxOutline(project, name), '</composition-now>'].join('\n');
  return [`${head}>`, tsxShownSource(name, src), '</composition-now>'].join('\n');
}

/** Whether a message quotes or mentions something beyond the composition the person is on (indexFor). */
export const isPointed = (m: { quotes?: unknown[]; refs?: { focus?: boolean }[] }) => !!(m.quotes?.length || m.refs?.some((r) => !r.focus));

/** What every message on a composition carries by itself: the composition as it is now and, for an engine told nothing of
 * them beforehand (`lists`), the presets and colour roles to pick from. */
export const alwaysPart = (project: Project, name: string, pointed: boolean, lists: boolean) =>
  compositionNow(project, name, pointed) + (lists ? '\n' + pickLists(project) : '');

/** The composition the person is on, as it is at this message: an index, not the document. Each nested
 * composition with its time and transition, and each element on one line (id, what it uses, its JSON Patch path, its text, its own props
 * in brief, motion presets, keyed props, open feedback); then the assets they use and the values of the tokens they
 * name. A pointed layer comes in full with its tag; the file holds every part in full. */
export function compositionNow(project: Project, name: string, pointed = false): string {
  const tsx = tsxSource(project, name);
  if (tsx !== null) return tsxNow(project, name, tsx, pointed);
  try {
    const doc = migrate(project.get('compositions', name));
    const fps = doc.meta?.fps ?? 30;
    const sec = (v: Time) => +(toFrames(v, fps, doc.meta?.bpm) / fps).toFixed(3);
    // feedback on each layer (or scene): all of it, since a resolved note keeps the fixes the person accepted
    const said = new Map<string, { all: number; open: number }>();
    for (const n of notesOf(project, name))
      for (const k of new Set(n.layers?.length ? n.layers : [n.layer ?? ''])) {
        const c = said.get(k) ?? { all: 0, open: 0 };
        said.set(k, { all: c.all + 1, open: c.open + (n.status === 'open' ? 1 : 0) });
      }
    const feedback = (k: string) => {
      const c = said.get(k);
      return c ? ` feedback:${c.all}${c.open ? ` (${c.open} open)` : ''}` : '';
    };
    const brief = (v: unknown, max: number) => {
      const j = JSON.stringify(v);
      return j.length > max ? j.slice(0, max) + '…' : j;
    };
    const m = doc.meta ?? {};
    const lines = [
      `<composition-now name="${name}" size="${m.width}x${m.height}" fps="${fps}"${m.theme ? ` theme="${m.theme}"` : ''}${m.seed ? ` seed="${m.seed}"` : ''}${m.background ? ` background="${m.background}"` : ''}${doc.sequence ? ' sequence="true"' : ''}>`,
    ];
    // a tree, as an editor's timeline shows it: each element on one line with when it shows on this composition's
    // clock, a nested composition with the elements it holds under it, each level front to back (the first line is on
    // top, unlike the array, where the last is drawn on top; the path is its place in the array)
    lines.push(
      "  (front to back: the first line of each level is drawn on top; times in seconds on this composition's clock; x and y place the element's anchor in its parent; anchorX and anchorY are local pixels, centered by default)",
    );
    const span = new Map<string, string>();
    try {
      const c = project.compiled({ composition: name });
      const fix = (v: number) => +v.toFixed(3);
      for (const g of c.groups) if (g.id) span.set(g.id, `${fix(g.start)}–${fix(g.end)}s`);
      for (const l of layersOf(c)) span.set(l.id, `${fix(l.start)}–${fix(l.end)}s`);
    } catch {
      // a composition that does not compile still gets its index, with the times it states
    }
    // a code element's or component's tuned values with their keyframes, as moment=value, so a keyframe a person set in
    // the Studio's params (set_param) shows in what changed since the agent's last turn: angle 0s=50,1s=100,2s=180
    const tuned = (l: Layer) => {
      const out: string[] = [];
      for (const [k, v] of Object.entries(l.props ?? {}))
        if (/^(param|attr):/.test(k) && !(l.anim ?? []).some((g) => g.prop === k)) out.push(`${k.slice(k.indexOf(':') + 1)}=${brief(v, 40)}`);
      const props = [...new Set((l.anim ?? []).map((g) => g.prop).filter((k) => /^(param|attr):/.test(k)))];
      for (const k of props) {
        const stops: string[] = [];
        for (const g of (l.anim ?? []).filter((x) => x.prop === k).sort((a, b) => sec(a.at ?? 0) - sec(b.at ?? 0))) {
          const at = sec(g.at ?? 0);
          if (g.from !== undefined && !stops.at(-1)?.startsWith(`${at}s=`)) stops.push(`${at}s=${brief(g.from, 24)}`);
          if (g.dur) stops.push(`${+(at + g.dur).toFixed(3)}s=${brief(g.to, 24)}`);
          else if (g.from === undefined || JSON.stringify(g.from) !== JSON.stringify(g.to)) stops.push(`${at}s→${brief(g.to, 24)}`);
        }
        out.push(`${k.slice(k.indexOf(':') + 1)} ${stops.join(',')}`);
      }
      return out.length ? ` values:{${out.join('; ')}}` : '';
    };
    const walk = (els: Layer[], base: string, depth: number) =>
      [...els.entries()].reverse().forEach(([li, l]) => {
        const pad = '  '.repeat(depth + 1);
        const at = `${base}/${li}`;
        const stated = l.start !== undefined || l.end !== undefined ? `${sec(l.start ?? 0)}–${l.end !== undefined ? sec(l.end) : 'end'}s` : '';
        // in a sequence: how long a part lasts, or which part an element sits over (its times follow from these)
        const seq = `${l.dur !== undefined ? ` dur:${sec(l.dur)}s` : ''}${l.attach ? ` on:${l.attach.to}${l.attach.at !== undefined ? `+${sec(l.attach.at)}s` : ''}` : ''}${l.sequence ? ' sequence' : ''}`;
        const when = `${(span.get(l.id) ?? stated) ? ` ${span.get(l.id) ?? stated}` : ''}${seq}`;
        const keys = [...new Set((l.anim ?? []).map((k) => k.prop))];
        const keyed = keys.length ? ` keyed:${keys.join(',')}` : '';
        if (isGroup(l)) {
          const tr = l.transition as { type?: string; dur?: number } | undefined;
          lines.push(
            `${pad}${l.id} (composition) ${at}${when}${tr?.type ? ` in:${tr.type}${tr.dur ? ' ' + tr.dur + 's' : ''}` : ''}${l.background ? ` background=${l.background}` : ''}${l.props && Object.keys(l.props).length ? ' ' + brief(l.props, 160) : ''}${keyed}${feedback(l.id)}`,
          );
          walk(l.elements ?? [], `${at}/elements`, depth + 1);
          return;
        }
        const { text, ...props } = (l.props ?? {}) as Record<string, unknown>;
        lines.push(
          `${pad}${l.id} (${l.use ?? l.type ?? ''}) ${at}${when}` +
            (typeof text === 'string' ? ` "${text.slice(0, 40)}${text.length > 40 ? '…' : ''}"` : '') +
            (Object.keys(props).length ? ` ${brief(props, 160)}` : '') +
            (l.motion?.length ? ` motion:${l.motion.map((x) => `${(x as { use?: string }).use}@${(x as { at?: unknown }).at ?? 0}`).join(',')}` : '') +
            keyed +
            tuned(l) +
            feedback(l.id),
        );
      });
    walk(doc.elements ?? [], '/elements', 0);
    lines.push('</composition-now>');
    // the assets its layers use (what set_props merges over), and the values of the tokens all of it names
    const used = [
      ...new Set(
        docLayers(doc)
          .map(({ layer: l }) => l.use)
          .filter((u): u is string => typeof u === 'string'),
      ),
    ];
    const assets = used.flatMap((u) => {
      try {
        const a = project.get('assets', u) as { type?: string; props?: unknown; motion?: unknown };
        return [`${u} (${a.type ?? ''}): ${brief({ props: a.props, ...(a.motion ? { motion: a.motion } : {}) }, 300)}`];
      } catch {
        return [];
      }
    });
    if (assets.length) lines.push('<assets-used>', ...assets.slice(0, 30), '</assets-used>');
    // what the pictures, clips and sounds it uses show, as described once someone looked: no look needed to know
    const described = readDescriptions(project);
    const srcs = [
      ...new Set(
        docLayers(doc)
          .map(({ layer: l }) => (l.props as { src?: unknown } | undefined)?.src)
          .filter((x): x is string => typeof x === 'string' && (/^\/?media\//.test(x) || MEDIA_REF.test(x))),
      ),
    ];
    const media = srcs.map((src) => {
      const d = descriptionOf(project, src, described);
      return `${src}: ${d ? describedLine(d) : 'not described yet'}`;
    });
    if (media.length) lines.push('<media-used>', ...media.slice(0, 30), '</media-used>');
    const flat = flattenTokens(project.tokens(), { seed: m.seed, variant: m.variant });
    const named = [...new Set(lines.join('\n').match(/\{[a-z][\w.-]*\}/g) ?? [])];
    const values = named.flatMap((r) => {
      const t = flat[r.slice(1, -1)];
      if (!t) return [];
      const v = (x: unknown) => (typeof x === 'object' ? JSON.stringify(x) : String(x));
      return [`${r} ${v(t.value)}${t.dark !== undefined && v(t.dark) !== v(t.value) ? ` / dark ${v(t.dark)}` : ''}`];
    });
    if (values.length) lines.push('<tokens-used>', ...values.slice(0, 40), '</tokens-used>');
    return lines.join('\n');
  } catch {
    return '';
  }
}

/** What a request picks from, so it need not ask: the project's motion presets by role, with what each does, and
 * its colour roles with their values. Sent with the whole index (once in an api conversation). */
export function pickLists(project: Project): string {
  try {
    const byRole = new Map<string, string[]>();
    for (const [name, p] of Object.entries(project.taste().motion)) {
      const first = (p.description ?? '').split(/\.\s/)[0].slice(0, 60);
      byRole.set(p.role, [...(byRole.get(p.role) ?? []), `${name} (${first})`]);
    }
    const flat = flattenTokens(project.tokens());
    const v = (x: unknown) => (typeof x === 'object' ? JSON.stringify(x) : String(x));
    const colors = Object.entries(flat)
      .filter(([k]) => k.startsWith('md.sys.color.'))
      .map(([k, t]) => `${k.slice('md.sys.color.'.length)} ${v(t.value)}${t.dark !== undefined && v(t.dark) !== v(t.value) ? '/' + v(t.dark) : ''}`);
    return [
      '<motion-presets>',
      ...[...byRole].map(([role, ps]) => `${role}: ${ps.join('; ')}`),
      '</motion-presets>',
      ...(colors.length ? ['<color-roles prefix="md.sys.color.">', colors.join('; '), '</color-roles>'] : []),
    ].join('\n');
  } catch {
    return '';
  }
}
