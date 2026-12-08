// A presentation keeps the composition's clock. Page breaks only bound playback; they never cut up the document.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { docLayers, layersOf, toFrames } from '../core/core.ts';
import type { Compiled, Doc, Range, Time, TokenTree } from '../core/types.ts';
import { REPO } from './project.ts';
import { sandboxDeck, usedDeckComponents } from './presentation-deck-components.ts';
import type { DeckMedia } from './presentation-deck-media.ts';

export type DeckStage = { css: string; script: string };
export type Page = { from: number; to: number };
export type Deck = { doc: Doc; tokens: TokenTree; pages: Page[]; theme: 'light' | 'dark'; media?: DeckMedia };

export function deckPages(c: Compiled, range: Range, breaks?: Time[]): Page[] {
  const { fromFrame: from, toFrame: to } = range;
  const nested = c.groups.filter((g) => g.parent === '' && !g.shared);
  const sequential =
    nested.length > 1 &&
    nested[0]!.startFrame === 0 &&
    nested.at(-1)!.endFrame === c.frames &&
    nested.every((g, i) => g.startFrame < g.endFrame && (!i || nested[i - 1]!.endFrame === g.startFrame));
  const middle = breaks
    ? breaks.map((value) => Math.round(toFrames(value, c.meta.fps, c.meta.bpm)))
    : sequential
      ? nested.map((g) => g.startFrame).filter((f) => f > from && f < to)
      : [];
  const cuts = [from, ...middle, to];
  if (cuts.some((f, i) => !Number.isSafeInteger(f) || (i > 0 && f <= cuts[i - 1]!)))
    throw new Error('page breaks must be distinct, increasing frames strictly inside the selected range');
  return cuts.slice(0, -1).map((f, i) => ({ from: f, to: cuts[i + 1]! }));
}

export function portableDeck(
  c: Compiled,
  source: Doc,
  tokens: TokenTree,
  pages: Page[],
  theme?: 'light' | 'dark',
  options: { allowComponents?: boolean; media?: DeckMedia } = {},
): Deck {
  const components = usedDeckComponents(c, source, options.allowComponents);
  const supported = new Set(['text', 'shape', 'composition', ...(options.media ? ['audio', 'video'] : []), ...(components ? ['component'] : [])]);
  const unsupported = [c, ...Object.values(c.nested ?? {})].flatMap((d) => [
    ...(!options.media && d.meta.sounds?.length ? ['composition audio'] : []),
    ...(d.meta.fonts?.length ? ['linked fonts'] : []),
    ...layersOf(d)
      .filter((l) => !supported.has(l.type))
      .map((l) => l.id + ' (' + l.type + ')'),
  ]);
  if (unsupported.length) throw new Error('Unsupported in HTML deck: ' + [...new Set(unsupported)].join(', '));
  const clean = (d: Doc): Doc => {
    const used = new Set(docLayers(d).flatMap(({ layer }) => (layer.use ? [layer.use] : [])));
    return {
      ...d,
      notes: undefined,
      components: undefined,
      assets:
        d.assets &&
        Object.fromEntries(
          Object.entries(d.assets).flatMap(([n, a]) => (used.has(n) ? [[n, { type: a.type, props: a.props, anim: a.anim, motion: a.motion }]] : [])),
        ),
      precomps: d.precomps && Object.fromEntries(Object.entries(d.precomps).map(([n, comp]) => [n, clean(comp)])),
    };
  };
  return { doc: { ...clean(source), components }, tokens, pages, theme: theme ?? c.meta.theme ?? 'light', media: options.media };
}

let stageBundle: DeckStage | undefined;
/** The desktop/CLI builds on demand; the web build bundles this once for the browser engine. */
export function deckStage(): DeckStage {
  if (stageBundle) return stageBundle;
  const mod = (
    globalThis as { process?: { getBuiltinModule?: (m: string) => { createRequire?: (u: string) => (id: string) => unknown } } }
  ).process?.getBuiltinModule?.('node:module');
  const require = mod?.createRequire?.(import.meta.url);
  if (!require) throw new Error('HTML deck export currently needs the MOGA CLI or desktop app, not Web Studio');
  const { buildSync } = require('esbuild') as typeof import('esbuild');
  const script = buildSync({
    stdin: { contents: 'import "./runtime/runtime.ts"; import "./runtime/deck-player.ts";', resolveDir: REPO },
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    format: 'iife',
    minify: true,
    write: false,
  }).outputFiles[0]!.text.replace(/<\/script/gi, '<\\/script');
  const css = fs.readFileSync(path.join(REPO, 'runtime/stage.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)?.[1];
  if (!css) throw new Error('MOGA stage styles are missing');
  return (stageBundle = { css, script });
}

export function deckHtml(deck: Deck, title: string, built: DeckStage = deckStage()): string {
  const { css: stage, script: js } = built;
  const hash = createHash('sha256').update(js).digest('base64');
  const htmlText = title.replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[x]!);
  // Serialize data in its own nonexecuting script; a title or text element cannot close the tag.
  const json = JSON.stringify(deck).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'${deck.doc.components ? ' blob:' : ''};${deck.media ? ' media-src blob:;' : ''} style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${htmlText}</title>
<style>${stage}
html,body{background:#131718;color:#e6eeeb;color-scheme:dark}
body{display:grid;grid-template-rows:minmax(0,1fr) auto;font:15px/1.4 system-ui,sans-serif;}
#deck-window{position:relative;overflow:hidden;min-height:0}
#stage{font-family:Roboto,Arial,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif}
nav{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.65rem;padding:.75rem;background:#202a27}
button{font:inherit;color:inherit;background:#30433b;border:1px solid #5c7469;padding:.45rem .8rem;border-radius:.45rem;cursor:pointer}
button:disabled{opacity:.45;cursor:default}button:focus-visible{outline:2px solid #d3f2b7;outline-offset:3px}
#deck-page{font-variant-numeric:tabular-nums;min-width:3.5rem;text-align:center}
</style></head><body>
<main id="deck-window" aria-label="${htmlText.replace(/"/g, '&quot;')}"><div id="stage"></div></main>
<nav aria-label="演示控制"><button id="deck-prev" disabled>上一页</button><output id="deck-page" aria-live="polite"></output><button id="deck-next" disabled>下一页</button><button id="deck-play" disabled>播放</button><button id="deck-replay" disabled>重播</button><output id="deck-status" role="status"></output></nav>
<script id="deck-data" type="application/json">${json}</script><script>${js}</script>
</body></html>\n`;
  return deck.doc.components ? sandboxDeck(html, title) : html;
}
