// The library (DP1.8, DP1.2): what a person judged, and what can be reused.
//   library/examples/<id>.json   one piece of feedback: a comment or a model's finding at a moment, or a judged example
//                                (good: an exemplar to reuse; bad: a failure to never repeat). One record for all of
//                                them: a comment can carry a verdict and scores, a mark can carry a thread and a status.
//                                A mark keeps a snapshot of what it judged; a comment does not (it is placed by anchor).
//   library/examples/<id>.png    the frame it was judged on, when one was rendered
//   library/templates/<name>.json  a reusable clip, track or whole composition, promoted from a good example
// Scores on the library's dimensions and reusable feedback phrases live in ratings.ts.
// An example keeps a snapshot of exactly what was judged, so it still means something after the work is changed.
// Bad examples are the visual equivalent of failing test cases: verification checks new work against them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as MG from '../core/core.ts';
import type { Asset, Attempt, Doc, Layer, NoteReply, Scene } from '../core/types.ts';
import type { Project } from './project.ts';
import { probeReference } from './references.ts';
import { relPath, toSlashes } from './rel.ts';

export type Verdict = 'good' | 'bad';
/** What a judgement is about, from the whole video down to one element. */
export type Scope = 'composition' | 'range' | 'frame' | 'scene' | 'track' | 'layer' | 'asset' | 'reference';
/** A circled part of the frame, in composition pixels (1920 × 1080 for 1080p), or a reference video's own pixels. */
export type Region = { x: number; y: number; w: number; h: number };
/** The files kept with an example: its frame, clip and strip, and the clip of each fix it was given. */
const filesOf = (e: Example): string[] => [e.still, e.clip, e.strip, ...(e.attempts ?? []).map((a) => a.clip)].filter((f): f is string => !!f);

export type Example = {
  id: string;
  /** Good or bad; a plain comment has none. */
  verdict?: Verdict;
  scope: Scope;
  composition?: string;
  asset?: string;
  /** A reference video's path in the project (media/ref.mov); with from/to, t and region: which part of it. */
  reference?: string;
  scene?: string;
  /** A track is every layer of a composition that shows the same asset (or the same inline layer id). */
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: Region;
  /** A layer judged over part of its time: from/to on the element's own clock (0 is where it starts). */
  local?: { from: number; to: number };
  /** Layers inside the region when it was drawn. */
  layers?: string[];
  note: string;
  /** The @names in the note: people, agents or skills it is addressed to. */
  mentions?: string[];
  /** The vaguer note or example this one makes precise (an agent naming the asset a person meant). */
  refines?: string;
  /** The change (commit) it is about: feedback written on a step of the history. */
  about?: string;
  tags: string[];
  /** Scores from 1 to 5 on the library's dimensions (library/dimensions.json), e.g. { 可读性: 2 }. */
  scores?: Record<string, number>;
  /** Reusable feedback it says (library/phrases.json ids), e.g. 画面太简陋, linked rather than retyped. */
  phrases?: string[];
  author: string;
  createdAt: string;
  /** The judged frame, relative to the project. */
  still?: string;
  /**
   * A mark on a stretch (good or bad) keeps the stretch as it looked then: a small MP4 and a strip of frames, relative
   * to the project. They outlive fixes and deleted sources, so a bad case can still be watched as the draft it was.
   */
  clip?: string;
  strip?: string;
  /** Exactly what was judged, as it was then: only a mark has one (a comment or a finding points at the live document). */
  snapshot?: unknown;
  /** Fingerprint of the judged element (layer, scene, track or asset), used to catch it coming back. */
  hash?: string;
  /** Bad: the rule that now catches it, and the reason it does. */
  guard?: { rule: string; how?: string };
  /** Where it sits as one path (addressOf), added when listed. */
  address?: string;
  /** Good: what it became. */
  promoted?: { asset?: string; template?: string };
  // ---- as a review note (a comment, or a model's finding): see Note in core/types.ts
  /** Open: something to do about it; resolved: done (a mark without one: a bad one is open until a rule guards it). */
  status?: 'open' | 'resolved';
  resolution?: string;
  answer?: 'agreed' | 'disagreed';
  why?: string;
  thread?: NoteReply[];
  review?: 'waiting' | 'accepted' | 'rejected';
  keep?: { path: string; rejected: unknown; accepted: unknown }[];
  anchor?: { offset: number; version: string };
  attempts?: Attempt[];
};
/** A mark: feedback that keeps a snapshot of what it judged (a comment has none). */
export const isMark = (e: Example) => e.snapshot !== undefined && e.snapshot !== null;
export type TemplateKind = 'clip' | 'track' | 'composition';
/** A reusable piece of a timeline. Scene times start at 0. */
export type Template = {
  name: string;
  kind: TemplateKind;
  description: string;
  from?: string;
  duration: number;
  scenes: Scene[];
  assets: Record<string, Asset>;
};

