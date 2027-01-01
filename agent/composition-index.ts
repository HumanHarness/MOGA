// The composition index (DP8): what a chat's message carries of the composition the person is on, and the lists a
// request picks from, so the agent need not read the whole document or ask.
import type { Project } from '../ops/project.ts';
import { flattenTokens } from '../core/core.ts';
import { tsxSource, tsxSummary } from '../ops/tsx-list.ts';
import { denseTree, overview } from './tsx-read.ts';
import { LOOK_FIRST } from './project-now.ts';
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

/** What every message on a composition carries by itself: the composition as it is now (an empty one with how making
 * something starts) and, for an engine told nothing of them beforehand (`lists`), the presets and colour roles to pick from. */
export const alwaysPart = (project: Project, name: string, pointed: boolean, lists: boolean) =>
  compositionNow(project, name, pointed) +
  (!pointed && tsxSummary(project, name).elements === 0 ? `\nIt is empty. ${LOOK_FIRST} it here.` : '') +
  (lists ? '\n' + pickLists(project) : '');

/** The composition the person is on, as it is at this message (tsxNow); nothing when it is not there. */
export function compositionNow(project: Project, name: string, pointed = false): string {
  const tsx = tsxSource(project, name);
  return tsx === null ? '' : tsxNow(project, name, tsx, pointed);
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
