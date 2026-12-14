// A MOGA project on disk:
//   moga.json                 { name, lang?: source language (default zh), tokens?: "<path to extra DTCG tokens, merged over MOGA's>",
//                               forbiddenNames?: placeholder or other brands' names that must never appear (lint copy/product-name),
//                               references?: videos linked where they already are on disk (not copied), see references.ts
//                               codebases?: the product's source folders, linked the same way, see codebases.ts,
//                               cover?: the composition or the file its cover shows when picked by hand (set_cover) }
//   media/                    videos and images kept with the project (references, footage)
//   TASTE.md                  the project's taste: extends a style package (styles/<name>/STYLE.md), see taste.ts
//   locales/<lang>.json       translations of the readable text: { "source string": "translation" }
//   assets/<name>.json        reusable element: { description, type, props, anim, preview? }
//   compositions/<name>.json  timeline: { meta, scenes[] }, layers reference assets with "use"
//   library/examples/<id>.json  feedback: comments, findings and marks, one record each (library.ts); a composition's
//                             notes[] (where comments used to live) move there when it is read or written
//   components/<tag>/         the project's own components: component.js + schema.json (components.ts); M3 Expressive's
//                             own (m3e-button, m3e-shape…) come into a project the same way, as packages
import { projectSheet } from './project-fonts.ts';
import type { CoverChoice, ShareView } from '../core/project-info.ts';
import fs from 'node:fs';
import path from 'node:path';
import * as MG from '../core/core.ts';
import { translate, type Messages } from '../core/i18n.ts';
import { isolate, withoutGround } from '../core/isolate.ts';
import { listSites, sitesTokens } from './sites.ts';
import { readTaste, styleFiles, type Taste } from './taste.ts';
import { fileMemo, stamp } from './memo.ts';
import { checkWrite, inChange, noteRead, noteWrite } from './disk-guard.ts';
import { putCompositionFiles } from './separate-compositions.ts';
import { projectSchemas, stageComponents } from './components.ts';
import { lookedIn, mediaIds, mediaTable, mediaTableFile, resolveMedia } from './media-ids.ts';
import type { Asset, Compiled, Components, Doc, Layer, Note, TokenTree } from '../core/types.ts';

export { MG };
export const REPO = path.resolve(import.meta.dirname, '..');
/** The CLI a child process runs, from REPO: the TypeScript itself in the repository, the built bundle in the npm package
 * (scripts/npm-package.ts), where this module is part of dist/moga.js. */
export const CLI = import.meta.url.endsWith('.ts') ? 'cli/moga.ts' : 'dist/moga.js';

export type Kind = 'assets' | 'compositions';
export type Target = ({ composition: string; asset?: undefined } | { asset: string; composition?: undefined }) & { lang?: string };
type Config = {
  compositionFiles?: boolean;
  openingComposition?: string;
  name?: string;
  /** A few lines on what the project is for (project_settings); a project package's description starts from them. */
  about?: string;
  tokens?: string;
  lang?: string;
  forbiddenNames?: string[];
  references?: string[];
  /** The product's source folders, linked where they are (codebases.ts). */
  codebases?: { name: string; path: string }[];
  /** How tall the clips kept with feedback are (a mark's stretch, a fix): 480, 720 or 1080; default 720. */
  clipHeight?: number;
  /** Opened from a public link (cloud-share.ts shareOpen): this copy is for viewing, and no operation changes it. */
  view?: ShareView;
  /** What the project's cover shows when one picked it (set_cover): a composition's frame, or a picture or a video's
   * frame kept with the project; else project_cover's default (main at 40%). */
  cover?: CoverChoice;
};
export type { CoverChoice, ShareView } from '../core/project-info.ts';
/** Why no change may be made to a project: it is a copy opened from a public link (cloud-share.ts shareOpen), there to
 * view. null when changes may be made. */
export function viewOnly(view: ShareView | undefined): string | null {
  if (!view) return null;
  return `this project is a view of a public link${view.publisher ? ` by ${view.publisher}` : ''}: nothing in it can be changed. Signed in, copy it into your own cloud (copy_shared) to work on it`;
}

