// The Studio's key presets (studio/presets/keys/*.json, studio/key-presets.ts; #2167): each names only MOGA's actions,
// lists every action of the scopes it covers (null where the product has no key), writes keys the keymap reads, and
// never puts two actions on one key where they would meet, on any platform.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CHOICES,
  clashes,
  keysIn,
  keysOn,
  migrate,
  presetKeys,
  takes,
  SCOPES,
  scopesHere,
  scopesOf,
  slot,
  type Preset,
  type Scope,
} from '../studio/key-presets.ts';

const DIR = path.join(import.meta.dirname, '../studio/presets/keys');
const PRESETS: Record<string, Preset> = Object.fromEntries(
  fs.readdirSync(DIR).map((f) => [path.basename(f, '.json'), JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as Preset]),
);
const MOGA = PRESETS.moga!;
const PLATFORMS = [
  { web: false, apple: true },
  { web: false, apple: false },
  { web: true, apple: true },
  { web: true, apple: false },
];
/** What the keymap reads (nsh-core keymap.rs): modifiers, then one US-layout character or a named key. */
const KEY =
  /^((mod|ctrl|alt|shift|cmd)\+)*([a-z0-9`\-=[\]\\;',./]|space|enter|escape|tab|backspace|delete|up|down|left|right|home|end|pageup|pagedown|plus|minus|f([1-9]|1\d|2[0-4]))$/;
/** One keystroke however it is written (`plus` is `=`), modifiers in one order. */
const canon = (k: string) => {
  const parts = k.split('+');
  const key = parts
    .pop()!
    .replace(/^plus$/, '=')
    .replace(/^minus$/, '-');
  return [...parts.sort(), key].join('+');
};

test('New composition keeps Shift+N across desktop and web, distinct from New window', () => {
  for (const os of PLATFORMS) {
    assert.equal(keysIn('all', 'new-composition', PRESETS, {}, {}, os), 'shift+n');
    assert.equal(keysIn('all', 'new-window', PRESETS, {}, {}, os), 'mod+shift+n');
  }
});

test('every preset file is offered, and every offered preset has a file', () => {
  const offered = new Set(Object.values(CHOICES).flat());
  assert.deepEqual([...offered].sort(), Object.keys(PRESETS).sort());
});

test("MOGA's keys name every action of the Studio, each once per scope", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, '../studio/shortcuts.ts'), 'utf8');
  const actions = fs.readFileSync(path.join(import.meta.dirname, '../studio/track-actions.ts'), 'utf8');
  const ids = new Set([...source.matchAll(/\bid: '([a-z0-9-]+)'/g), ...actions.matchAll(/\baction\('([a-z0-9-]+)'/g)].map((m) => m[1]!));
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) ids.add(`rail-${n}`).add(`tab-${n}`);
  const listed = new Set(SCOPES.flatMap((s) => Object.keys(MOGA.sections[s] ?? {})));
  assert.deepEqual([...ids].sort(), [...listed].sort());
});

test('each preset names only actions MOGA has in that scope, and all of them', () => {
  for (const [id, p] of Object.entries(PRESETS)) {
    for (const [scope, keys] of Object.entries(p.sections) as [Scope, Record<string, unknown>][]) {
      assert.ok(id === 'moga' || CHOICES[scope]?.includes(id), `${id} covers ${scope}, which does not offer it`);
      assert.deepEqual(Object.keys(keys).sort(), Object.keys(MOGA.sections[scope] ?? {}).sort(), `${id}: ${scope}`);
    }
  }
});

test('R follows the edge in either kind of composition, across presets, and can be reassigned', () => {
  for (const os of PLATFORMS) {
    for (const tracks of CHOICES.tracks!)
      for (const layers of CHOICES.layers!) {
        for (const graph of [false, true])
          for (const track of [false, true]) {
            const scopes = scopesHere({ graph, tracks: track });
            const bindings = scopes.flatMap((s) =>
              Object.keys(MOGA.sections[s] ?? {}).filter((a) => presetKeys(s, a, PRESETS, { tracks, layers }, os) === 'r'),
            );
            assert.deepEqual(bindings, ['edge-follow']);
          }
      }
    assert.equal(keysIn('all', 'edge-follow', PRESETS, {}, { 'all:edge-follow': 'shift+r' }, os), 'shift+r');
  }
});

test('every key is one the keymap reads', () => {
  for (const [id, p] of Object.entries(PRESETS))
    for (const keys of Object.values(p.sections))
      for (const [action, k] of Object.entries(keys!))
        for (const os of PLATFORMS) {
          const on = keysOn(k, os);
          if (on) assert.match(on, KEY, `${id} ${action}`);
        }
});

test('no preset puts two actions on one key where they meet, on any platform, whatever is chosen', () => {
  for (const tracks of CHOICES.tracks!)
    for (const layers of CHOICES.layers!)
      for (const os of PLATFORMS) {
        const chosen = { tracks, layers };
        const of = (s: Scope) => Object.keys(MOGA.sections[s] ?? {}).map((a): [string, string | null] => [a, presetKeys(s, a, PRESETS, chosen, os)]);
        const same = (a: string, b: string) => canon(a) === canon(b);
        assert.deepEqual(
          clashes(of, same, (s, k) => takes(s, k, PRESETS, chosen, same)),
          [],
          `${tracks} + ${layers} on ${JSON.stringify(os)}`,
        );
      }
});

test('the products match their own documented keys for what MOGA has', () => {
  const k = (p: string, s: Scope, a: string, os = PLATFORMS[1]!) => presetKeys(s, a, PRESETS, { [s]: p }, os);
  // Premiere Pro: Ctrl/Cmd+K adds an edit, Shift+Delete ripple deletes, J K L shuttle, \ fits the sequence
  assert.equal(k('premiere', 'tracks', 'split'), 'mod+k');
  assert.equal(k('premiere', 'tracks', 'ripple-delete'), 'shift+delete');
  assert.equal(k('premiere', 'tracks', 'ripple-delete', PLATFORMS[0]), 'shift+backspace');
  assert.equal(k('premiere', 'tracks', 'time-zoom-fit'), '\\');
  // DaVinci Resolve: Ctrl/Cmd+B razor, N snapping, Shift+Z zoom to fit, Shift+[ and ] trim start and end
  assert.equal(k('resolve', 'tracks', 'split'), 'mod+b');
  assert.equal(k('resolve', 'tracks', 'snap'), 'n');
  assert.equal(k('resolve', 'tracks', 'magnetic'), null);
  assert.equal(k('resolve', 'tracks', 'time-zoom-fit'), 'shift+z');
  assert.equal(k('resolve', 'tracks', 'trim-head'), 'shift+[');
  // Final Cut Pro: Cmd+B blade, Option+[ and ] trim, Delete ripple deletes, Option+W inserts a gap, A and B tools
  assert.equal(k('finalcut', 'tracks', 'split'), 'mod+b');
  assert.equal(k('finalcut', 'tracks', 'trim-tail'), 'alt+]');
  assert.equal(k('finalcut', 'tracks', 'ripple-delete'), 'backspace');
  assert.equal(k('finalcut', 'tracks', 'insert-gap'), 'alt+w');
  assert.equal(k('finalcut', 'tracks', 'tool-blade'), 'b');
  // 剪映 (CapCut): Ctrl/Cmd+B splits, Q and W trim to the playhead, A select and B blade, N snapping, P main track
  assert.equal(k('jianying', 'tracks', 'split'), 'mod+b');
  assert.equal(k('jianying', 'tracks', 'trim-head'), 'q');
  assert.equal(k('jianying', 'tracks', 'tool-select'), 'a');
  assert.equal(k('jianying', 'tracks', 'magnetic'), 'p');
  // After Effects: Ctrl/Cmd+Shift+D splits a layer, Alt+[ and ] trim, [ and ] move, B and N set the work area
  assert.equal(k('aftereffects', 'layers', 'split'), 'mod+shift+d');
  assert.equal(k('aftereffects', 'layers', 'trim-head'), 'alt+[');
  assert.equal(k('aftereffects', 'layers', 'move-tail'), ']');
  assert.equal(k('aftereffects', 'layers', 'mark-in'), 'b');
  assert.equal(k('aftereffects', 'layers', 'shuttle-back'), null);
});

test("剪映's keys are the track compositions' until a preset is chosen, MOGA's elsewhere", () => {
  const os = PLATFORMS[1]!;
  assert.equal(presetKeys('tracks', 'split', PRESETS, {}, os), 'mod+b');
  assert.equal(presetKeys('tracks', 'tool-select', PRESETS, {}, os), 'a');
  assert.equal(presetKeys('tracks', 'tool-select', PRESETS, { tracks: 'moga' }, os), 'e');
  assert.equal(presetKeys('layers', 'split', PRESETS, {}, os), 'b');
});

test("a person's own keys sit on the chosen preset and survive switching it", () => {
  const os = PLATFORMS[1]!;
  const own = { [slot('tracks', 'split')]: 'x' };
  assert.equal(keysIn('tracks', 'split', PRESETS, { tracks: 'premiere' }, own, os), 'x');
  assert.equal(keysIn('tracks', 'split', PRESETS, { tracks: 'resolve' }, own, os), 'x');
  assert.equal(keysIn('tracks', 'snap', PRESETS, { tracks: 'resolve' }, own, os), 'n');
  assert.equal(keysIn('layers', 'split', PRESETS, { tracks: 'resolve' }, own, os), 'b');
  // '' takes the key away
  assert.equal(keysIn('tracks', 'snap', PRESETS, {}, { [slot('tracks', 'snap')]: '' }, os), null);
});

test('one key does the track action on tracks, the layer action on layers, the graph first over the graph', () => {
  assert.deepEqual(scopesHere({ graph: false, tracks: true }), ['tracks', 'all']);
  assert.deepEqual(scopesHere({ graph: false, tracks: false }), ['layers', 'all']);
  assert.deepEqual(scopesHere({ graph: true, tracks: false }), ['graph', 'layers', 'all']);
  assert.deepEqual(scopesOf('split', MOGA), ['tracks', 'layers']);
  assert.deepEqual(scopesOf('magnetic', MOGA), ['tracks']);
  assert.deepEqual(scopesOf('play', MOGA), ['all']);
});

test('keys a person set before scopes apply in every scope of their action', () => {
  assert.deepEqual(migrate({ split: 'x', play: 'p', 'layers:snap': 'q' }, MOGA), {
    'tracks:split': 'x',
    'layers:split': 'x',
    'all:play': 'p',
    'layers:snap': 'q',
  });
});

test('a preset takes a key from everywhere only where it says so', () => {
  for (const [id, p] of Object.entries(PRESETS))
    for (const k of p.over ?? []) {
      const all = Object.values(MOGA.sections.all!).some((v) => PLATFORMS.some((os) => keysOn(v, os) && canon(keysOn(v, os)!) === canon(k)));
      assert.ok(all, `${id} takes ${k}, which nothing has everywhere`);
    }
});

test('layer edit shortcuts coexist with B, the track presets and personal bindings', () => {
  for (const os of PLATFORMS) {
    for (const layers of CHOICES.layers!) {
      const key = (action: string) => keysIn('layers', action, PRESETS, { layers }, {}, os);
      assert.equal(key('cut'), 'mod+x');
      assert.equal(key('delete'), 'backspace');
      assert.equal(key('forward-delete'), 'delete');
      assert.equal(key('split-alternate') ?? key('split'), 'mod+shift+d');
      assert.equal(keysIn('layers', 'cut', PRESETS, { layers }, { 'layers:cut': 'alt+x' }, os), 'alt+x');
    }
    assert.equal(presetKeys('all', 'copy', PRESETS, {}, os), 'mod+c');
    assert.equal(presetKeys('all', 'paste-keys', PRESETS, {}, os), 'mod+v');
    for (const tracks of CHOICES.tracks!) {
      const key = (action: string) => presetKeys('tracks', action, PRESETS, { tracks }, os);
      assert.ok([key('delete'), key('forward-delete'), key('ripple-delete')].includes('delete'));
      assert.equal(key('cut'), null);
      assert.equal(key('split-alternate'), null);
    }
  }
});
