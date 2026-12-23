// What the Studio draws over the frame, in step with the picture the stage draws under it: the outline of the element
// under the pointer (studio/features/preview.tsx) and the crop and trim of a nested composition (crop-trim.tsx). The
// modules run with everything they do not decide here stood in.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { holder } from '../studio/features/held-value.ts';
import { latestRead } from '../studio/features/latest-read.ts';

const signal = <T>(value: T) => Object.assign(() => value, { set: (next: T) => (value = next), update: (f: (v: T) => T) => (value = f(value)) });
const noop = () => undefined;
const win = { run: (f: () => unknown) => f() };

function run(file: string, own: Record<string, unknown>, inner: string[] = [], seen: Record<string, unknown>[] = []) {
  const source = readFileSync(new URL('../studio/features/' + file, import.meta.url), 'utf8');
  const { code } = transformSync(source, { loader: file.endsWith('tsx') ? 'tsx' : 'ts', format: 'cjs', jsxFactory: 'jsx' });
  const imports: Record<string, unknown> = {
    signal,
    scoped: signal,
    computed: (f: unknown) => f,
    scopedComputed: (f: unknown) => f,
    untracked: (f: () => unknown) => f(),
    bind: (f: unknown) => f,
    here: () => win,
    perScope: (f: (w: object) => unknown) => {
      const value = f(win);
      return () => value;
    },
    ...own,
  };
  const module = { exports: {} as Record<string, any> };
  runInNewContext(code + inner.map((name) => `;module.exports.${name} = ${name};`).join(''), {
    module,
    require: () => new Proxy(imports, { get: (t, k: string) => t[k] ?? noop }),
    Promise,
    performance,
    setTimeout,
    clearTimeout,
    If: 'If',
    jsx: (_tag: unknown, props: Record<string, unknown> | null) => (seen.push(props ?? {}), props),
  });
  return module.exports;
}

test('the camera moving the picture takes the outline of what was hovered away', () => {
  for (const by of ['cameraPress', 'cameraMiddle', 'cameraWheel']) {
    const hover = run('element-hover.ts', {});
    const seen: Record<string, any>[] = [];
    let camera = '';
    let asked = 0;
    const took = (name: string) => () => camera === name;
    const { Canvas } = run(
      'preview.tsx',
      {
        canvasHover: hover.canvasHover,
        post: (m: { seq: number }) => (asked = m.seq),
        frameOwner: () => ({ take: () => 1, done: noop }),
        cameraTool: () => 'orbit',
        frameEffectDrop: () => ({}),
        playing: signal(false),
        frameCursor: signal(null),
        cameraPress: took('cameraPress'),
        cameraMiddle: took('cameraMiddle'),
        cameraWheel: took('cameraWheel'),
      },
      ['Canvas'],
      seen,
    );
    Canvas({ width: 1920, height: 1080 });
    const canvas = seen.find((p) => p.testID === 'inspector')!;
    const at = { position: { x: 10, y: 10 }, pagePosition: { x: 10, y: 10 }, locationX: 10, locationY: 10 };
    canvas.onMouseMove(at);
    hover.showHover(asked, { layer: 'title', box: { x: 0, y: 0, w: 20, h: 20 } });
    assert.equal(hover.hovered().layer, 'title');
    camera = by;
    if (by === 'cameraPress') canvas.onResponderGrant(at);
    else if (by === 'cameraMiddle') canvas.onMouseMove(at);
    else canvas.onWheel(at);
    assert.equal(hover.hovered(), null, by);
  }
});

