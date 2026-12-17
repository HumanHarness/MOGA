// One look per kind (studio/features/node-look.ts): every kind in the fixtures has an icon, a node's colour is its
// box header's (what it gives out; none for Draw, Output, notes, sections and layers), and notes have their own icon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { nodeIcon, nodeLabel } from '../studio/features/node-look.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const el = (tag: string, attrs: Record<string, string> = {}): TsxEl => ({ id: tag.toLowerCase(), tag, attrs, children: [] });

test('each kind has its icon and its header colour', () => {
  assert.equal(nodeIcon(el('Note')), 'sticky-note');
  assert.equal(nodeIcon(el('Section')), 'frame');
  assert.equal(nodeIcon(el('Rect')), 'square');
  // a camera and a null take the same icon in the timeline, the properties panel, menus and tabs (labels.ts reads it here)
  assert.equal(nodeIcon(el('Camera')), 'movie-camera');
  assert.equal(nodeLabel(el('Camera')), 'red');
  assert.equal(nodeIcon(el('Null')), 'crosshair');
  assert.equal(nodeIcon(el('Blur', { in: '{ref("a")}' })), 'droplet');
  assert.equal(nodeIcon(el('Vignette', { in: '{ref("a")}' })), 'wand-sparkles');
  assert.equal(nodeLabel(el('Rect', { fill: '"#fff"' })), 'amber');
  assert.equal(nodeLabel(el('Rect')), 'teal');
  assert.equal(nodeLabel(el('Blur', { in: '{ref("a")}' })), 'green');
  for (const tag of ['Draw', 'Output', 'Note', 'Section', 'Layer']) assert.equal(nodeLabel(el(tag)), null);
});

test('every element of the fixtures has an icon other than the fallback', () => {
  const dir = path.join(REPO, 'engine/fixture/source');
  const seen = new Set<string>();
  const walk = (els: TsxEl[]) => els.forEach((e) => (seen.add(e.tag), walk(e.children)));
  for (const f of ['layers.tsx']) walk(parseTsx(fs.readFileSync(path.join(dir, f), 'utf8')).root);
  for (const tag of seen) if (tag !== 'Composition') assert.notEqual(nodeIcon(el(tag, tag === 'Grade' ? { in: '{x}' } : {})), 'box', tag);
});
