// Prepare a live stage document without changing the currently visible view.
import { layersOf } from '../core/core.ts';
import type { Compiled, Doc, Layer } from '../core/types.ts';
import { loadCubes } from './adjust.ts';
import { loadFonts } from './fonts-load.ts';
import { loadComponents } from './own-components.ts';

type Phase = 'Preparing' | 'Prepared' | 'Replacing' | 'WaitingFirstPaint' | 'Showing' | 'Failed';
type Load = { phase: Phase };

/** One owner may install or acknowledge a stage. Playing and seeking may change during that load without
 * changing its ownership. A newer load can take ownership in any phase, including first paint. */
export class StageLoads {
  private latest?: Load;
  private visible?: Load;

  begin(isCurrent: () => boolean) {
    const load: Load = { phase: 'Preparing' };
    this.latest = load;
    const current = () => this.latest === load && isCurrent();
    const move = (from: Phase, to: Phase) => {
      if (!current() || load.phase !== from) return false;
      load.phase = to;
      return true;
    };
    return {
      current,
      canReuse: () => this.visible?.phase === 'Showing',
      prepared: () => move('Preparing', 'Prepared'),
      replacing: () => move('Prepared', 'Replacing'),
      installed: () => {
        if (!move('Prepared', 'WaitingFirstPaint') && !move('Replacing', 'WaitingFirstPaint')) return false;
        this.visible = load;
        return true;
      },
      painted: () => move('WaitingFirstPaint', 'Showing'),
      fail: () => {
        if (current() && load.phase !== 'Showing') load.phase = 'Failed';
      },
    };
  }
}

const param = (key: string) => key.startsWith('param:');
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  return fields(a, b, new Set());
}

function fields(a: object, b: object, skip: ReadonlySet<string>): boolean {
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>;
  for (const k of Object.keys(x)) if (!skip.has(k) && !same(x[k], y[k])) return false;
  for (const k of Object.keys(y)) if (!skip.has(k) && !Object.hasOwn(x, k) && y[k] !== undefined) return false;
  return true;
}

/** Only the values a code page reads (defaults and keyframes), not its box, source, components, or media.
 * Compare the actual JSON values, without serializing copies of potentially large inlined code and media.
 * Identical documents still reload: a refresh can mean a project file changed at the same path. */
export function onlyCodeParams(old: Compiled, next: Compiled): boolean {
  let changed = false;
  const docs = new Set(['elements', 'precomps']);
  const groups = new Set(['elements']);
  const codeFields = new Set(['elements', 'props', 'anim']);
  const layer = (a: Layer, b: Layer, assets: Doc['assets']): boolean => {
    const isCode = (a.type ?? (a.use && assets?.[a.use]?.type)) === 'code';
    if (!fields(a, b, isCode ? codeFields : groups)) return false;
    if (isCode) {
      const x = a.props ?? {},
        y = b.props ?? {};
      const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
      for (const k of keys) {
        if (same(x[k], y[k])) continue;
        if (!param(k)) return false;
        changed = true;
      }
      const aa = a.anim ?? [],
        bb = b.anim ?? [];
      if (
        !same(
          aa.filter((key) => !param(key.prop)),
          bb.filter((key) => !param(key.prop)),
        )
      )
        return false;
      changed ||= !same(aa, bb);
    }
    return layers(a.elements, b.elements, assets);
  };
  const layers = (a: Layer[] = [], b: Layer[] = [], assets: Doc['assets']): boolean => a.length === b.length && a.every((l, i) => layer(l, b[i]!, assets));
  const doc = (a: Doc, b: Doc): boolean => {
    if (!fields(a, b, docs) || !layers(a.elements, b.elements, a.assets)) return false;
    const x = a.precomps ?? {},
      y = b.precomps ?? {};
    return Object.keys(x).length === Object.keys(y).length && Object.keys(x).every((k) => !!y[k] && doc(x[k]!, y[k]!));
  };
  return same(old.tokens, next.tokens) && doc(old.doc, next.doc) && changed;
}

export async function prepareStage(next: Compiled, local: (src: string) => string) {
  const docs = [next, ...Object.values(next.nested ?? {})];
  const luts = docs.flatMap((c) =>
    layersOf(c)
      .filter((l) => l.type === 'adjustment' && l.props.lut)
      .map((l) => String(l.props.lut)),
  );
  const [components, cubes] = await Promise.all([loadComponents(next), loadCubes(luts, local)]);
  return { components, cubes };
}

export const FONTS: Record<string, string> = {
  sans: '',
  serif: "'Noto Serif', 'Noto Sans SC', serif",
  mono: "'JetBrains Mono', 'Noto Sans SC', monospace",
  // M3 Expressive's own face (runtime/m3e.css): a variable font, so fontWeight can move smoothly from 1 to 1000
  flex: "'Google Sans Flex Variable', 'Noto Sans SC', sans-serif",
};

// An "html" layer shows a frozen piece of a website: fetched once, with its own pictures pointed at the project.
const frozenHtml = new Map<string, Promise<string>>();
async function fillHtml(e: HTMLElement, src: string, local: (src: string) => string) {
  if (!frozenHtml.has(src))
    frozenHtml.set(
      src,
      fetch(local(src))
        .then((r) => (r.ok ? r.text() : ''))
        .then((h) => h.replace(/(["(])\/sites\//g, '$1../sites/'))
        .catch(() => ''),
    );
  const f = e.firstElementChild as HTMLElement;
  f.innerHTML = await frozenHtml.get(src)!;
  const root = f.firstElementChild as HTMLElement | null;
  e.dataset.w = String(parseFloat(root?.style.width || '') || 0);
  // the blocks a build reveals: down through single-child wrappers to the first level with several children
  let box = root;
  while (box && box.children.length === 1) box = box.firstElementChild as HTMLElement;
  (e as HTMLElement & { _blocks?: HTMLElement[] })._blocks = box ? ([...box.children] as HTMLElement[]) : [];
  await Promise.all([...f.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
}

export async function finishStage(stage: HTMLElement, C: Compiled, local: (src: string) => string, step: () => void, current: () => boolean) {
  const docs = [C, ...Object.values(C.nested || {})];
  // a kept site's own fonts, then its frozen pieces
  for (const href of new Set(docs.flatMap((c) => c.meta.fonts ?? []))) {
    if (document.querySelector(`link[data-fonts="${href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = local(href);
    link.dataset.fonts = href;
    const done = new Promise((r) => (link.onload = link.onerror = r));
    document.head.appendChild(link);
    await done;
    if (!current()) return;
  }
  await Promise.all([...stage.querySelectorAll<HTMLElement>('.layer.html[data-src]')].map((e) => fillHtml(e, e.dataset.src!, local)));
  await loadFonts(docs, FONTS);
  if (!current()) return;
  step();
  await Promise.all([...stage.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  step();
}

/** A time box for a first-paint fallback. A fast paint cancels the clock instead of leaving a polling loop. */
export async function within(paint: Promise<void>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([paint, new Promise<void>((done) => (timer = setTimeout(done, Math.max(0, ms))))]);
  } finally {
    clearTimeout(timer);
  }
}
