// What @ in the composer can point at, and how a query ranks it: open tabs, feedback already given, assets, the
// parts of what is on screen, templates, skills, and the product's codebases, sites, documents and lint rules. Split from chat.tsx.
import { type IconName } from '../ui/icon';
import { fileUrl, type Codebase, type Example, type Ref } from '../api';
import { composition, info, tabs, playhead, examples, references, media, timeline, listedAsNote } from '../store';
import { clock, span } from './draft';
import { localDetail } from './assets';
import { quoteSelection } from './feedback';
import { elementLook } from './labels';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';

// What @ can point at, in the order a person reaches for it: the tabs they have open, the feedback already given
// (comments, good and bad examples), every asset in the project, then the parts of what is on screen and templates.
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
/** Websites kept for their look (list_sites). */
export const sites = scoped<{ name: string; url: string; title: string }[]>([]);
/** Documents brought to read (a PDF, a Word file, notes), as browse lists them. */
export const documents = scoped<{ name: string; title: string }[]>([]);
/** The project's lint rules (taste rules), as browse lists them: @ one to talk about it. */
export const rules = scoped<{ name: string; detail: string }[]>([]);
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
  for (const w of sites())
    if (words.every((x) => `${w.name} ${w.title} ${w.url} 网站 官网 site`.toLowerCase().includes(x)))
      out.push({
        key: 'site:' + w.name,
        label: w.name,
        detail: tr('chat.site_detail', { title: w.title || w.url }),
        group: tr('chat.g.assets'),
        icon: 'globe',
        search: w.url,
        ref: { kind: 'site', id: w.name, label: w.name },
      });
  for (const d of documents())
    if (words.every((x) => `${d.name} ${d.title} 文档 document pdf word`.toLowerCase().includes(x)))
      out.push({
        key: 'document:' + d.name,
        label: d.name,
        detail: tr('chat.document_detail', { title: d.title }),
        group: tr('chat.g.assets'),
        icon: 'file-text',
        search: d.title,
        ref: { kind: 'document', id: d.name, label: d.name },
      });
  for (const r of rules())
    if (words.every((x) => `${r.name} ${r.detail} 规则 lint rule`.toLowerCase().includes(x)))
      out.push({
        key: 'rule:' + r.name,
        label: r.name,
        detail: localDetail(r.detail),
        group: tr('chat.g.rules'),
        icon: 'ruler',
        search: r.detail,
        ref: { kind: 'rule', id: r.name, label: r.name },
      });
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
  return { name: e.composition ?? e.asset ?? e.id, icon: 'clapperboard', time };
}
/** Where a piece of feedback sits, as a path: project › scene › element (the file and its time are in the chip). */
export const whereOf = (scene?: string, element?: string) => [info()?.name, scene, element].filter(Boolean).join(' › ');
export const tabTitle = (kind: string, name: string) => (kind === 'composition' ? (info()?.compositions.find((c) => c.name === name)?.title ?? name) : name);
/** Feedback already given: the open notes on the composition in front, then good and bad examples, newest first. It
 * reads no playhead, so the palette's list built from it is not rebuilt on every frame while the preview plays. */
