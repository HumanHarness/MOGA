// What the Studio draws over the frame, in step with the picture the stage draws under it: the outline of the element
// under the pointer (studio/features/preview.tsx) and the crop and trim of a nested composition (crop-trim.tsx). The
// modules run with everything they do not decide here stood in.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';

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
        frameOwner: () => ({ take: () => 1 }),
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