/** Why a project may not be downloaded or exported whole: it is a view of a public link whose owner did not allow it.
 * null when it may. */
export function downloadRefused(view: ShareView | undefined): string | null {
  if (!view || view.allow_download) return null;
  return `this project is a view of a public link${view.publisher ? ` by ${view.publisher}` : ''} whose owner does not let it be downloaded or exported${view.allow_copy ? '. Signed in, copy it into your own cloud (copy_shared) instead' : ''}`;
}

const readJSON = <T = any>(p: string): T => JSON.parse(fs.readFileSync(p, 'utf8'));
// written in place, not beside and renamed over: Node's recursive fs.watch on Linux follows each file it found, and a
// file replaced by a rename stops reporting, so the Studio would stop seeing an agent's next edit (/api/events)
const writeJSON = (p: string, v: unknown) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  checkWrite(p);
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
  noteWrite(p);
};
// Every file and folder under a folder (the folder itself first; nothing more when it is missing).
function walk(dir: string, out: string[] = []): string[] {
  out.push(dir);
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir, { withFileTypes: true }))
    if (n.isDirectory()) walk(path.join(dir, n.name), out);
    else out.push(path.join(dir, n.name));
  return out;
}
const KIT_TOKENS = path.join(REPO, 'tokens/m3e.json');
const VIDEO_TOKENS = path.join(REPO, 'tokens/tokens.json');
const memo = fileMemo<any>();

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const checkName = (n: string, kind: string) => {
  if (!NAME.test(n || '')) throw new Error(`invalid ${kind} name "${n}" (letters, digits, _ and -)`);
};

/** A comment as it lived in a composition (doc.notes), as the one feedback record it is now (library.ts Example). */
export function recordOfNote(composition: string, n: Note): Record<string, unknown> {
  const made = /^n[a-z0-9]+$/.test(n.id) ? parseInt(n.id.slice(1), 36) : NaN;
  const at = n.thread?.[0]?.at ?? (Number.isFinite(made) && made > 1e12 ? new Date(made).toISOString() : new Date().toISOString());
  const { text, t, to, tags, example: _e, ...rest } = n as Note & { example?: string };
  return {
    ...rest,
    scope: to !== undefined ? 'range' : 'frame',
    composition,
    t,
    ...(to !== undefined ? { from: t, to } : {}),
    note: text,
    tags: tags ?? [],
    createdAt: at,
  };
}

