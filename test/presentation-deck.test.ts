import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, frameRange } from '../core/core.ts';
import type { Doc } from '../core/types.ts';
import { deckHtml, deckPages, portableDeck } from '../ops/presentation-deck.ts';

import { doc } from './presentation-deck-fixture.ts';

test('page boundaries are separate from elements and never include one-past-end', () => {
  const c = compile(doc, {});
  const r = frameRange(c);
  assert.deepEqual(deckPages(c, r), [
    { from: 0, to: 40 },
    { from: 40, to: 80 },
  ]);
  assert.deepEqual(deckPages(c, r, ['20f', 3]), [
    { from: 0, to: 20 },
    { from: 20, to: 60 },
    { from: 60, to: 80 },
  ]);
  assert.throws(() => deckPages(c, r, [2, 2]), /distinct, increasing/);
  assert.throws(() => deckPages(c, r, [0, 2]), /inside/);
  assert.throws(() => deckPages(c, r, [4]), /inside/);
});

test('portable deck serializes data safely, never embeds executable project components or footage', () => {
  const c = compile(doc, {});
  const d = portableDeck(c, { ...doc, assets: { unrelated: { type: 'text', props: { text: 'UNRELATED PRIVATE ASSET' } } } }, {}, deckPages(c, frameRange(c)));
  const html = deckHtml(d, doc.meta!.title!);
  assert.match(html, /script-src 'sha256-[\w/+=]+'/);
  assert.doesNotMatch(html, /<video\b|data:video\/|<script>window\.injected|UNRELATED PRIVATE ASSET/);
  assert.match(html, /原动画第一页/);
  const withVideo: Doc = { ...doc, elements: [{ id: 'unsupported', type: 'video', props: { src: 'movie.mp4' } }] };
  assert.throws(() => portableDeck(compile(withVideo, {}), withVideo, {}, d.pages), /unsupported \(video\)/);
});
