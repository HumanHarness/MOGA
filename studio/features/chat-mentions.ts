// What @ in the composer can point at, and how a query ranks it: open tabs, feedback already given, assets, the
// parts of what is on screen, skills, and the product's codebases, documents and lint rules. Split from chat.tsx.
import { type IconName } from '../ui/icon';
import { fileUrl, type Codebase, type Example, type Ref } from '../api';
import { info, tabs, playhead, examples, references, media, listedAsNote, shownComposition, shownNotes } from '../store';
import { clock, span } from './draft';
import { iconOf, localDetail, refOf, type Row } from './assets-library';
import { quoteSelection } from './said-moment';
import { tabComposition } from './history-list';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { rows } from './timeline-rows';
import { compositionIcon, elementLook, fileIcon, layerName } from './labels';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';

// What @ can point at, in the order a person reaches for it: the tabs they have open, the feedback already given
// (comments, good and bad examples), every library item in the project, then the parts of what is on screen.
export type Option = {
  key: string;
  label: string;
  detail: string;
  group: string;
  icon: IconName;
  ref?: Ref;
  skill?: string;
  search?: string;
  /** Feedback rows: the file it is about and when, as one chip (teaser · 0:06–0:10), and the frame saved with it. */
  file?: { name: string; icon: IconName; time?: string };
  verdict?: 'good' | 'bad';
  thumb?: string;
  /** Something to do instead of a reference: the whole frame at the playhead goes in as a moment. */
  run?: () => void;
};
// the product's source: its codebases, and the files in them that match what is typed after @ (asked of the server,
// which searches every file; the look comes first: tokens, components, styles)
export const codebases = scoped<Codebase[]>([]);
/** Items fetched across library folders when @ opens. */
export const mentionRows = scoped<Row[]>([]);
/** A file or folder of a codebase, as browse lists it for @. */
export type CodeRow = { name: string; title: string; detail: string; isFolder?: boolean };
export const codeHits = scoped<CodeRow[]>([]);
export function codeOptions(query: string): Option[] {
  const words = query
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const out: Option[] = codebases()
    .filter((c) => words.every((w) => `${c.name} 代码库 codebase`.toLowerCase().includes(w)))
    .map((c) => ({
      key: 'codebase:' + c.name,
      label: c.name,
      detail: tr('chat.codebase_detail', { n: c.files }),
      group: tr('chat.g.code'),
      icon: 'folder-code' as const,
      search: c.path,
      ref: { kind: 'codebase' as const, id: c.name, label: c.name },
    }));
  for (const f of codeHits()) {
    const at = f.name.slice(0, f.name.lastIndexOf('/'));
    out.push({
      key: 'code:' + f.name,
      label: f.title,
      detail: `${f.detail} · ${at}`,
      group: tr('chat.g.code'),
      icon: f.isFolder ? 'folder-code' : 'file-code',
      search: f.name,
      ref: { kind: 'code', id: f.name, label: f.title },
    });
  }
  return out;
}

/** The file a mark is about: a reference's file name, an asset, or a composition. */
export function fileOf(e: Example): { name: string; icon: IconName; time?: string } {
  const time = span(e.from ?? e.t, e.to);
  if (e.reference) return { name: e.reference.split('/').pop() ?? e.reference, icon: 'video', time };
  if (e.asset && !e.composition) return { name: e.asset, icon: 'shapes', time };
  return { name: e.composition ?? e.asset ?? e.id, icon: compositionIcon(e.composition), time };
}
/** Where a piece of feedback sits, as a path: project › scene › element (the file and its time are in the chip). */
export const whereOf = (scene?: string, element?: string) => [info()?.name, scene, element].filter(Boolean).join(' › ');
export const tabTitle = (kind: string, name: string) => (kind === 'composition' ? (info()?.compositions.find((c) => c.name === name)?.title ?? name) : name);
/** Feedback already given: the open notes on the composition in front, then good and bad examples, newest first. It
 * reads no playhead, so the palette's list built from it is not rebuilt on every frame while the preview plays. */