export function findProject(start = process.cwd()): string | null {
  let d = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(d, 'moga.json'))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export class Project {
  dir: string;
  private read: { stamp: string; config: Config };
  constructor(dir: string) {
    this.dir = path.resolve(dir);
    const f = path.join(this.dir, 'moga.json');
    this.read = { stamp: stamp(f), config: readJSON(f) };
  }
  /** moga.json as it is now: read again whenever the file changed, so what another MOGA process, an agent or a person
   * wrote there (a linked video, a codebase, the tokens file) is what this one works with too. */
  get config(): Config {
    const f = path.join(this.dir, 'moga.json');
    const now = stamp(f);
    if (now !== this.read.stamp && now !== '-') {
      try {
        this.read = { stamp: now, config: readJSON(f) };
      } catch {
        // half written by something that does not replace it whole: the last one read, until it is whole again
      }
    }
    return this.read.config;
  }
  get name(): string {
    return this.config.name || path.basename(this.dir);
  }
  /** Compositions frozen as they were (`pin`): `<name>@<n>` serves that stage doc and those tokens, whatever is edited
   * after, so an export renders what was there when it was asked for. Kept in memory until released. */
  private pins = new Map<string, { doc: Doc; tokens: TokenTree }>();
  private pinSeq = 0;
  /** `only` keeps one element of it alone (core/isolate.ts); `transparent` leaves out its ground. */
  pin(composition: string, lang?: string, o: { only?: string; transparent?: boolean } = {}): string {
    let doc = structuredClone(this.stageDoc(composition, lang));
    if (o.only) doc = isolate(doc, o.only);
    if (o.transparent) doc = withoutGround(doc);
    // a pin pinned again (an export's, made alone or transparent) keeps its language
    const l = lang ?? (this.isPinned(composition) ? Project.pinLang(composition) : undefined);
    const name = `${Project.unpinned(composition)}@${++this.pinSeq}${l ? '.' + l : ''}`;
    this.pins.set(name, { doc, tokens: structuredClone(this.tokensFor(composition)) });
    return name;
  }
  /** A stage doc made elsewhere (an older version, `review.stageDocAt`) pinned under the composition's name, painted
   * with the project's tokens as they are now. */
  pinDoc(composition: string, doc: Doc, lang?: string): string {
    const name = `${Project.unpinned(composition)}@${++this.pinSeq}${lang ? '.' + lang : ''}`;
    this.pins.set(name, { doc: structuredClone(doc), tokens: structuredClone(this.tokens()) });
    return name;
  }
  unpin(name: string): boolean {
    return this.pins.delete(name);
  }
  isPinned(name: string | undefined): boolean {
    return !!name && this.pins.has(name);
  }
  /** The composition a pin was taken of (teaser@3 → teaser); any other name as it is. */
  static unpinned(name: string): string {
    return name.replace(/@\d+(\.[A-Za-z0-9-]+)?$/, '');
  }
  /** The language a pin was taken in (teaser@3.en → en), if it was taken in one. */
  static pinLang(name: string): string | undefined {
    return name.match(/@\d+\.([A-Za-z0-9-]+)$/)?.[1];
  }
  /** The tokens the stage paints a composition with: a pin's own, or the project's now. */
  tokensFor(composition?: string): TokenTree {
    return (composition && this.pins.get(composition)?.tokens) || this.tokens();
  }
  // read fresh every time: a person or an agent edits TASTE.md by hand
  taste(): Taste {
    return readTaste(this.dir);
  }
  // The files the design values come from.
  private tokenFiles(): string[] {
    return [
      path.join(this.dir, 'moga.json'),
      KIT_TOKENS,
      VIDEO_TOKENS,
      ...(this.config.tokens ? [path.resolve(this.dir, this.config.tokens)] : []),
      path.join(this.dir, 'TASTE.md'),
      ...styleFiles(this.dir),
      ...walk(path.join(this.dir, 'sites')),
    ];
  }
  /** Every file a composition's stage doc can be made from: the design values, the documents, the translations, the
   * project's own components, and the media table with the file each id names, since a stage doc names a file by
   * where it is now (resolveMedia): moved by move_media, relinked, or moved by hand and found again (for a file not
   * where the table says, everything under the folders it is looked for in, lookedIn). A compiled
   * composition is kept while none of them changes. */
  inputs(): string[] {
    return [
      ...this.tokenFiles(),
      ...['compositions', 'assets', 'locales', 'components'].flatMap((d) => walk(path.join(this.dir, d))),
      mediaTableFile(this.dir),
      ...Object.values(mediaTable(this.dir)).flatMap((e) => [path.isAbsolute(e.path) ? e.path : path.join(this.dir, e.path), ...lookedIn(this.dir, e)]),
    ];
  }
  /** The design values, merged; kept until one of their files changes (shared: never change it in place). */
  tokens(): TokenTree {
    return this.merged(true);
  }
  /** The design values without the project's own: what a token of the kit is when the project sets none. */
  kitTokens(): TokenTree {
    return this.merged(false);
  }
  private merged(withOwn: boolean): TokenTree {
    // M3 Expressive's tokens, MOGA's video additions, the kept sites' colours ({site.<name>.*}), the project's own
    // (moga.json "tokens"), then the style's and TASTE.md's
    return memo(
      `tokens${withOwn ? '' : '-kit'}:` + this.dir,
      () => this.tokenFiles(),
      () => {
        const file = withOwn && this.config.tokens && path.resolve(this.dir, this.config.tokens);
        const own = file && fs.existsSync(file) ? readJSON(file) : {};
        return MG.mergeTokens(readJSON(KIT_TOKENS), readJSON(VIDEO_TOKENS), sitesTokens(this.dir), own, this.taste().tokens);
      },
    );
  }
  // What the stage needs from the taste, folded into a doc: the colour scheme (the doc's own meta wins) and the
  // motion presets (a doc's own presets win).
  private withTaste(doc: Doc): Doc {
    const t = this.taste();
    const scheme = { ...(t.seed ? { seed: t.seed } : {}), ...(t.variant ? { variant: t.variant } : {}) };
    return { ...doc, meta: { ...scheme, ...doc.meta }, motion: { ...t.motion, ...doc.motion } };
  }
  // the components a layer can use: the project's own (components/<tag>/), M3 Expressive's among them once imported
  components(): Components {
    return memo(
      'components:' + this.dir,
      () => walk(path.join(this.dir, 'components')),
      () => projectSchemas(this.dir),
    );
  }
  /** The project's own components a stage doc uses, carried in it so the stage can load them wherever it runs. */
  withStageComponents(doc: Doc): Doc {
    const components = stageComponents(this.dir, doc);
    return components ? { ...doc, components } : doc;
  }
  /** A doc as the stage takes it: the project components it uses carried in it, its files by their current paths. */
  withStage(doc: Doc): Doc {
    return this.onlyLinked(resolveMedia(this.dir, this.withStageComponents(doc)));
  }
  /** A video elsewhere on disk is served only while it is linked (stage-server.ts, /footage): one that is not, the stage
   * draws nothing of, so its doc names none, and its frames' keys change when it is linked or let go. A path from the
   * project's own folder (/media/…) is the project's, there yet or still to come. */
  private onlyLinked(doc: Doc): Doc {
    const linked = (this.config.references ?? []).map((r) => path.resolve(this.dir, r));
    const off = (l: Layer): Layer => {
      const src = l.props?.src;
      const shown = !(
        l.type === 'video' &&
        typeof src === 'string' &&
        path.isAbsolute(src) &&
        !linked.includes(path.resolve(src)) &&
        !src.startsWith('/media/') &&
        !fs.existsSync(path.join(this.dir, src))
      );
      const { src: _src, ...props } = l.props ?? {};
      return { ...l, ...(shown ? {} : { props }), ...(l.elements ? { elements: l.elements.map(off) } : {}) };
    };
    const each = (d: Doc): Doc => ({
      ...d,
      elements: (d.elements ?? []).map(off),
      ...(d.precomps ? { precomps: Object.fromEntries(Object.entries(d.precomps).map(([k, v]) => [k, each(v)])) } : {}),
    });
    return each(doc);
  }
  file(kind: Kind, name: string): string {
    checkName(name, kind === 'assets' ? 'asset' : 'composition');
    return path.join(this.dir, kind, name + '.json');
  }
  list(kind: Kind): string[] {
    const d = path.join(this.dir, kind);
    return fs.existsSync(d)
      ? fs
          .readdirSync(d)
          // a TSX composition's graph view places (<name>.graph.json, core/node-places.ts) are not a composition
          .filter((f) => f.endsWith('.json') && !f.endsWith('.graph.json'))
          .map((f) => f.slice(0, -5))
          .sort()
      : [];
  }
  get(kind: 'assets', name: string): Asset;
  get(kind: 'compositions', name: string): Doc;
  get(kind: Kind, name: string): Asset | Doc {
    const f = this.file(kind, name);
    if (!fs.existsSync(f)) throw new Error(this.missing(kind, name));
    noteRead(f);
    const was = stamp(f);
    let v = readJSON(f);
    // a version 1 composition (scenes) is read as elements and groups; it is written as version 2 by the next edit
    if (kind === 'compositions') v = MG.migrate(v);
    // a file named by its path is named by its id (media-ids.ts), written so at once: the path stops holding when the
    // file moves. A read outside the project's lock (the Studio showing it) writes it back only while the file is still
    // what it read: a change in another process that wrote it meanwhile is never put back to what was read before.
    const write = () => inChange(this.dir) || stamp(f) === was;
    const named = mediaIds(this.dir, v, this.config.references ?? []);
    if (named !== v) {
      v = named;
      if (write()) writeJSON(f, v);
    }
    if (kind === 'compositions' && 'notes' in v) {
      const doc = this.absorbNotes(name, v);
      // the file is rewritten only when it held notes to move (an empty list is left for the next save to drop)
      if (v.notes?.length && write()) writeJSON(f, doc);
      return doc;
    }
    return v;
  }
  /** Why there is no such asset or composition, with what there is: a model often names an element (a nested composition
   * or a layer) instead. */
  private missing(kind: Kind, name: string): string {
    const what = kind === 'assets' ? 'asset' : 'composition';
    const there = this.list(kind);
    const holder = kind === 'compositions' ? this.holderOf(name) : undefined;
    return `${what} "${name}" not found${holder ? `; "${name}" is an element of composition "${holder}" (pass composition "${holder}", element "${name}")` : ''}. ${there.length ? `The ${kind}: ${there.slice(0, 20).join(', ')}${there.length > 20 ? ', …' : ''}` : `The project has no ${kind}`}`;
  }
  /** The composition that has an element with this id (none when it is a composition itself, or in none). */
  holderOf(id: string): string | undefined {
    if (this.list('compositions').includes(id)) return undefined;
    return this.list('compositions').find((c) => {
      try {
        return !!MG.findElement(MG.migrate(readJSON(this.file('compositions', c))), id);
      } catch {
        return false;
      }
    });
  }
  put<T>(kind: Kind, name: string, value: T): T {
    const given = kind === 'compositions' && value && typeof value === 'object' && 'notes' in value ? (this.absorbNotes(name, value as Doc) as T) : value;
    // named by id as it is written, as get does on read: a file written with a path and named by id on the next read
    // would be a change outside MOGA, which empties what there is to redo after an undo brings such a path back
    const v = mediaIds(this.dir, given, this.config.references ?? []);
    if (kind === 'compositions' && this.config.compositionFiles) {
      const doc = MG.migrate(v as Doc);
      if (doc.elements?.some(MG.isGroup)) return putCompositionFiles(this, name, doc) as T;
    }
    writeJSON(this.file(kind, name), v);
    return v;
  }
  /** A composition's notes, moved into the library as feedback records (one each, kept if already there). */
  private absorbNotes(name: string, doc: Doc): Doc {
    const { notes, ...rest } = doc;
    for (const n of notes || []) {
      const f = path.join(this.dir, 'library', 'examples', n.id + '.json');
      if (!fs.existsSync(f)) writeJSON(f, recordOfNote(name, n));
    }
    return rest;
  }
  remove(kind: Kind, name: string): void {
    checkWrite(this.file(kind, name));
    fs.rmSync(this.file(kind, name));
  }
  assets(): Record<string, Asset> {
    return Object.fromEntries(this.list('assets').map((n) => [n, this.get('assets', n)]));
  }

  // ---- languages: documents are written in the source language; locales/<lang>.json translate them
  get sourceLang(): string {
    return this.config.lang || 'zh';
  }
  langs(): string[] {
    const d = path.join(this.dir, 'locales');
    const more = fs.existsSync(d)
      ? fs
          .readdirSync(d)
          .filter((f) => f.endsWith('.json'))
          .map((f) => f.slice(0, -5))
      : [];
    return [this.sourceLang, ...more.filter((l) => l !== this.sourceLang).sort()];
  }
  localeFile(lang: string): string {
    if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang)) throw new Error(`invalid language "${lang}" (BCP 47, e.g. en, ja, zh-TW)`);
    return path.join(this.dir, 'locales', lang + '.json');
  }
  messages(lang: string): Messages {
    const f = this.localeFile(lang);
    return fs.existsSync(f) ? readJSON(f) : {};
  }
  putMessages(lang: string, m: Messages): void {
    writeJSON(this.localeFile(lang), Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b))));
  }
  // The doc in a language; the source language (or none) returns it unchanged.
  localize(doc: Doc, lang?: string): Doc {
    if (!lang || lang === this.sourceLang) return doc;
    if (!this.langs().includes(lang)) throw new Error(`no translations for "${lang}" (add locales/${lang}.json; languages: ${this.langs().join(', ')})`);
    return translate(doc, this.components(), this.messages(lang)).doc;
  }

  // The stage runs a single self-contained doc: inline the assets a composition uses.
  stageDoc(composition: string, lang?: string): Doc {
    const pinned = this.pins.get(composition);
    // a pin is already in its language
    if (pinned) return structuredClone(pinned.doc);
    return this.stageDocOf(this.get('compositions', composition), this.assets(), lang, composition);
  }
  /** The stage doc of a composition and the assets as given (an older version of them, from the history). */
  stageDocOf(doc: Doc, assets: Record<string, Asset>, lang?: string, self?: string): Doc {
    // the stage loads files by their paths now: media ids resolved
    return this.withStage(
      this.withPrecomps(
        this.localize(this.withTaste({ ...doc, meta: this.withFonts(doc.meta), assets: { ...assets, ...doc.assets } }), lang),
        assets,
        lang,
        self,
      ),
    );
  }
  // the project's own fonts (fonts/fonts.css) and the kept sites', so a text layer can name one and an html layer draws in it
  private withFonts(meta: Doc['meta']): Doc['meta'] {
    const own = projectSheet(this.dir);
    const fonts = [...(own ? [own] : []), ...listSites(this.dir).flatMap((s) => (s.fonts ? [s.fonts] : []))];
    return fonts.length ? { ...meta, fonts } : meta;
  }
  // An asset previewed alone: one scene, centred, long enough for its entrance to settle.
  assetDoc(name: string, lang?: string, a?: Asset): Doc {
    return this.withStage(this.withPrecomps(this.localize(this.assetDocSource(name, a), lang), this.assets(), lang));
  }
  /**
   * The compositions a stage doc nests (composition layers, at any depth), each as its own stage doc in the same
   * language, in one map on the doc (doc.precomps). A composition that nests itself, directly or through others, is
   * refused; one that does not exist is left out (lint names it).
   */
  withPrecomps(doc: Doc, assets: Record<string, Asset>, lang?: string, self?: string): Doc {
    const precomps: Record<string, Doc> = Object.create(null);
    const have = new Set(this.list('compositions'));
    const visit = (d: Doc, chain: string[]) => {
      for (const name of MG.nestedNames(d)) {
        if (chain.includes(name)) throw new Error(`composition "${name}" nests itself: ${[...chain, name].join(' → ')}`);
        if (!have.has(name) || precomps[name]) continue;
        const own = this.get('compositions', name);
        precomps[name] = this.localize(this.withTaste({ ...own, assets: { ...assets, ...own.assets } }), lang);
        visit(precomps[name], [...chain, name]);
      }
    };
    visit(doc, self ? [self] : []);
    return Object.keys(precomps).length ? { ...doc, precomps } : doc;
  }
  assetDocSource(name: string, a: Asset = this.get('assets', name)): Doc {
    const tokens = MG.flattenTokens(this.tokens());
    const c = MG.compile(this.withTaste({ meta: { duration: 1 }, elements: [{ id: name, use: name }], assets: { [name]: a } }), this.tokens());
    let settle = 0;
    for (const seg of c.groups[0].layers[0].anim) {
      const ref = seg.ease || '{md.sys.motion.spring.standard.spatial.default}';
      const t = tokens[String(ref).slice(1, -1)];
      settle = Math.max(settle, seg.at + (t ? MG.settleTime(t.value.stiffness, t.value.damping) : 0.5));
    }
    const end = Math.max(2, Math.ceil((settle + 1.2) * 30) / 30);
    const preview = a.preview || {};
    return this.withTaste({
      version: MG.DOC_VERSION,
      meta: { title: name, width: 1920, height: 1080, fps: 30, duration: end, background: preview.background || '{md.sys.color.surface}' },
      assets: { [name]: a },
      elements: [{ id: name, use: name, props: { x: 960, y: 540, ...preview.props } }],
    });
  }
  /** A composition or an asset compiled, kept until a file it can be made from changes (shared: never change it). */
  compiled(target: Target): Compiled {
    const key = `compiled:${this.dir}:${target.asset !== undefined ? 'asset:' + target.asset : 'composition:' + target.composition}:${target.lang ?? ''}`;
    const make = () => {
      const doc = target.asset !== undefined ? this.assetDoc(target.asset, target.lang) : this.stageDoc(target.composition, target.lang);
      return MG.compile(doc, this.tokensFor(target.composition));
    };
    // a pin is this Project's own, frozen as it was
    return this.isPinned(target.composition) ? make() : memo(key, () => this.inputs(), make);
  }
}