export function feedbackOptions(): Option[] {
  const tl = timeline();
  const out: Option[] = [];
  for (const n of (tl?.notes ?? []).filter((x) => x.status === 'open' && listedAsNote(x)))
    out.push({
      key: 'note:' + n.id,
      label: whereOf(n.scene, n.layers?.length ? n.layers.join(' ') : (n.layer ?? n.track)),
      detail: n.text,
      file: { name: tl?.composition ?? '', icon: 'clapperboard', time: span(n.t, n.to) },
      search: `${tl?.composition ?? ''}@${+n.t.toFixed(2)}s ${n.layer ?? ''} 批注`,
      group: tr('chat.g.feedback'),
      icon: 'message-square',
      ref: { kind: 'note', id: n.id, composition: tl?.composition ?? undefined, label: n.text.slice(0, 18) },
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
  const tl = timeline();
  const out: Option[] = [];
  // what is on screen at the playhead comes first: the whole frame, its scene, the elements in it
  if (tl && composition()) {
    const t = playhead();
    const sc = tl.scenes.find((s) => t >= s.start && t < s.end) ?? tl.scenes.at(-1);
    out.push({
      key: 'now:frame',
      label: tr('chat.whole_frame'),
      detail: `${tl.composition} · ${t.toFixed(2)} s`,
      group: tr('chat.g.now'),
      icon: 'scan',
      search: '画面 frame 当前 现在',
      run: () => quoteSelection(null),
    });
    if (sc)
      out.push({
        key: 'now:scene:' + sc.id,
        label: sc.id,
        detail: tr('chat.scene_detail', { span: `${sc.start.toFixed(1)}–${sc.end.toFixed(1)} s` }),
        group: tr('chat.g.now'),
        icon: 'film',
        search: '合成 composition',
        ref: { kind: 'scene', id: sc.id, label: sc.id },
      });
    for (const track of tl.tracks)
      for (const p of track.parts.filter((x) => t >= x.start && t < x.end))
        out.push({
          key: `now:layer:${p.scene}/${p.layer}`,
          label: p.layer,
          detail: tr('chat.layer_now', { scene: p.scene }),
          group: tr('chat.g.now'),
          icon: elementLook(p.layer, tl.composition).icon,
          search: '组件 element layer',
          ref: { kind: 'layer', id: p.layer, scene: p.scene, composition: tl.composition ?? undefined, label: p.layer },
        });
  }
  for (const t of tabs()) {
    if (t.kind === 'market') continue;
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
      detail: t.kind === 'composition' ? tr('chat.composition') : tr('chat.asset'),
      group: tr('chat.g.tabs'),
      icon: t.kind === 'composition' ? 'clapperboard' : 'shapes',
      ref: { kind: t.kind, id: t.name, label: tabTitle(t.kind, t.name) },
    });
  }
  out.push(...feedbackOptions());
  for (const r of references())
    out.push({
      key: 'reference:' + r.path,
      label: r.name,
      detail: `${tr('chat.video')} · ${clock(r.duration)}${r.good.length ? ` · ${tr('chat.good_n', { n: r.good.length })}` : ''}${r.bad.length ? ` · ${tr('chat.bad_n', { n: r.bad.length })}` : ''}`,
      search: r.path,
      group: tr('chat.g.assets'),
      icon: 'video',
      ref: { kind: 'reference', id: r.path, label: r.name },
    });
  // a picture, a sound or subtitles in media/, by its file name
  for (const m of media())
    out.push({
      key: 'media:' + m.path,
      label: m.name,
      detail: tr(`chat.media.${m.kind}`),
      search: m.path,
      group: tr('chat.g.assets'),
      icon: ({ image: 'image', audio: 'music', subtitle: 'type', lut: 'palette' } as const)[m.kind] ?? 'image',
      ref: { kind: 'media', id: m.path, label: m.name },
    });
  for (const a of info()?.assets ?? [])
    if (!tabs().some((t) => t.kind === 'asset' && t.name === a))
      out.push({ key: 'asset:' + a, label: a, detail: tr('chat.asset'), group: tr('chat.g.assets'), icon: 'shapes', ref: { kind: 'asset', id: a, label: a } });
  for (const s of tl?.scenes ?? [])
    out.push({
      key: 'scene:' + s.id,
      label: s.id,
      detail: tr('chat.scene_detail', { span: `${s.start.toFixed(1)}–${s.end.toFixed(1)} s` }),
      group: tr('chat.g.in_frame'),
      icon: 'film',
      ref: { kind: 'scene', id: s.id, label: s.id },
    });
  for (const t of tl?.tracks ?? [])
    for (const p of t.parts)
      out.push({
        key: `layer:${p.scene}/${p.layer}`,
        label: p.layer,
        detail: tr('chat.layer_detail', { scene: p.scene }),
        group: tr('chat.g.in_frame'),
        icon: elementLook(p.layer, tl!.composition).icon,
        ref: { kind: 'layer', id: p.layer, scene: p.scene, composition: tl!.composition ?? undefined, label: p.layer },
      });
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