const readJSON = <T>(p: string): T => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJSON = (p: string, v: unknown) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
};
// x…: made here; n… and j…: a person's comment and a model's finding, from when they lived in the composition
const ID = /^[a-z][a-z0-9]{4,24}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

// key order never changes a fingerprint
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v as object)
          .sort()
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k]))
          .join(',')}}`
      : JSON.stringify(v);
const sec = (n: number) => `${+n.toFixed(2)}s`;
/**
 * Where a judgement sits, as one path a person or an agent can type, search and sort by, like a file path:
 *   teaser · teaser/team · teaser/endcard/logo · teaser/@ctaButton · teaser@6.2s · teaser@5s-10s
 *   asset:botCard · media/ref.mov@1.5s-3s · /Users/me/clips/a.mov@2s
 * A region adds #x,y,w,h.
 */
export function addressOf(
  e: Pick<Example, 'scope' | 'composition' | 'asset' | 'reference' | 'scene' | 'track' | 'layer' | 't' | 'from' | 'to' | 'region'>,
): string {
  const when =
    e.t !== undefined && e.from === undefined
      ? `@${sec(e.t)}`
      : e.from !== undefined
        ? `@${sec(e.from)}${e.to !== undefined && e.to > e.from ? `-${sec(e.to)}` : ''}`
        : '';
  const where = e.region ? `#${[e.region.x, e.region.y, e.region.w, e.region.h].map(Math.round).join(',')}` : '';
  if (e.reference) return `${e.reference}${when}${where}`;
  if (e.scope === 'asset') return `asset:${e.asset}`;
  const c = e.composition ?? '';
  switch (e.scope) {
    case 'scene':
      return `${c}/${e.scene}`;
    case 'layer':
      return `${c}/${e.scene}/${e.layer}${when}`;
    case 'track':
      return `${c}/@${e.track}`;
    case 'frame':
    case 'range':
      return `${c}${when}${where}`;
    default:
      return c;
  }
}

export const fingerprint = (v: unknown) => crypto.createHash('sha256').update(stable(v)).digest('hex').slice(0, 16);

/** A layer as it looks on screen, without its name: the asset it uses folded in. */
export const layerLook = (l: Layer, assets: Record<string, Asset>) => {
  const { id: _id, ...rest } = l;
  return { ...rest, ...(l.use ? { asset: assets[l.use] ?? null } : {}) };
};
export const trackOf = (l: Layer) => l.use ?? l.id;
type Part = { scene: string; start: number; end: number; layer: Layer };
// a track's parts as scenes starting at 0, one scene per original scene
const trackScenes = (parts: Part[]): Scene[] => {
  const at = parts[0].start;
  const out: Scene[] = [];
  for (const p of parts) {
    const s = out.find((x) => x.id === p.scene);
    if (s) s.layers!.push(p.layer);
    else out.push({ id: p.scene, start: +(p.start - at).toFixed(4), end: +(p.end - at).toFixed(4), layers: [p.layer] });
  }
  return out;
};

export class Library {
  private project: Project;
  constructor(project: Project) {
    this.project = project;
  }
  private dir(kind: 'examples' | 'templates') {
    return path.join(this.project.dir, 'library', kind);
  }
  private exampleFile(id: string) {
    if (!ID.test(id)) throw new Error(`invalid example id "${id}"`);
    return path.join(this.dir('examples'), id + '.json');
  }
  private templateFile(name: string) {
    if (!NAME.test(name)) throw new Error(`invalid template name "${name}" (letters, digits, _ and -)`);
    return path.join(this.dir('templates'), name + '.json');
  }