test('a crop and a trim are written only once the pick is read with them', async () => {
  for (const save of ['saveCrop', 'saveTrim']) {
    let crop: object | null = null;
    let reread = noop as () => void;
    const reads: (() => void)[] = [];
    const m = run('crop-trim.tsx', {
      effect: (f: () => void) => (reread = f)(),
      picksOf: () => [{ layer: 'nested' }],
      selection: signal(null),
      composition: () => 'main',
      playhead: () => 0,
      timeline: () => ({ tracks: [{ type: 'composition', composition: 'tiles', parts: [{ layer: 'nested', start: 0, end: 2 }] }] }),
      fitOf: () => ({ ox: 0, oy: 0, sx: 1, sy: 1 }),
      rpc: (name: string) =>
        name === 'edit_elements'
          ? Promise.resolve((crop = { w: 50 }))
          : new Promise((done) => {
              const props = { crop };
              reads.push(() => done({ element: { element: { props } }, at: { elements: [] }, width: 100, height: 100, duration: 2, fps: 30 }));
            }),
      refresh: async () => reread(),
    });
    const tick = () => new Promise((done) => setImmediate(done));
    m.CropToggle();
    for (const read of reads.splice(0)) read();
    await tick();
    const pick = m.nestedPick();
    assert.equal(pick.props.crop, null);
    let written = false;
    const box = { x: 0, y: 0, w: 100, h: 100 };
    const saved = (save === 'saveCrop' ? m.saveCrop(pick, box, { x: 0, y: 0, w: 50, h: 50 }) : m.saveTrim(pick, 0, 1)).then(() => (written = true));
    await tick();
    assert.equal(reads.length, 2, 'the pick is being read again');
    assert.equal(written, false, 'the drag still covers the old pick');
    for (const read of reads) read();
    await saved;
    assert.deepEqual(m.nestedPick().props.crop, { w: 50 });
  }
});

test('the outline under a still pointer is asked for again when the picture changes, and never while it plays', async () => {
  const hover = run('element-hover.ts', {});
  const seen: Record<string, any>[] = [];
  const asked: { x: number; y: number; seq: number }[] = [];
  const playing = signal(false);
  let hand = false;
  const { Canvas } = run(
    'preview.tsx',
    {
      canvasHover: hover.canvasHover,
      clearHover: hover.clearHover,
      previewHand: () => hand,
      post: (m: { x: number; y: number; seq: number }) => asked.push(m),
      frameOwner: () => ({ take: () => 1, done: noop }),
      cameraTool: () => 'select',
      picksAlone: () => true,
      frameEffectDrop: () => ({}),
      playing,
      frameCursor: signal(null),
    },
    ['Canvas'],
    seen,
  );
  const frame = { width: 1920, height: 1080, around: { x: 0, y: 0, width: 1920, height: 1080 } };
  Canvas(frame);
  const canvas = seen.find((p) => p.testID === 'inspector')!;
  const at = (x: number) => ({ position: { x, y: 10 }, pagePosition: { x, y: 10 }, locationX: x, locationY: 10 });
  const later = () => new Promise((done) => setTimeout(done, 60));
  canvas.onMouseMove(at(10));
  hover.showHover(asked[0]!.seq, { layer: 'title', box: { x: 0, y: 0, w: 20, h: 20 } });

  canvas.onMouseMove(at(20)); // waits for its turn
  hover.clearHover(); // playing starts (preview-stage.ts)
  playing.set(true);
  canvas.onMouseMove(at(40));
  await later();
  assert.equal(asked.length, 1, 'nothing is asked while it plays');
  hover.showHover(asked[0]!.seq, { layer: 'title', box: { x: 0, y: 0, w: 20, h: 20 } });
  assert.equal(hover.hovered(), null, 'an answer from before it played outlines nothing');

  playing.set(false);
  // zoomed out about its corner and moved right by 10 while it played, the pointer still
  Object.assign(frame, { width: 960, around: { ...frame.around, x: -10 } });
  hover.hoverAgain(); // the frame it stopped on was drawn
  assert.deepEqual([asked.length, asked[1]!.x], [2, 60], 'asked where the pointer is now, on the frame as it lies now');
  Object.assign(frame, { width: 1920, around: { ...frame.around, x: 0 } });
  hover.showHover(asked[1]!.seq, { layer: 'card', box: { x: 0, y: 0, w: 20, h: 20 } });
  assert.equal(hover.hovered().layer, 'card');

  hand = true; // Space held: the hand covers the canvas, the pointer still there
  canvas.onMouseLeave();
  hand = false;
  assert.equal(hover.hovered(), null);
  await later();
  hover.hoverAgain();
  assert.deepEqual([asked.length, asked[2]!.x], [3, 40], 'asked again once the hand is put down');

  await later();
  canvas.onResponderGrant(at(40));
  hover.hoverAgain();
  assert.equal(asked.length, 3, 'not while a press holds the frame');
  canvas.onMouseLeave();
  hover.hoverAgain();
  await later();
  assert.equal(asked.length, 3, 'not once the pointer left');

  // dragged from 40 to 300 and let go: the picture loads with the drag written, the pointer is no longer at 40
  canvas.onResponderTerminate();
  canvas.onMouseMove(at(40));
  const before = asked.length;
  canvas.onResponderGrant(at(40));
  canvas.onResponderMove(at(300));
  canvas.onResponderTerminate();
  hover.hoverAgain();
  await later();
  assert.equal(asked.length, before, 'not where the drag was pressed');
});

