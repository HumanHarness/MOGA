// An element's main colours from its props (core/element-colors.ts): the dots after its name in the Studio's element
// list and toolbar chips.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorsIn, elementColors } from '../core/element-colors.ts';

const TOKENS: Record<string, { value: string; dark?: string }> = {
  'md.sys.color.primary': { value: '#415f91', dark: '#aac7ff' },
  'md.sys.color.on-surface': { value: '#191c20', dark: '#e2e2e9' },
  'md.sys.color.tertiary': { value: '#705575', dark: '#ddbce0' },
};
const theme = (th: 'light' | 'dark') => (ref: string) => {
  const t = TOKENS[ref.slice(1, -1)];
  return t && (th === 'dark' && t.dark !== undefined ? t.dark : t.value);
};
const light = theme('light');

test('a shape is its fill, then its stroke; a text its colour, a token in the theme shown', () => {
  assert.deepEqual(elementColors({ type: 'shape', props: { fill: '#ff0000' } }, light), ['#ff0000']);
  assert.deepEqual(
    elementColors(
      {
        type: 'shape',
        props: { stroke: '{md.sys.color.primary}', fill: '#ff0000' },
      },
      light,
    ),
    ['#ff0000', '#415f91'],
  );
  assert.deepEqual(
    elementColors(
      {
        type: 'text',
        props: { text: '#1 pick', color: '{md.sys.color.on-surface}' },
      },
      light,
    ),
    ['#191c20'],
  );
  assert.deepEqual(elementColors({ type: 'text', props: { color: '{md.sys.color.on-surface}' } }, theme('dark')), ['#e2e2e9']);
});

test('a gradient is its stops, a component its colour props; three at most, each once', () => {
  assert.deepEqual(colorsIn('linear-gradient(90deg, {md.sys.color.primary} 0%, rgba(255, 0, 0, 0.5) 50%, #00ff00)', light), [
    '#415f91',
    'rgba(255, 0, 0, 0.5)',
    '#00ff00',
  ]);
  const card = {
    type: 'component',
    props: {
      tag: 'stat-tile',
      attrs: { label: 'Users', tone: '{md.sys.color.tertiary}' },
      'attr:color': '{md.sys.color.primary}',
      'attr:ring': '#415f91',
    },
  };
  assert.deepEqual(elementColors(card, light), ['#415f91', '#705575']);
  const many = {
    type: 'shape',
    props: {
      fill: 'linear-gradient(#111111, #222222, #333333, #444444)',
      stroke: '#555555',
    },
  };
  assert.deepEqual(elementColors(many, light), ['#111111', '#222222', '#333333']);
});

test('what shows no colour of its own has none: an image, a nested composition, a clear fill', () => {
  assert.deepEqual(elementColors({ type: 'image', props: { src: '/media/a.png', fill: '#ff0000' } }, light), []);
  assert.deepEqual(elementColors({ type: 'composition', props: { composition: 'intro' } }, light), []);
  assert.deepEqual(
    elementColors(
      {
        type: 'shape',
        props: { fill: 'rgba(0, 0, 0, 0)', stroke: '#ff000000' },
      },
      light,
    ),
    [],
  );
  assert.deepEqual(elementColors({ type: 'shape', props: { fill: '{md.sys.color.unknown}' } }, light), []);
});
