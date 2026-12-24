import { expect, open, test } from 'nsh/test';
import { picture, THEMES } from './pictures';

// Read the ids chosen by the drawing tools from the TSX tree, independently of the timeline.
const layers = (app: Awaited<ReturnType<typeof open>>) => (app.accessibility('id:layers')?.label ?? '').split(',').filter(Boolean);

async function drawing(colorScheme: 'light' | 'dark') {
  const app = await open('./pen-timeline-entry.tsx', { width: 960, height: 600, colorScheme, locale: 'en-US' });
  await app.waitFor('id:state-0/0/0/');
  await app.keyboard.press('g');
  await app.waitFor('id:pen-style');
  return app;
}

for (const theme of THEMES)
  test('finishing a path adds a selectable row, undo removes it and redo restores it in ' + theme, async () => {
    const app = await drawing(theme);
    await app.keyboard.press('f6');
    await app.waitFor('id:pen-draft');
    await picture(app, '../out/pr/drawing-' + theme + '.png');
    await app.keyboard.press('f7');
    await app.waitUntil(() => !app.shows('id:pen-draft'));
    await app.waitUntil(() => layers(app).length === 1);
    const [id] = layers(app);
    const row = 'id:timeline-head-row-' + id;
    await app.wait(200);
    await picture(app, '../out/pr/finished-' + theme + '.png');
    await app.waitFor(row);
    await app.drag('id:timeline-clip-' + id, { x: 0, y: 0 });
    await app.waitFor('id:state-1/1/0/' + id);
    await app.keyboard.press('mod+z');
    await app.waitUntil(() => !app.shows(row));
    await picture(app, '../out/pr/undo-' + theme + '.png');
    await app.keyboard.press('mod+shift+z');
    await app.waitFor(row);
    await picture(app, '../out/pr/redo-' + theme + '.png');
    expect(app.shows(row)).toBe(true);
  });

test('switching compositions leaves the previous drawing and its keyframe values behind', async () => {
  const app = await drawing('light');
  await app.keyboard.press('f6');
  await app.keyboard.press('f7');
  await app.waitUntil(() => layers(app).length === 1);
  const [id] = layers(app);
  await app.waitFor('id:timeline-open-' + id);
  await app.press('id:timeline-open-' + id);
  await app.waitFor('id:params-1-wrong-0');
  await app.keyboard.press('f9');
  await app.waitFor('id:state-0/empty/0/');
  expect(app.shows('id:timeline-head-row-' + id)).toBe(false);
  expect(app.shows('id:params-0-wrong-0')).toBe(true);
});

test('the shape tool uses the same refresh after a successful write', async () => {
  const app = await drawing('light');
  await app.keyboard.press('q');
  await app.keyboard.press('f8');
  await app.waitUntil(() => layers(app).length === 1);
  await app.waitFor('id:timeline-head-row-' + layers(app)[0]);
});

// MOGA_TEST_SEED=2307 MOGA_TEST_STEPS=60 nsh test --target web test/pen-timeline.test.tsx
const seed = Number(process.env.MOGA_TEST_SEED ?? 2307);
const steps = Number(process.env.MOGA_TEST_STEPS ?? 60);
test('timeline rows follow the committed drawing under reordered replies, seed ' + seed + ', steps ' + steps, async () => {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('MOGA_TEST_SEED must be an unsigned 32-bit integer');
  if (!Number.isSafeInteger(steps) || steps < 1) throw new Error('MOGA_TEST_STEPS must be a positive integer');
  const app = await drawing('light');
  const press = (key: string) => app.keyboard.press(key);
  await press('f5');
  const keys = { draw: 'f6', refresh: 'f2', undo: 'mod+z', redo: 'mod+shift+z', oldest: 'f3', newest: 'f4' };
  type Action = keyof typeof keys;
  const trace: Action[] = [];
  // Each drawing adds one path. Undo and redo walk the history until a new drawing replaces the redo branch.
  let count = 0,
    tip = 0,
    displayed = 0,
    stale = 0;
  const pending: number[] = [];
  const seen = new Set<string>();
  let shown: string[] = [];
  let requested = 0;
  let state = seed;
  const act = async (action: Action) => {
    trace.push(action);
    await press(keys[action]);
    if (action === 'oldest' || action === 'newest') {
      const request = action === 'oldest' ? pending.shift() : pending.pop();
      if (request === requested) {
        displayed = count;
        shown = layers(app);
      } else stale++;
    } else {
      if (action === 'draw') {
        await press('f7');
        tip = ++count;
      } else if (action === 'undo') count--;
      else if (action === 'redo') count++;
      pending.push(++requested);
    }
    await app.waitFor('id:state-' + [count, displayed, pending.length, ''].join('/'));
    expect(layers(app).length).toBe(count);
    for (const id of layers(app)) seen.add(id);
    for (const id of seen) expect(app.shows('id:timeline-head-row-' + id)).toBe(shown.includes(id));
  };
  try {
    for (let i = 0; i < steps; i++) {
      const enabled = new Set<Action>();
      if (pending.length < 4) {
        if (count < 3) enabled.add('draw');
        enabled.add('refresh');
        if (count) enabled.add('undo');
        if (count < tip) enabled.add('redo');
      }
      if (pending.length) enabled.add('oldest');
      if (pending.length > 1) enabled.add('newest');
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      await act([...enabled][Math.floor((state / 2 ** 32) * enabled.size)]!);
    }
    while (pending.length) await act('newest');
    expect(displayed).toBe(count);
    if (seed === 2307 && steps === 60) {
      expect(stale > 0).toBe(true);
      expect(new Set(trace).size).toBe(Object.keys(keys).length);
    }
  } catch (error) {
    throw new Error('MOGA_TEST_SEED=' + seed + ' MOGA_TEST_STEPS=' + steps + ' ' + trace.join(' ') + ': ' + String(error));
  }
});