test('a row the pointer rests on is found again on each frame drawn, and only by the surface under the pointer', async () => {
  const hover = run('element-hover.ts', {});
  const playing = signal(false);
  const { peek } = run('peek.ts', { ...hover, playing });
  let x = 0;
  const row = peek(() => ({ layer: 'card', box: { x, y: 0, w: 1, h: 1 } }));
  const tick = () => new Promise((done) => setImmediate(done));
  row.hover.onMouseEnter();
  await tick();
  x = 5;
  hover.hoverAgain();
  await tick();
  assert.equal(hover.hovered().box.x, 5);
  playing.set(true);
  hover.clearHover();
  hover.hoverAgain();
  await tick();
  assert.equal(hover.hovered(), null);
  playing.set(false);
  hover.hoverAgain();
  await tick();
  assert.equal(hover.hovered().layer, 'card');
  row.hover.onMouseLeave();
  hover.hoverAgain();
  await tick();
  assert.equal(hover.hovered(), null);
});

test('a camera drag begun while the last one is being written starts from where that one leaves the camera', async () => {
  const tick = () => new Promise((done) => setImmediate(done));
  let x = 0;
  const writes: (() => void)[] = [];
  const drawn: number[] = [];
  const hand = holder();
  const op = async (name: string, input: { pan: { x: number } }) => {
    if (name === 'camera_rig') return { id: 'cam', camera: 'cam', pose: { eye: [x, 0, 0] } };
    await new Promise<void>((done) => writes.push(done));
    x += input.pan.x;
  };
  const camera = run('held-camera.ts', {
    op,
    held: () => hand,
    picture: (edit: any) => ({
      ...edit,
      frame: 'tuned',
      draw: (v: unknown) => {
        const change = edit.draw(v);
        if (change) drawn.push(change.cam.x);
      },
      settle: async (written: Promise<boolean>) => void (await written),
    }),
    moved: (r: { pose: { eye: number[] } }, m: { pan: { x: number } }) => ({ eye: [r.pose.eye[0]! + m.pan.x, 0, 0] }),
    ownOf: (_: unknown, m: unknown) => m,
  });
  const tool = run('camera-tool.tsx', {
    ...camera,
    op,
    untracked: (f: () => unknown) => f(),
    timelineComposition: () => 'main',
    cameraTool: () => 'pan',
    playhead: () => 0,
    rows: () => ({ rows: [{ tsx: { tag: 'Camera' } }] }),
    frameOwner: () => ({ take: () => 1, done: noop, mine: () => true }),
    DRAG_SLOP: 3,
  });
  const at = (locationX: number) => ({ locationX, locationY: 0 });
  const flick = (by: number) => {
    tool.cameraPress(at(0), 1, 100);
    tool.cameraMove(at(by));
  };
  flick(-10);
  tool.cameraRelease();
  await tick();
  assert.equal(writes.length, 1, 'the first is being written');
  flick(-10);
  await tick();
  assert.deepEqual(drawn, [], 'the second is not drawn from the camera before the first');
  writes[0]!();
  await tick();
  assert.deepEqual(drawn, [20]);
});