// RFC 6902 subset (add, replace, remove, test) so agents can make surgical edits. In a list, a step may name an item by
// its id instead of its index (/elements/team/elements/card1/props/x): what a person points at, and what elements_at answers.
// An element's id alone finds it at any depth (/elements/card1/props/x), as every other tool finds it.
export type PatchOp = { op: 'add' | 'replace' | 'remove' | 'test'; path: string; value?: unknown };
const idOf = (v: unknown) => (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : undefined);
/** A path step in a list: its index, or the index of the item with that id; -1 when there is none. */
function step(list: unknown[], k: string): number {
  if (/^\d+$/.test(k)) return Number(k);
  return list.findIndex((v) => idOf(v) === k);
}
/** The list of elements, at any depth below this one, that holds the element with that id (ids are unique in a
 * composition, so /elements/headline/props/y finds headline inside the composition nested around it). */
function holding(list: unknown[], id: string): unknown[] | undefined {
  for (const v of list) {
    const inner = v && typeof v === 'object' ? (v as { elements?: unknown }).elements : undefined;
    if (!Array.isArray(inner)) continue;
    if (inner.some((x) => idOf(x) === id)) return inner;
    const deeper = holding(inner, id);
    if (deeper) return deeper;
  }
  return undefined;
}
/** Why a step of a patch path is not there, with what is. */
function missing(path: string, at: string[], k: string, parent: unknown): Error {
  const where = '/' + at.join('/');
  const there = Array.isArray(parent) ? parent.map((v, n) => idOf(v) ?? String(n)) : parent && typeof parent === 'object' ? Object.keys(parent) : [];
  return new Error(
    `patch path ${path} does not exist: nothing at "${k}" under ${where === '/' ? 'the top' : where}${there.length ? ` (there: ${there.slice(0, 30).join(', ')}${there.length > 30 ? ', …' : ''})` : ''}`,
  );
}
export function applyPatch<T>(doc: T, ops: PatchOp[]): T {
  const out = structuredClone(doc);
  for (const op of ops) {
    const keys = op.path
      .split('/')
      .slice(1)
      .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = keys.pop() ?? '';
    // JSON documents are untyped trees here; the result is validated by compiling it
    let parent: any = out;
    const at: string[] = [];
    for (const k of keys) {
      // an element named by id where it is nested deeper than the path says
      if (Array.isArray(parent) && at.at(-1) === 'elements' && step(parent, k) < 0 && !/^\d+$/.test(k)) parent = holding(parent, k) ?? parent;
      const key = Array.isArray(parent) ? step(parent, k) : k;
      if (parent?.[key] === undefined) throw missing(op.path, at, k, parent);
      parent = parent[key];
      at.push(k);
    }
    if (Array.isArray(parent) && at.at(-1) === 'elements' && last !== '-' && !/^\d+$/.test(last) && step(parent, last) < 0)
      parent = holding(parent, last) ?? parent;
    const idx: any = Array.isArray(parent) ? (last === '-' ? parent.length : step(parent, last)) : last;
    if (Array.isArray(parent) && idx < 0) throw missing(op.path, at, last, parent);
    if (op.op === 'add') {
      if (Array.isArray(parent)) parent.splice(idx, 0, op.value);
      else parent[idx] = op.value;
    } else if (op.op === 'replace') {
      if (!(idx in parent)) {
        const e = missing(op.path, at, last, parent);
        // RFC 6902: replace needs the key to be there; a new one is set with add
        throw Array.isArray(parent)
          ? e
          : new Error(`${e.message}; "replace" needs a value already there; "add" sets one (e.g. a prop the layer takes from its asset), or use set_props`);
      }
      parent[idx] = op.value;
    } else if (op.op === 'remove') {
      if (Array.isArray(parent)) parent.splice(idx, 1);
      else delete parent[idx];
    } else if (op.op === 'test') {
      if (JSON.stringify(parent[idx]) !== JSON.stringify(op.value)) throw new Error(`patch test failed at ${op.path}`);
    } else throw new Error(`unsupported patch op ${op.op}`);
  }
  return out;
}
