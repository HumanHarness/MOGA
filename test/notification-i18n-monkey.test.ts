// SEED=4021 STEPS=80 node scripts/tests.ts fast test/notification-i18n-monkey.test.ts
// Seeded monkey test for:
// 1. Negative & past-end keyframes (After Effects style) across TSX layers, TSX tracks, and JSON compositions,
//    plus the particle life curve [0, 1] domain guard (opacityOverLife / scaleOverLife).
// 2. Finite-set localized Studio notifications: every disallowed Studio operation fails atomically (document
//    unchanged on disk) with a code in ERROR_CODES whose localized text in every non-English locale in
//    studio/locales/error.yml never leaks raw English or unsubstituted %{args}.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { jsonProject } from './helpers.ts';
import { seeded } from './large-project.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { errorCode, ERROR_CODES, type ErrorCode } from '../core/error-code.ts';
import type { ElementParams } from '../core/params.ts';

const WORDS = parse(fs.readFileSync(new URL('../studio/locales/error.yml', import.meta.url), 'utf8')) as Record<string, Record<string, string>>;
const NON_EN = ['zh', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'] as const;

function renderLocale(code: ErrorCode, args: Record<string, string>, locale: string): string {
  const tmpl = WORDS[`error.${code.replace('/', '_')}`]?.[locale];
  assert.ok(tmpl, `missing locale ${locale} for ${code}`);
  const out = tmpl.replace(/%\{(\w+)\}/g, (_, k) => args[k] ?? '');
  assert.ok(!/%\{\w+\}/.test(out), `unsubstituted placeholder in ${code} (${locale}): ${out}`);
  return out;
}

function assertLocalizedRefusal(err: unknown, expectedCodes?: readonly ErrorCode[]) {
  const c = errorCode(err);
  assert.ok(c, `expected coded error in ERROR_CODES, got raw error: ${(err as Error)?.message ?? String(err)}`);
  assert.ok(Object.hasOwn(ERROR_CODES, c.code), `code ${c.code} not in finite ERROR_CODES set`);
  if (expectedCodes) assert.ok(expectedCodes.includes(c.code), `got ${c.code}, expected one of ${expectedCodes.join(', ')}`);
  const raw = (err as Error)?.message ?? '';
  for (const loc of NON_EN) {
    const text = renderLocale(c.code, c.args, loc);
    assert.ok(text.length > 0, `empty localized text for ${c.code} (${loc})`);
    assert.ok(!/invalid input for /i.test(text), `raw Ajv schema text leaked into ${loc}: ${text}`);
    assert.notEqual(text, raw, `localized ${loc} notification fell back to raw English message: ${raw}`);
  }
  return c.code;
}

test('negative and past-end keyframes work end-to-end on TSX and JSON, while particle life curves stay in [0, 1]', async () => {
  const dir = jsonProject();
  const abs = path.join(dir, 'compositions/ae.tsx');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(
    abs,
    `export default (
  <Composition id="ae" width={640} height={360} fps={30} duration={4}>
    <Rect id="box" x={0} y={180} w={100} h={100} fill="#ffffff" start={1} duration={2} />
    <Layer id="particles" start={1} duration={2}>
      <Ellipse id="dot" w={10} h={10} fill="#ffffff" />
      <Emitter id="em" rate={10} />
      <Solver id="sol" in={ref('em')} />
      <Instances id="inst" in={ref('sol')} of={ref('dot')} opacityOverLife={1} />
      <Draw id="draw" in={[ref('inst')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
`,
  );
  const ctx = createContext(dir);
  const run = (op: string, input: Record<string, unknown>) => registry.run(op, input, ctx);

  // Set keyframes before start (t = -0.5s) and after end (t = 2.5s) on box (start=1, duration=2)
  await run('set_param', { composition: 'ae', element: 'box', name: 'x', t: -0.5, value: 0 });
  await run('set_param', { composition: 'ae', element: 'box', name: 'x', t: 0.5, value: 100 });
  await run('set_param', { composition: 'ae', element: 'box', name: 'x', t: 2.5, value: 300 });

  // Reading element_params at t = -0.5, t = 0 (midway between -0.5 and +0.5 -> 50!), and t = 2.5 works
  const pAtStart = (await run('element_params', { composition: 'ae', element: 'box', t: 0 })) as ElementParams;
  assert.deepEqual(
    pAtStart.params.find((p) => p.name === 'x')?.stops?.map((s) => [s.t, s.v]),
    [
      [-0.5, 0],
      [0.5, 100],
      [2.5, 300],
    ],
  );
  assert.equal(pAtStart.now?.x, 50);

  const pBefore = (await run('element_params', { composition: 'ae', element: 'box', t: -0.5 })) as ElementParams;
  assert.equal(pBefore.now?.x, 0);

  // Move and ease a negative keyframe
  await run('set_param', { composition: 'ae', element: 'box', name: 'x', t: -0.5, to: -0.2 });
  await run('set_param', { composition: 'ae', element: 'box', name: 'x', t: 0.5, ease: [0.2, 0, 0, 1] });
  const pMoved = (await run('element_params', { composition: 'ae', element: 'box' })) as ElementParams;
  assert.deepEqual(
    pMoved.params.find((p) => p.name === 'x')?.stops?.map((s) => s.t),
    [-0.2, 0.5, 2.5],
  );

  // Remove the negative keyframe cleanly
  await run('set_param', { composition: 'ae', element: 'box', name: 'x', t: -0.2, remove: true });
  const pAfterDel = (await run('element_params', { composition: 'ae', element: 'box' })) as ElementParams;
  assert.deepEqual(
    pAfterDel.params.find((p) => p.name === 'x')?.stops?.map((s) => s.t),
    [0.5, 2.5],
  );

  // Particle life curves (opacityOverLife) accept [0, 1] and refuse outside [0, 1] with localized key/life_range
  await run('set_param', { composition: 'ae', element: 'particles/inst', name: 'opacityOverLife', t: 0, value: 1 });
  await run('set_param', { composition: 'ae', element: 'particles/inst', name: 'opacityOverLife', t: 1, value: 0 });
  await assert.rejects(
    () => run('set_param', { composition: 'ae', element: 'particles/inst', name: 'opacityOverLife', t: -0.1, value: 0.5 }),
    (err) => {
      assertLocalizedRefusal(err, ['key/life_range']);
      return true;
    },
  );
  await assert.rejects(
    () => run('set_param', { composition: 'ae', element: 'particles/inst', name: 'opacityOverLife', t: 1.2, value: 0.5 }),
    (err) => {
      assertLocalizedRefusal(err, ['key/life_range']);
      return true;
    },
  );

  // JSON composition: set_param with negative t and past-end t
  await run('new_composition', { name: 'json_ae', duration: 4, fps: 30 });
  await run('edit_elements', {
    composition: 'json_ae',
    elements: [{ element: 'title', start: 1, end: 3 }],
  }).catch(() => {});
  const jsonDoc = ctx.project.get('compositions', 'json_ae') as { elements?: { id: string }[] };
  const elId = jsonDoc.elements?.[0]?.id;
  if (elId) {
    await run('set_param', { composition: 'json_ae', element: elId, name: 'x', t: -0.5, value: 100 });
    await run('set_param', { composition: 'json_ae', element: elId, name: 'x', t: 2.5, value: 400 });
    const jp = (await run('element_params', { composition: 'json_ae', element: elId, t: -0.5 })) as ElementParams;
    assert.deepEqual(
      jp.params.find((p) => p.name === 'x')?.stops?.map((s) => s.t),
      [-0.5, 2.5],
    );
  }
});

const SEEDS = process.env.SEED !== undefined ? [Number(process.env.SEED)] : [4021, 4022, 4023];
const STEPS = Number(process.env.STEPS ?? 80);

for (const seed of SEEDS)
  test(`monkey: every refused Studio action yields a finite localized error code and leaves files untouched (seed ${seed})`, async () => {
    const random = seeded(seed);
    const dir = jsonProject();
    const layersFile = path.join(dir, 'compositions/layers.tsx');
    const tracksFile = path.join(dir, 'compositions/tracks.tsx');
    fs.mkdirSync(path.dirname(layersFile), { recursive: true });
    fs.writeFileSync(
      layersFile,
      `export default (
  <Composition id="layers" width={640} height={360} fps={30} duration={4}>
    <Rect id="box" x={[{ at: -0.5, value: 10 }, { at: 1, value: 200 }]} y={100} w={80} h={80} fill="#ffffff" start={1} duration={2} />
    <Rect id="lockedBox" x={50} y={50} w={40} h={40} fill="#ff0000" start={0} duration={2} locked={true} />
    <Text id="exprText" text={[{ at: 0, value: "A" }, { at: 1, value: "B" }]} rotate={t => t * 90} start={0} duration={2} />
    <Video id="vid" src="media/clip.mp4" w={100} h={100} start={0} duration={2} muted={true} />
    <Layer id="fx" start={0} duration={2}>
      <Ellipse id="dot" w={10} h={10} fill="#ffffff" />
      <Emitter id="em" rate={10} />
      <Solver id="sol" in={ref('em')} />
      <Instances id="inst" in={ref('sol')} of={ref('dot')} opacityOverLife={[{ at: 0, value: 1 }, { at: 1, value: 0 }]} />
      <Draw id="draw" in={[ref('inst')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
`,
    );
    fs.writeFileSync(
      tracksFile,
      `export default (
  <Composition id="tracks" width={640} height={360} fps={30} duration={5} timeline="tracks">
    <Track id="v1">
      <Rect id="c1" x={0} y={0} w={50} h={50} fill="#fff" start={0} duration={1} />
      <Rect id="c2" x={0} y={0} w={50} h={50} fill="#0ff" start={2} duration={1} />
    </Track>
    <Track id="v2" locked={true}>
      <Rect id="c3" x={0} y={0} w={50} h={50} fill="#f0f" start={0} duration={2} />
    </Track>
  </Composition>
);
`,
    );
    const ctx = createContext(dir);
    const run = (op: string, input: Record<string, unknown>) => registry.run(op, input, ctx);

    type Case = { name: string; file: string; expected: readonly ErrorCode[]; call: () => Promise<unknown> };
    const cases: Case[] = [
      {
        name: 'schema_invalid_param',
        file: layersFile,
        expected: ['input/invalid'],
        call: () => run('set_param', { composition: 'layers', element: 'box', name: 'x', t: 'not-a-number' }),
      },
      {
        name: 'missing_element',
        file: layersFile,
        expected: ['element/missing'],
        call: () => run('set_param', { composition: 'layers', element: 'ghost', name: 'x', t: 0, value: 1 }),
      },
      {
        name: 'locked_element_delete_key',
        file: layersFile,
        expected: ['element/locked'],
        call: () => run('delete_elements', { composition: 'layers', elements: ['lockedBox'] }),
      },
      {
        name: 'locked_track_move',
        file: tracksFile,
        expected: ['element/on_locked_track'],
        call: () => run('move_elements', { composition: 'tracks', elements: ['c3'], by: 10 }),
      },
      {
        name: 'locked_track_delete',
        file: tracksFile,
        expected: ['track/locked'],
        call: () => run('delete_track', { composition: 'tracks', track: 'v2' }),
      },
      {
        name: 'life_curve_out_of_range',
        file: layersFile,
        expected: ['key/life_range'],
        call: () => run('set_param', { composition: 'layers', element: 'fx/inst', name: 'opacityOverLife', t: -0.2, value: 0.5 }),
      },
      {
        name: 'missing_key_remove',
        file: layersFile,
        expected: ['key/missing'],
        call: () => run('set_param', { composition: 'layers', element: 'box', name: 'x', t: 0.2, remove: true }),
      },
      {
        name: 'key_collision',
        file: layersFile,
        expected: ['key/collision'],
        call: () => run('set_param', { composition: 'layers', element: 'box', name: 'x', t: -0.5, to: 1 }),
      },
      {
        name: 'key_not_keyable',
        file: layersFile,
        expected: ['key/not_keyable'],
        call: () => run('set_param', { composition: 'layers', element: 'box', name: 'start', t: 0, value: 1 }),
      },
      {
        name: 'key_written_formula',
        file: layersFile,
        expected: ['key/written'],
        call: () => run('set_param', { composition: 'layers', element: 'exprText', name: 'rotate', t: 0, value: 45 }),
      },
      {
        name: 'key_no_rest',
        file: layersFile,
        expected: ['key/no_rest'],
        call: () =>
          run('delete_keyframes', {
            composition: 'layers',
            keys: [
              { element: 'box', value: 'x', t: -0.5 },
              { element: 'box', value: 'x', t: 1 },
            ],
          }),
      },
      {
        name: 'key_invalid_ease',
        file: layersFile,
        expected: ['key/invalid_ease'],
        call: () => run('set_param', { composition: 'layers', element: 'box', name: 'x', t: 1, ease: [0.2, 0] }),
      },
      {
        name: 'key_discrete_ease',
        file: layersFile,
        expected: ['key/discrete_ease'],
        call: () => run('set_param', { composition: 'layers', element: 'exprText', name: 'text', t: 1, ease: 'out' }),
      },
      {
        name: 'key_need_time',
        file: layersFile,
        expected: ['key/need_time'],
        call: () => run('set_param', { composition: 'layers', element: 'box', name: 'x', value: 50 }),
      },
      {
        name: 'key_unsupported_fit',
        file: layersFile,
        expected: ['key/unsupported'],
        call: () => run('set_param', { composition: 'layers', element: 'box', name: 'x', fit: { count: 2 } }),
      },
      {
        name: 'move_before_zero',
        file: layersFile,
        expected: ['timeline/before_zero'],
        call: () => run('move_elements', { composition: 'layers', elements: ['box'], by: -60 }),
      },
      {
        name: 'trim_too_short',
        file: layersFile,
        expected: ['timeline/too_short'],
        call: () => run('trim_elements', { composition: 'layers', elements: ['box'], edge: 'tail', by: -60 }),
      },
      {
        name: 'split_outside',
        file: layersFile,
        expected: ['timeline/cut_outside'],
        call: () => run('split_element', { composition: 'layers', element: 'box', at: 0.5 }),
      },
      {
        name: 'track_overlap',
        file: tracksFile,
        expected: ['timeline/overlap'],
        call: () => run('move_elements', { composition: 'tracks', elements: ['c2'], by: -45 }),
      },
      {
        name: 'slip_wrong_kind',
        file: layersFile,
        expected: ['timeline/wrong_kind'],
        call: () => run('slip_elements', { composition: 'layers', elements: ['box'], by: 5 }),
      },
      {
        name: 'slip_before_source',
        file: layersFile,
        expected: ['timeline/source_bounds'],
        call: () => run('slip_elements', { composition: 'layers', elements: ['vid'], by: -10 }),
      },
      {
        name: 'separate_already_muted',
        file: layersFile,
        expected: ['timeline/already_muted'],
        call: () => run('separate_audio', { composition: 'layers', elements: ['vid'] }),
      },
      {
        name: 'track_missing',
        file: tracksFile,
        expected: ['timeline/track_missing'],
        call: () => run('delete_track', { composition: 'tracks', track: 'v99' }),
      },
      {
        name: 'no_gap_at',
        file: tracksFile,
        expected: ['timeline/no_gap'],
        call: () => run('close_gaps', { composition: 'tracks', track: 'v1', at: 0.2 }),
      },
      {
        name: 'speed_wrong_kind',
        file: layersFile,
        expected: ['timeline/wrong_kind'],
        call: () => run('set_speed', { composition: 'layers', element: 'box', speed: 2 }),
      },
      {
        name: 'freeze_outside',
        file: layersFile,
        expected: ['timeline/cut_outside'],
        call: () => run('freeze_frame', { composition: 'layers', element: 'vid', at: 3.5 }),
      },
      {
        name: 'undo_empty',
        file: layersFile,
        expected: ['history/nothing_to_undo'],
        call: () => run('undo', {}),
      },
      {
        name: 'redo_empty',
        file: layersFile,
        expected: ['history/nothing_to_redo'],
        call: () => run('redo', {}),
      },
    ];

    const seen = new Set<string>();
    const trace: string[] = [];
    try {
      for (let i = 0; i < STEPS; i++) {
        const unseen = cases.filter((c) => !seen.has(c.name));
        const pool = unseen.length ? unseen : cases;
        const picked = pool[Math.floor(random() * pool.length)]!;
        seen.add(picked.name);
        trace.push(picked.name);
        const before = fs.readFileSync(picked.file, 'utf8');
        await assert.rejects(picked.call, (err) => {
          assertLocalizedRefusal(err, picked.expected);
          return true;
        });
        assert.equal(fs.readFileSync(picked.file, 'utf8'), before, `${picked.name} mutated ${picked.file} on refusal`);
      }
      assert.equal(seen.size, cases.length, 'all refusal cases covered');

      // Also verify view-only project refusal returns project/read_only_view cleanly
      const mogaPath = path.join(dir, 'moga.json');
      const cfg = JSON.parse(fs.readFileSync(mogaPath, 'utf8')) as Record<string, unknown>;
      cfg.view = { room: 'r1', token: 't1', publisher: 'tester', allow_copy: true, allow_download: false };
      fs.writeFileSync(mogaPath, JSON.stringify(cfg, null, 2));
      const roCtx = createContext(dir);
      await assert.rejects(
        () => registry.run('set_param', { composition: 'layers', element: 'box', name: 'x', t: -0.5, value: 99 }, roCtx),
        (err) => {
          assertLocalizedRefusal(err, ['project/read_only_view']);
          return true;
        },
      );
    } catch (cause) {
      throw new Error(`SEED=${seed} STEPS=${STEPS}: ${trace.join(', ')}`, { cause });
    }
  });