export function feedbackOptions(): Option[] {
  const composition = shownComposition();
  const out: Option[] = [];
  for (const n of shownNotes().filter((x) => x.status === 'open' && listedAsNote(x)))
    out.push({
      key: 'note:' + n.id,
      label: whereOf(n.scene, n.layers?.length ? n.layers.join(' ') : (n.layer ?? n.track)),
      detail: n.text,
      file: { name: composition, icon: compositionIcon(composition), time: span(n.t, n.to) },
      search: `${composition}@${+n.t.toFixed(2)}s ${n.layer ?? ''} 批注`,
      group: tr('chat.g.feedback'),
      icon: 'feedback-pin',
      ref: { kind: 'note', id: n.id, composition: composition || undefined, label: n.text.slice(0, 18) },
    });
  // feedback reads as where it sits (like a file path) then what was said, so a big library stays findable
  for (const e of examples().slice().reverse())
    out.push({
      key: 'example:' + e.id,
      label: whereOf(e.scene, e.layer ?? e.track ?? (e.layers?.length ? e.layers.join(' ') : undefined)),
      detail: e.note,
      file: fileOf(e),
      verdict: e.verdict,
      thumb: e.still ? fileUrl(e.still) : undefined,
      group: tr('chat.g.feedback'),
      icon: e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down',
      search: [
        e.verdict === 'good' ? 'good 好 正例' : 'bad 不好 反例',
        ...(e.mentions ?? []).map((m) => '@' + m),
        e.address,
        e.reference,
        e.layer,
        e.track,
        e.asset,
        ...(e.layers ?? []),
      ]
        .filter(Boolean)
        .join(' '),
      ref: { kind: 'example', id: e.id, label: `${e.address ?? ''} ${e.note.slice(0, 12)}`.trim() },
    });
  return out;
}
export function mentionOptions(query: string): Option[] {
  const out: Option[] = [];
  // what is on screen at the playhead comes first: the whole frame, then the elements in it
  const film = shownComposition();
  const clips = film ? (rows()?.rows ?? []).flatMap((r) => r.clips) : [];
  const mention = (c: RowClip) => ({
    label: c.name ?? layerName(c.element),
    icon: elementLook(c.element, film).icon,
    ref: { kind: 'layer' as const, id: c.element, composition: film, label: c.name ?? layerName(c.element) },
  });
  if (film) {
    const t = playhead();
    out.push({
      key: 'now:frame',
      label: tr('chat.whole_frame'),
      detail: `${film} · ${t.toFixed(2)} s`,
      group: tr('chat.g.now'),
      icon: 'scan',
      search: '画面 frame 当前 现在',
      run: () => quoteSelection(null),
    });
    for (const c of clips.filter((x) => t >= x.start && t < x.end))
      out.push({ ...mention(c), key: `now:layer:${c.element}`, detail: tr('chat.layer_now'), group: tr('chat.g.now'), search: '组件 element layer' });
  }
  const offered = new Set<string>();
  for (const t of tabs()) {
    if (t.kind === 'market') continue;
    const film = tabComposition(t);
    if (film !== undefined) {
      if (offered.has(film)) continue;
      offered.add(film);
      out.push({
        key: `tab:composition:${film}`,
        label: tabTitle('composition', film),
        detail: tr('chat.composition'),
        search: film,
        group: tr('chat.g.tabs'),
        icon: compositionIcon(film),
        ref: { kind: 'composition', id: film, label: tabTitle('composition', film) },
      });
      continue;
    }
    if (t.kind === 'tsx') continue; // a component's own file is not a reference the agent takes
    if (t.kind === 'doc') {
      // an open rule or code file is offered as itself; a skill is reached with /
      const [kind, ...rest] = t.name.split(':');
      const id = rest.join(':');
      if (kind === 'rule' || kind === 'code')
        out.push({
          key: `tab:doc:${t.name}`,
          label: id,
          detail: tabTitle(t.kind, t.name),
          group: tr('chat.g.tabs'),
          icon: kind === 'rule' ? 'ruler' : 'file-code',
          ref: { kind, id, label: id },
        });
      continue;
    }
    out.push({
      key: `tab:${t.kind}:${t.name}`,
      label: tabTitle(t.kind, t.name),
      detail: tr('chat.asset'),
      search: t.name,
      group: tr('chat.g.tabs'),
      icon: 'shapes',
      ref: { kind: t.kind, id: t.name, label: tabTitle(t.kind, t.name) },
    });
  }
  out.push(...feedbackOptions());
  for (const r of references())
    out.push({
      key: 'reference:' + (r.id ?? r.path),
      label: r.name,
      detail: `${tr('chat.video')} · ${clock(r.duration)}${r.good.length ? ` · ${tr('chat.good_n', { n: r.good.length })}` : ''}${r.bad.length ? ` · ${tr('chat.bad_n', { n: r.bad.length })}` : ''}`,
      search: r.path,
      group: tr('chat.g.assets'),
      icon: 'video',
      ref: { kind: 'reference', id: r.id ?? r.path, label: r.name },
    });
  // a picture, a sound or subtitles in media/, found by its file name and named by its id (it holds through a move)
  for (const m of media())
    out.push({
      key: 'media:' + (m.id ?? m.path),
      label: m.name,
      detail: tr(`chat.media.${m.kind}`),
      search: m.path,
      group: tr('chat.g.assets'),
      icon: m.kind === 'file' ? fileIcon(m.name) : (({ image: 'image', audio: 'music', subtitle: 'type', lut: 'palette' } as const)[m.kind] ?? 'image'),
      ref: { kind: 'media', id: m.id ?? m.path, label: m.name },
    });
  for (const r of mentionRows()) {
    const ref = refOf(r);
    if (!ref || (r.kind === 'composition' && offered.has(r.name))) continue;
    out.push({
      key: r.kind + ':' + r.name,
      label: r.title,
      detail: localDetail(r.detail),
      search: [r.kind, r.name, r.detail, r.kind === 'document' ? 'pdf word' : r.kind === 'rule' ? 'lint' : '', ...r.tags].join(' '),
      group: tr(r.kind === 'rule' ? 'chat.g.rules' : 'chat.g.assets'),
      icon: iconOf(r),
      ref,
    });
  }
  for (const c of clips) out.push({ ...mention(c), key: `layer:${c.element}`, detail: tr('chat.layer_detail'), group: tr('chat.g.in_frame') });
  // every word must match the path, the description or the tags: "cta 不好", "teaser/endcard", "@agent"
  const words = query
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const hits = out.filter((o) => words.every((w) => `${o.label} ${o.detail} ${o.search ?? ''}`.toLowerCase().includes(w)));
  // what is on screen now repeats in its own group further down: once is enough
  const seen = new Set(hits.filter((o) => o.key.startsWith('now:')).map((o) => o.key.replace(/^now:/, '')));
  // code files were matched by the server (fuzzy letters too), so they join after the words filter
  return rank([...hits.filter((o) => !seen.has(o.key)), ...codeOptions(query)], query).slice(0, 12);
}
/** How well an option matches what was typed: the label itself, its start, a word in it, then anywhere. */
export function score(o: Option, query: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const l = o.label.toLowerCase().replace(/^\//, '');
  if (l === q) return 4;
  if (l.startsWith(q)) return 3;
  if (l.includes(q)) return 2;
  return 1;
}
/** Best first; options stay together under their group, groups in the order of their best option. */
export function rank(options: Option[], query: string): Option[] {
  const s = new Map(options.map((o, i) => [o.key, score(o, query) - i / 1e4]));
  const best = new Map<string, number>();
  for (const o of options) best.set(o.group, Math.max(best.get(o.group) ?? -Infinity, s.get(o.key)!));
  return [...options].sort(
    (a, b) => best.get(b.group)! - best.get(a.group)! || (a.group === b.group ? s.get(b.key)! - s.get(a.key)! : a.group.localeCompare(b.group)),
  );
}