test('a refresh a newer one overtakes is done only once the newer has landed', async () => {
  const reads: ((tl: object) => void)[] = [];
  let latest = 0;
  let shown: unknown = 'old';
  const store = run('../store.ts', {
    Storage: { getItem: async () => null, setItem: async () => undefined },
    latestRead,
    batch: (f: () => void) => f(),
    timelineComposition: () => 'main',
    rpc: async () => [],
    readTimeline: () => {
      const mine = ++latest;
      return { current: () => mine === latest, result: new Promise((done) => reads.push(done)) };
    },
  });
  shown = store.timeline;
  const order: string[] = [];
  void store.refresh().then(() => order.push('edit'));
  void store.refresh().then(() => order.push('newer'));
  const tick = () => new Promise((done) => setImmediate(done));
  reads[0]!({ duration: 1 });
  await tick();
  assert.deepEqual(order, [], 'the edit would drop its draft over the old timeline');
  reads[1]!({ duration: 2 });
  await tick();
  assert.deepEqual(order.sort(), ['edit', 'newer']);
  assert.equal((shown as () => { duration: number })().duration, 2);
});

test('an edit made before the rows are read again waits for the first, and names it as its own', async () => {
  const sent: { name: string; input: any; answer(r: object | Error): void }[] = [];
  const elsewhere: string[] = [];
  let project = 'http://moga/p/one';
  const call = (name: string, input: object) =>
    new Promise((done, fail) => sent.push({ name, input, answer: (r) => (r instanceof Error ? fail(r) : done(r)) }));
  let saving = 0;
  const { writeOnRows, stepHistory } = run('own-writes.ts', {
    retainForSave: () => (saving++, () => saving--),
    perScope: (make: () => object) => {
      const made = make();
      return () => made;
    },
    here: () => ({}),
    base: { of: () => () => project },
    stillInProject: () => {
      const at = project;
      return () => at === project;
    },
    rpc: call,
    rpcAt: (at: string, name: string, input: object) => (elsewhere.push(at), call(name, input)),
  });
  const tick = () => new Promise((done) => setImmediate(done));
  // made in the module's own realm
  const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
  const drag = (base = 'v0') => writeOnRows('transform_elements', { composition: 'main', elements: ['card'], at: 0, base }, {});
  void drag();
  assert.equal(sent.length, 1, 'the first goes at once');
  assert.equal(sent[0]!.input.own, undefined);
  const second = drag();
  await tick();
  assert.equal(sent.length, 1, 'the second waits: the first has no version yet');
  assert.equal(saving, 1, 'the window closing waits for it');
  sent[0]!.answer({ elements: ['card'], version: 'v1' });
  await tick();
  assert.deepEqual(plain(sent[1]!.input), { composition: 'main', elements: ['card'], at: 0, base: 'v0', own: ['v1'] });
  // one that is refused stops nothing after it, and has no version to name
  const third = drag();
  sent[1]!.answer(new Error('refused'));
  await assert.rejects(second, /refused/);
  await tick();
  assert.deepEqual(plain(sent[2]!.input.own), ['v1']);
  // the window opens another project while an edit waits: it is still the first one's
  void drag();
  project = 'http://moga/p/two';
  sent[2]!.answer({ elements: ['card'], version: 'v3' });
  await third;
  await tick();
  assert.deepEqual(plain(sent[3]!.input.own), ['v1', 'v3']);
  assert.deepEqual(elsewhere, ['http://moga/p/one']);
  // an undo takes back the edit just made, not the one before it that is still being written
  void drag();
  void stepHistory('undo', {});
  sent[3]!.answer({ elements: ['card'], version: 'v4' });
  await tick();
  assert.equal(sent.length, 5);
  sent[4]!.answer({ elements: ['card'], version: 'v5' });
  await tick();
  assert.equal(sent[5]!.name, 'undo');
  sent[5]!.answer({});
  await tick();
  assert.equal(saving, 0);
});