  examples(
    f: {
      verdict?: Verdict;
      composition?: string;
      asset?: string;
      reference?: string;
      open?: boolean;
      /** Only marks scored on this dimension, within min..max. */
      dimension?: string;
      min?: number;
      max?: number;
      phrase?: string;
      /** Comments too, not only marks. */
      all?: boolean;
    } = {},
  ): Example[] {
    const d = this.dir('examples');
    if (!fs.existsSync(d)) return [];
    return fs
      .readdirSync(d)
      .filter((n) => n.endsWith('.json'))
      .map((n) => readJSON<Example>(path.join(d, n)))
      .filter(
        (e) =>
          (f.all || isMark(e)) &&
          (!f.verdict || e.verdict === f.verdict) &&
          (!f.composition || e.composition === f.composition) &&
          (!f.asset || e.asset === f.asset) &&
          (!f.reference || e.reference === f.reference) &&
          (!f.open || (e.verdict === 'bad' ? !e.guard : !e.promoted)) &&
          (!f.phrase || !!e.phrases?.includes(f.phrase)) &&
          (!f.dimension || (e.scores?.[f.dimension] !== undefined && e.scores[f.dimension] >= (f.min ?? 1) && e.scores[f.dimension] <= (f.max ?? 5))),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((e) => ({ ...e, address: addressOf(e), ...(this.gone(e) ? { gone: true } : {}) }));
  }
  example(id: string): Example {
    const f = this.exampleFile(id);
    if (!fs.existsSync(f)) throw new Error(`example ${id} not found`);
    return readJSON(f);
  }
  save(e: Example): Example {
    writeJSON(this.exampleFile(e.id), e);
    return e;
  }
  /** The thing an example was judged on no longer exists (deleted, or a linked video moved): its clip and snapshot remain. */
  gone(e: Example): boolean {
    if (e.reference) return !fs.existsSync(path.resolve(this.project.dir, e.reference));
    if (e.composition) return !this.project.list('compositions').includes(e.composition);
    if (e.asset) return !this.project.list('assets').includes(e.asset);
    return false;
  }
  /** Deletes an example and everything kept with it: its frame, clip and strip. */
  remove(id: string) {
    const e = this.example(id);
    fs.rmSync(this.exampleFile(id));
    for (const f of filesOf(e)) if (f) fs.rmSync(path.join(this.project.dir, f), { force: true });
  }
  stillPath(id: string) {
    return path.join(this.dir('examples'), id + '.png');
  }
  clipPath(id: string) {
    return path.join(this.dir('examples'), id + '.mp4');
  }
  /** The clip of a fix: the kept change as it looked, next to the feedback it answered. */
  fixClipPath(id: string, n: number) {
    return path.join(this.dir('examples'), `${id}-fix${n}.mp4`);
  }
  stripPath(id: string) {
    return path.join(this.dir('examples'), id + '-strip.png');
  }
  /** Files under library/examples/ that no example points at (left by a crash or an older version), relative to the project. */
  orphans(): string[] {
    const d = this.dir('examples');
    if (!fs.existsSync(d)) return [];
    const kept = new Set(this.examples().flatMap(filesOf).map(toSlashes));
    return fs
      .readdirSync(d)
      .filter((f) => !f.endsWith('.json'))
      .map((f) => relPath(this.project.dir, path.join(d, f)))
      .filter((f) => !kept.has(f));
  }

  /** Make an example from a judgement: resolves the target, snapshots it and fingerprints the element. */
  make(i: Omit<Example, 'id' | 'createdAt' | 'snapshot' | 'hash' | 'tags' | 'author'> & { tags?: string[]; author?: string }): Example {
    const assets = this.project.assets();
    const id = 'x' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
    const mentions = [...new Set([...(i.mentions ?? []), ...[...i.note.matchAll(/@([\p{L}\p{N}_.-]+)/gu)].map((m) => m[1])])];
    const base = {
      ...i,
      ...(mentions.length ? { mentions } : {}),
      id,
      tags: i.tags ?? [],
      author: i.author ?? 'human',
      createdAt: new Date().toISOString(),
    };
    if (i.scope === 'reference') {
      if (!i.reference) throw new Error('scope reference needs reference (a video path in the project, e.g. media/ref.mov)');
      const r = probeReference(this.project.dir, i.reference);
      const from = i.from ?? i.t,
        to = i.to ?? i.from ?? i.t;
      if (from !== undefined && (from < 0 || from > r.duration + 1e-3)) throw new Error(`from ${from} is outside ${r.path} (0–${r.duration} s)`);
      if (from !== undefined && to !== undefined && to < from) throw new Error('to must not be before from');
      const g = i.region;
      if (g && (g.x < 0 || g.y < 0 || g.x + g.w > r.width + 0.5 || g.y + g.h > r.height + 0.5))
        throw new Error(`region is outside the ${r.width}×${r.height} frame of ${r.path}`);
      return { ...base, reference: r.path, snapshot: r, hash: fingerprint({ path: r.path, bytes: r.bytes, duration: r.duration }) };
    }
    if (i.scope === 'asset') {
      if (!i.asset) throw new Error('scope asset needs asset');
      const a = this.project.get('assets', i.asset);
      return { ...base, snapshot: a, hash: fingerprint(a) };
    }
    if (!i.composition) throw new Error(`scope ${i.scope} needs composition`);
    const doc = this.project.get('compositions', i.composition);
    const c = MG.compile({ ...doc, assets: { ...assets, ...doc.assets } }, this.project.tokens());
    const timed = (s: Scene) => {
      const k = c.scenes.find((x) => x.id === s.id)!;
      return { ...s, start: +k.start.toFixed(4), end: +k.end.toFixed(4) };
    };
    const scenes = doc.scenes || [];
    const sceneById = (id?: string) => {
      const s = scenes.find((x) => x.id === id);
      if (!s) throw new Error(`scene "${id}" not found in ${i.composition}`);
      return s;
    };
    const used = (ls: Layer[]) => Object.fromEntries(ls.filter((l) => l.use && assets[l.use]).map((l) => [l.use!, assets[l.use!]]));
    switch (i.scope) {
      case 'composition': {
        const { notes: _n, ...rest } = doc;
        return { ...base, snapshot: { ...rest, assets: used(scenes.flatMap((s) => s.layers || [])) } };
      }
      case 'scene': {
        const s = sceneById(i.scene);
        return {
          ...base,
          snapshot: { meta: doc.meta, scene: timed(s), assets: used(s.layers || []) },
          hash: fingerprint((s.layers || []).map((l) => layerLook(l, assets))),
        };
      }
      case 'range':
      case 'frame': {
        const from = i.scope === 'frame' ? (i.t ?? 0) : (i.from ?? 0);
        const to = i.scope === 'frame' ? from : (i.to ?? MG.duration(c));
        if (to < from) throw new Error('to must not be before from');
        const live = c.scenes.filter((s) => s.end > from && s.start <= to).map((s) => sceneById(s.id));
        const scene = i.scene ?? (i.scope === 'frame' ? live[live.length - 1]?.id : undefined);
        return {
          ...base,
          ...(scene ? { scene } : {}),
          snapshot: { meta: doc.meta, from, to, scenes: live.map(timed), assets: used(live.flatMap((s) => s.layers || [])) },
        };
      }
      case 'layer': {
        const s = sceneById(i.scene);
        const l = (s.layers || []).find((x) => x.id === i.layer);
        if (!l) throw new Error(`layer "${i.layer}" not found in scene "${s.id}"`);
        // part of the element's time: keep it on the film's clock and on the element's own
        let local: { from: number; to: number } | undefined;
        if (i.from !== undefined) {
          const k = c.scenes.find((x) => x.id === s.id)!;
          const kl = k.layers.find((x) => x.id === l.id);
          const first = kl?.anim.length ? Math.min(...kl.anim.map((a) => a.at)) : 0;
          const start = k.start + Math.min(first, 0);
          const to = i.to ?? i.from;
          if (i.from < start - 1e-3 || to > k.end + 1e-3 || to < i.from)
            throw new Error(`from/to (${i.from}–${to} s) must lie inside ${l.id} (${+start.toFixed(3)}–${+k.end.toFixed(3)} s)`);
          local = { from: +(i.from - start).toFixed(3), to: +(to - start).toFixed(3) };
        }
        return {
          ...base,
          ...(local ? { local } : {}),
          track: trackOf(l),
          snapshot: { meta: doc.meta, scene: s.id, layer: l, context: timed(s), assets: used(s.layers || []) },
          hash: fingerprint(layerLook(l, assets)),
        };
      }
      case 'track': {
        if (!i.track) throw new Error('scope track needs track (an asset name, or a layer id for inline layers)');
        const parts = scenes.flatMap((s) => (s.layers || []).filter((l) => trackOf(l) === i.track).map((l) => ({ scene: timed(s), layer: l })));
        if (!parts.length) throw new Error(`no layer in ${i.composition} is on track "${i.track}"`);
        const ls = parts.map((p) => p.layer);
        return {
          ...base,
          snapshot: {
            meta: doc.meta,
            track: i.track,
            parts: parts.map((p) => ({ scene: p.scene.id, start: p.scene.start, end: p.scene.end, layer: p.layer })),
            assets: used(ls),
          },
          hash: fingerprint(ls.map((l) => layerLook(l, assets))),
        };
      }
    }
  }

  // ---- templates: good work made reusable
  templates(): Template[] {
    const d = this.dir('templates');
    return fs.existsSync(d)
      ? fs
          .readdirSync(d)
          .filter((n) => n.endsWith('.json'))
          .map((n) => readJSON<Template>(path.join(d, n)))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  }
  template(name: string): Template {
    const f = this.templateFile(name);
    if (!fs.existsSync(f)) throw new Error(`template "${name}" not found`);
    return readJSON(f);
  }
  putTemplate(t: Template): Template {
    writeJSON(this.templateFile(t.name), t);
    return t;
  }

  /** What a good example becomes: a layer → an asset (component level), anything on the timeline → a template. */
  promote(e: Example, name: string, description?: string): { asset?: string; template?: string; value: Asset | Template } {
    if (e.verdict !== 'good') throw new Error(`example ${e.id} is a bad example; only good ones are reused`);
    const desc = description || e.note;
    const s = e.snapshot as any;
    if (e.scope === 'asset') throw new Error(`example ${e.id} is already the asset "${e.asset}"`);
    if (e.scope === 'layer') {
      const l: Layer = s.layer;
      const from = l.use ? (s.assets[l.use] as Asset) : undefined;
      const type = l.type ?? from?.type;
      if (!type) throw new Error('the layer has no type');
      const { x: _x, y: _y, ...props } = { ...from?.props, ...l.props } as Record<string, unknown>;
      const asset: Asset = {
        description: desc,
        type,
        ...(Object.keys(props).length ? { props: props as Asset['props'] } : {}),
        ...((l.motion ?? from?.motion) ? { motion: l.motion ?? from?.motion } : {}),
        ...((l.anim ?? from?.anim) ? { anim: l.anim ?? from?.anim } : {}),
        ...((l.allow ?? from?.allow) ? { allow: l.allow ?? from?.allow } : {}),
      };
      if (this.project.list('assets').includes(name)) throw new Error(`asset "${name}" already exists`);
      this.project.put('assets', name, asset);
      return { asset: name, value: asset };
    }
    if (this.templates().some((t) => t.name === name)) throw new Error(`template "${name}" already exists`);
    const shift = (sc: Scene, by: number): Scene => ({ ...sc, start: +((sc.start as number) - by).toFixed(4), end: +((sc.end as number) - by).toFixed(4) });
    let kind: TemplateKind;
    let scenes: Scene[];
    if (e.scope === 'composition') {
      kind = 'composition';
      const c = MG.compile(s as Doc, this.project.tokens());
      scenes = c.scenes.map((k) => ({ ...(s.scenes as Scene[]).find((x) => x.id === k.id)!, start: +k.start.toFixed(4), end: +k.end.toFixed(4) }));
    } else if (e.scope === 'scene') {
      kind = 'clip';
      scenes = [shift(s.scene, s.scene.start)];
    } else if (e.scope === 'range' || e.scope === 'frame') {
      kind = 'clip';
      const at = (s.scenes as Scene[])[0]?.start as number;
      scenes = (s.scenes as Scene[]).map((x) => shift(x, at));
    } else {
      kind = 'track';
      scenes = trackScenes(s.parts);
    }
    scenes = scenes.map((x, k) => (k === 0 && x.transition ? (({ transition: _t, ...r }) => r)(x) : x));
    const t: Template = {
      name,
      kind,
      description: desc,
      from: e.id,
      duration: Math.max(...scenes.map((x) => x.end as number)),
      scenes,
      assets: s.assets || {},
    };
    this.putTemplate(t);
    return { template: name, value: t };
  }
}

/** Put a template into a document at a time. A clip or composition inserts its scenes and pushes later ones back;
 *  a track lays its layers onto the scenes already there. Returns the new document. */
export function applyTemplate(doc: Doc, t: Template, at: number, fps: number): Doc {
  const d = structuredClone(doc);
  const scenes = d.scenes || [];
  const ids = new Set(scenes.flatMap((s) => [s.id, ...(s.layers || []).map((l) => s.id + '/' + l.id)]));
  const fresh = (id: string, taken: (x: string) => boolean) => {
    let n = id,
      k = 2;
    while (taken(n)) n = `${id}-${k++}`;
    return n;
  };
  const sec = (v: Scene['start']) => MG.toFrames(v, fps, doc.meta?.bpm) / fps;
  if (t.kind === 'track') {
    for (const part of t.scenes) {
      const when = at + (part.start as number);
      const host = scenes.find((s) => sec(s.start) <= when + 1e-6 && when < sec(s.end) - 1e-6);
      if (!host) throw new Error(`no scene covers ${when.toFixed(2)} s for the track's part from "${part.id}"`);
      for (const l of part.layers || []) {
        const id = fresh(l.id, (x) => ids.has(host.id + '/' + x));
        ids.add(host.id + '/' + id);
        host.layers = [...(host.layers || []), { ...l, id }];
      }
    }
    return d;
  }
  // scenes at or after the insertion point move back by the template's length
  const cut = scenes.findIndex((s) => sec(s.start) >= at - 1e-6);
  const where = cut < 0 ? scenes.length : cut;
  const start = where < scenes.length ? sec(scenes[where].start) : scenes.length ? sec(scenes[scenes.length - 1].end) : 0;
  // written in whole frames, so nothing lands between frames
  const f = (sec: number) => `${Math.round(sec * fps)}f`;
  const moved = scenes.slice(where).map((s) => ({ ...s, start: f(sec(s.start) + t.duration), end: f(sec(s.end) + t.duration) }));
  const added = t.scenes.map((s) => {
    const id = fresh(s.id, (x) => ids.has(x));
    ids.add(id);
    return { ...structuredClone(s), id, start: f(start + (s.start as number)), end: f(start + (s.end as number)) };
  });
  d.scenes = [...scenes.slice(0, where), ...added, ...moved];
  return d;
}

/** Where a bad example's element shows up again in a document: same fingerprint, unchanged. */
export function repeats(doc: Doc, assets: Record<string, Asset>, bad: Example[]): { example: Example; scene?: string; layer?: string }[] {
  const byHash = new Map(bad.filter((e) => e.hash).map((e) => [e.hash!, e]));
  if (!byHash.size) return [];
  const out: { example: Example; scene?: string; layer?: string }[] = [];
  const seen = new Set<string>();
  const hit = (h: string, scene?: string, layer?: string) => {
    const e = byHash.get(h);
    if (!e || seen.has(e.id + scene + layer)) return;
    seen.add(e.id + scene + layer);
    out.push({ example: e, scene, layer });
  };
  const tracks = new Map<string, Layer[]>();
  for (const s of doc.scenes || []) {
    const ls = s.layers || [];
    hit(fingerprint(ls.map((l) => layerLook(l, assets))), s.id);
    for (const l of ls) {
      hit(fingerprint(layerLook(l, assets)), s.id, l.id);
      tracks.set(trackOf(l), [...(tracks.get(trackOf(l)) || []), l]);
      if (l.use && assets[l.use]) hit(fingerprint(assets[l.use]), s.id, l.id);
    }
  }
  for (const ls of tracks.values()) hit(fingerprint(ls.map((l) => layerLook(l, assets))));
  return out;
}

/** A bad example as a document on its own: the regression case a guard rule must catch. Times start at 0. */
export function regressionDoc(e: Example): Doc | null {
  const s = e.snapshot as any;
  if (e.scope === 'asset') return null;
  const shift = (sc: Scene, by: number): Scene => ({ ...sc, start: +((sc.start as number) - by).toFixed(4), end: +((sc.end as number) - by).toFixed(4) });
  const first = (scs: Scene[]) => scs.map((x, k) => (k === 0 && x.transition ? (({ transition: _t, ...r }) => r)(x) : x));
  let scenes: Scene[];
  if (e.scope === 'composition') return { ...s, notes: [] };
  if (e.scope === 'scene') scenes = [shift(s.scene, s.scene.start)];
  else if (e.scope === 'layer') scenes = [shift(s.context, s.context.start)];
  else if (e.scope === 'range' || e.scope === 'frame') scenes = (s.scenes as Scene[]).map((x) => shift(x, (s.scenes as Scene[])[0].start as number));
  else {
    scenes = trackScenes(s.parts);
  }
  return { meta: s.meta, scenes: first(scenes), assets: s.assets, notes: [] };
}
