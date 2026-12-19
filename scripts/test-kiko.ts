// Run from the repository root with the pinned nsh on PATH. Use --dark for dark captures.
import { kikoCameraTurn } from './kiko-camera-agent.ts';
import { checkFocusFile, focusSource, poses } from './kiko-focus-check.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { tsxElementParams } from '../ops/registry/tsx-read.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx, tsxProps } from '../ops/tsx-compile.ts';
import { createHandler, listen } from '../server/http.ts';
import { pointUnder, type Point3 } from '../core/pick-under.ts';
import { serveEngine } from '../test/engine-ask.ts';
import { axisWrites, checkAxisWrites, checkViewWrites, readAxisBack } from './kiko-axis-read.ts';
import { convertOnOpen } from '../ops/registry/convert-project.ts';

const repo = path.resolve(import.meta.dirname, '..');
const run = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-kiko-'));
const dir = path.join(run, 'project');
const file = 'compositions/acceptance.tsx';
const fanout = process.argv.includes('--fanout');
const rig = process.argv.includes('--controls');
const trace = fanout || process.argv.includes('--trace');
const along = process.argv.includes('--path');
const multi = along || process.argv.includes('--multi');
const orbit = multi || process.argv.includes('--orbit');
const agent = process.argv.includes('--agent');
// --axis: the preview's 3D handles (arrows, then rings in world and local axes) on Kiko's depth (#2000), screenshots in
// out/2000r
const axis = process.argv.includes('--axis');
// --views: the preview's top and free viewpoints with both cameras' frustums and paths, and the card's Z arrow dragged
// in the top view (#1769), screenshots in out/1769
const views = process.argv.includes('--views');
const focus = process.argv.includes('--focus');
// a camera with a baked path made to follow Kiko natively, saved, reopened and stopped (issue 627)
const follow = process.argv.includes('--follow');
const opened = axis || views;
const depth = opened || process.argv.includes('--depth');
const check = follow
  ? 'checkFollow'
  : focus
    ? 'checkFocus'
    : views
      ? 'checkViews'
      : axis
        ? 'checkAxis'
        : depth
          ? 'checkDepth'
          : agent
            ? 'checkCameraAgent'
            : orbit
              ? 'checkOrbit'
              : rig
                ? 'checkControls'
                : trace
                  ? 'checkTrace'
                  : process.argv.includes('--mapping')
                    ? 'checkMapping'
                    : 'checkKiko';
const mapping = process.argv.includes('--mapping');
const theme = process.argv.includes('--dark') ? 'dark' : 'light';
process.env.MOGA_HOME = path.join(run, 'home');
process.env.MOGA_ANALYTICS = '0';
process.env.MOGA_FILE_MANAGER = 'off'; // the server it starts opens no Finder or Explorer window (ops/reveal.ts)
fs.cpSync(path.join(repo, 'engine/fixture/projects/kiko'), dir, { recursive: true });
const entryFile = path.join(dir, file);
const driver = `export const meta = {"controls":[{"id":"wind","element":"drift","attr":"value","type":"slider","scope":"composition","min":0,"max":1,"step":0.01}]};`;
fs.writeFileSync(
  entryFile,
  orbit
    ? `import Kiko from '../components/kiko.tsx';

export default (
  <Composition id="acceptance" background="#131933" width={1080} height={540} fps={30} duration={4}>
    <Rect id="moon" x={540} y={248} z={-420} w={576} h={576} radius={288} fill="#323b76" />
    <Rect id="arc" x={540} y={248} z={-320} w={540} h={540} radius={270} fill="#4b58a4" />
    <Rect id="sun" x={540} y={248} z={-240} w={460} h={460} radius={230} fill="#9caeff" />
    <Rect id="star" x={190} y={142} z={-100} w={34} h={34} radius={17} fill="#ffd18d" />
    <Rect id="planet" x={910} y={338} z={-110} w={90} h={90} radius={45} fill="#6ee1d7" />
    <Rect id="base" x={540} y={458} z={-40} w={262} h={18} radius={9} fill="#5563a8" />
    <Kiko id="kiko" x={540} y={260} scale={1.18} glasses={1} glassesColor="#4253ad" blink={true} antenna={0.9}
      yaw={[{at:0,value:-14},{at:1,value:16},{at:2,value:10},{at:4,value:-14}]} />
    <Rect id="peach" x={196} y={407} z={168} w={108} h={108} radius={54} fill="#ff957d" />
    <Rect id="spark" x={882} y={113} z={196} w={48} h={48} radius={24} fill="#ffca81" />
    <Null id="pivot" x={540} y={270} rotateX={-6}
      rotateY={[{at:0,value:-24},{at:1,value:24},{at:2,value:28},{at:4,value:-24}]}
      scaleZ={[{at:0,value:1.1},{at:1,value:0.95},{at:2,value:0.92},{at:4,value:1.1}]} />
    <Camera id="orbit" ${multi ? 'duration={3} shutter={120} ' : ''}parent="pivot" x={0} y={0} z={900} lens={900} />
    <Camera id="detail" x={540} y={244} z={660} lens={1000} ${multi ? 'target={[540,244,0]} start={1} duration={1} focusDistance={660}' : 'start={1.6} duration={0.8}'} />
  </Composition>
);
`
    : rig || mapping || trace
      ? `import Kiko from '../components/kiko.tsx';
${driver.replace('"id":"wind"', '"id":"wind","label":"风力"')}
export default (
  <Composition id="acceptance" background="#eceef5" duration={4} fps={30} height={540} width={1080}>
    <Null id="drift" value={[{at:0,value:0},{at:1,value:1}]} />
    <Kiko id="kiko" scale={1.12} glasses={1} glassesColor="#5669c8" x={287} y={280} yaw={-8} blink={false} alive={0} />
    <Kiko id="twin" scale={0.84} glasses={1} glassesColor="#14867d" x={787} y={286} blink={false} yaw={0} alive={0} />
  </Composition>
);
`
      : fs
          .readFileSync(entryFile, 'utf8')
          .replace('export default', driver + '\nexport default')
          .replace('<Null id="drift"', '<Null id="drift" value={[{at:0,value:0},{at:1,value:1}]}')
          .replace('<Row id="line"', '<Kiko id="twin" yaw={0} slotOf={ref("end")} scale={0.32} y={102} x={540} />\n    <Row id="line"'),
);
if (along) {
  // World translation of the parent and the camera's own curved push both contribute to the heading.
  fs.writeFileSync(
    entryFile,
    fs.readFileSync(entryFile, 'utf8').replace(
      /<Null id="pivot"[\s\S]*?<Camera id="detail"/,
      `<Null id="pivot" x={[{at:0,value:530},{at:3,value:550}]} y={270} scaleZ={1.05} />
    <Camera id="orbit" parent="pivot" duration={3} shutter={120} lens={900}
      position={[{at:0,value:[-150,22,1290],path:{out:[23,-8,-132]}},
                 {at:1.5,value:[-95,6,1030],path:{in:[-12,4,100],out:[12,-4,-100]}},
                 {at:3,value:[-63,-5,765],path:{in:[-5,4,90]}}]} />
    <Camera id="detail"`,
    ),
  );
}
// the path an agent used to bake: a key every 0.1 s
const baked = (from: number, to: number) =>
  '{[' + Array.from({ length: 31 }, (_, i) => `{at:${i / 10},value:${+(from + ((to - from) * i) / 30).toFixed(2)}}`).join(',') + ']}';
const FOLLOW = `import Kiko from '../components/kiko.tsx';

export default (
  <Composition id="acceptance" background="#131933" width={1080} height={540} fps={30} duration={3}>
    <Rect id="moon" x={540} y={248} z={-420} w={576} h={576} radius={288} fill="#323b76" />
    <Rect id="star" x={190} y={142} z={-100} w={34} h={34} radius={17} fill="#ffd18d" />
    <Rect id="planet" x={910} y={338} z={-110} w={90} h={90} radius={45} fill="#6ee1d7" />
    <Kiko id="kiko" x={[{at:0,value:300},{at:0.4,value:300},{at:1.6,value:780,ease:"inOut"},{at:3,value:780}]}
      y={(t) => 270 + 24 * sin(t * 5)} scale={0.9} glasses={1} glassesColor="#4253ad" blink={false} />
    <Camera id="cam" lens={900} x=${baked(300, 780)} y={270} z={900} />
  </Composition>
);
`;
if (follow) fs.writeFileSync(entryFile, FOLLOW);
if (depth) fs.writeFileSync(entryFile, fs.readFileSync(path.join(dir, 'compositions/depth.tsx'), 'utf8').replace('id="depth"', 'id="acceptance"'));
if (focus) fs.writeFileSync(entryFile, focusSource(fs.readFileSync(path.join(dir, 'compositions/depth.tsx'), 'utf8')));
if (agent) fs.copyFileSync(path.join(repo, 'engine/fixture/projects/kiko', file), entryFile);
// --axis opens the project as `moga serve` does (opened, a project in an older format moved to today's before anything
// else), so the reads by `moga mcp` and the Agent afterwards open it as it is: a format move made by the first of them
// would be a migration, and undo stops at one (ops/history.ts MIGRATIONS)
const ctx = createContext(dir, opened ? { opened: true } : undefined);
if (opened)
  await convertOnOpen(
    ctx,
    (n, i, c) => registry.runOp(n, i, c),
    (m) => console.log('opened:', m),
  );
// what the Studio writes through the server: the camera tool's move_camera calls (#1768, --depth)
const cameraMoves: Record<string, unknown>[] = [];
// and the 3D handles' transform_elements { shift } and { rotate: { x, y, z } } (#2000, --axis)
const handles = axisWrites(ctx, file);
// the composition as the Studio opened it, before anything it wrote (--views: a viewpoint is never in it)
const original = fs.readFileSync(entryFile, 'utf8');
const runOp = registry.run.bind(registry);
registry.run = (name, input, c) => {
  if (name === 'move_camera') cameraMoves.push(input as Record<string, unknown>);
  return handles.watch(name, input, () => runOp(name, input, c)) ?? runOp(name, input, c);
};
// where each camera stands and looks before the Studio touches the focus
const before = focus ? await poses(ctx) : undefined;
// A Studio turn begins after projectForOpen has upgraded the fixture. A migration is an undo boundary.
if (agent) await registry.run('separate_compositions', {}, ctx);
const replyId = agent ? await kikoCameraTurn(ctx) : undefined;
if (rig) {
  fs.writeFileSync(
    entryFile,
    fs
      .readFileSync(entryFile, 'utf8')
      .replace(/^export const meta.*$/m, '')
      .replaceAll(' alive={0}', '')
      .replace(/<Null.*\/>/, ''),
  );
  await registry.run(
    'add_null',
    {
      composition: 'acceptance',
      id: 'rig',
      controls: {
        turn: { type: 'number', default: 18, min: -60, max: 60 },
        bias: { type: 'number', default: -12, min: -60, max: 60 },
        autoBlink: { type: 'boolean', default: true },
        accent: { type: 'color', default: '#ed7357' },
        gaze: { type: 'point2', default: [4, 2] },
        aim: { type: 'point3', default: [1, 2, 3] },
        pose: { type: 'choice', options: ['Idle', 'Wave'], default: 'Idle' },
        subject: { type: 'element', default: 'kiko' },
      },
    },
    ctx,
  );
}
if (trace) {
  const change = async (element: string, mapping: Record<string, unknown>) =>
    registry.run('edit_elements', { composition: 'acceptance', elements: [{ element, mapping }] }, ctx);
  await change('kiko', { attr: 'yaw', driver: 'drift', high: 28 });
  if (fanout) await change('kiko', { attr: 'pitch', driver: 'drift', high: 12 });
  await change('twin', {
    attr: 'yaw',
    ...(fanout ? { driver: 'drift' } : { driver: 'kiko', driverAttr: 'yaw', min: 0, max: 28, low: 0 }),
    high: -32,
    curve: 'quad',
  });
} else if (mapping) {
  await registry.run('edit_elements', { composition: 'acceptance', elements: [{ element: 'twin', mapping: { attr: 'yaw', driver: 'drift', high: 28 } }] }, ctx);
  // Replay a completed proposal in an isolated chat, without account access.
  const info = await tsxElementParams(ctx, file, { element: 'twin' });
  const input = {
    composition: 'acceptance',
    element: 'twin',
    proposeMapping: { attr: 'yaw', high: 31, expected: info.params.find((p) => p.name === 'yaw')!.expected },
  };
  await registry.run('element_params', input, ctx);
  const chat = ctx.chats.create('api', 'acceptance', 'Kiko');
  chat.messages.push(
    { id: 'question', role: 'user', text: '把小 Kiko 的最大转角调到 31°，先看效果。', at: chat.createdAt },
    {
      id: 'reply',
      role: 'agent',
      status: 'done',
      text: '只调整右侧 Kiko 的转头幅度，保留风力的两个关键帧。',
      at: chat.createdAt,
      tools: [{ name: 'element_params', input, ok: true, at: 0 }],
    },
  );
  fs.writeFileSync(path.join(dir, 'chats', chat.id + '.json'), JSON.stringify(chat));
}
const out = path.join(repo, follow ? 'out/627' : 'out/studio-nsh');
fs.mkdirSync(out, { recursive: true });
if (focus) fs.mkdirSync(path.join(repo, 'out/2001'), { recursive: true });
try {
  const server = await listen(createHandler(ctx.project, { registry, ctx }));
  try {
    const address = server.address();
    assert(address && typeof address === 'object');
    // The NSH test sandbox cannot read arbitrary environment variables. Give each launch
    // only this ephemeral loopback URL. Never fall back to a person's running Studio.
    const entry = path.join(repo, 'studio/test', path.basename(run) + '.test.tsx');
    for (const reopen of [false, true]) {
      fs.writeFileSync(
        entry,
        `import { ${check} } from './kiko-case';\n${check}('http://127.0.0.1:${address.port}', '${theme}', ${reopen}${replyId ? ', ' + JSON.stringify(replyId) : along ? ', true, true' : multi ? ', true' : trace ? ', ' + fanout : ''});\n`,
        {
          flag: 'wx',
        },
      );
      try {
        const app = spawn('nsh', ['test', '--target', 'macos', path.relative(path.join(repo, 'studio'), entry)], {
          cwd: path.join(repo, 'studio'),
          stdio: 'inherit',
        });
        const [code] = await once(app, 'exit');
        assert.equal(code, 0);
      } finally {
        fs.unlinkSync(entry);
      }
      const result = await compileTsx(dir, file);
      assert(result.composition, JSON.stringify(result.diagnostics));
      if (follow) {
        const text = fs.readFileSync(entryFile, 'utf8');
        type Follow = { camera: string; on: string | null; spring: unknown; parked: boolean; point: number[] | null; eye: number[] };
        const read = async (at: number) =>
          ((await registry.run('camera_rig', { composition: 'acceptance', cuts: true, at }, ctx)) as { follow: Follow[] }).follow[0]!;
        if (!reopen) {
          assert.match(text, /follow=\{ref\('kiko'\)\}/);
          assert.match(text, /followSpring=\{\{bounce: 0\.3, duration: 0\.8\}\}/);
          assert.match(text, /moga-parked follow place/);
          // at rest on Kiko before it sets off, trailing it on the way, past it a little after it stops (bounce 0.3)
          const [rest, moving, after] = [await read(0.3), await read(1.0), await read(1.9)];
          assert.deepEqual([rest.on, rest.parked], ['kiko', true]);
          assert.ok(Math.abs(rest.eye[0]! - 300) < 0.5, 'at rest ' + rest.eye);
          assert.ok(moving.eye[0]! < 540, 'trails ' + moving.eye);
          assert.ok(after.eye[0]! > 780, 'overshoots a little ' + after.eye);
        } else {
          // stopped: the baked path is back exactly, nothing parked or following
          assert.doesNotMatch(text, /follow=|followSpring|moga-parked/);
          assert.ok(text.replace(/\s+/g, '').includes('x=' + baked(300, 780)), 'baked path back');
          assert.equal((await read(1)).on, null);
        }
        continue;
      }
      if (focus) {
        console.log(
          'focus sharpness',
          JSON.stringify(await checkFocusFile(ctx, entryFile, before, path.join(repo, 'out/2001/focus-' + theme + (reopen ? '-reopen' : '-edit')))),
        );
        continue;
      }
      if (views) {
        if (!reopen) await checkViewWrites(ctx, dir, file, entryFile, handles, cameraMoves, original);
        continue;
      }
      if (axis) {
        if (!reopen) {
          checkAxisWrites(handles.list);
          await readAxisBack(ctx, dir, file, entryFile, handles);
        }
        continue;
      }
      if (depth && !reopen) {
        // #1768: the orbit drag from the frame's centre, the pass's last change, wrote one move_camera about the point
        // the stage said is under it: Kiko, at life size, where the engine's hit finds it on the composition as it was
        // (nothing at the centre was changed before it)
        const orbit = cameraMoves.find((m) => m.orbit);
        assert.ok(orbit, 'the orbit drag wrote a move: ' + JSON.stringify(cameraMoves));
        const about = orbit.about as Point3 | undefined;
        assert.ok(Array.isArray(about) && about.length === 3, 'it turned about the point under the press: ' + JSON.stringify(orbit));
        // the composition as it was pressed on: Kiko's depth, untouched before the drag
        const was = path.join(run, 'was');
        fs.cpSync(path.join(repo, 'engine/fixture/projects/kiko'), was, { recursive: true });
        const engine = serveEngine(was);
        try {
          await engine.load('compositions/depth.tsx');
          // the camera filming where it was pressed, named as camera_rig read it
          const filming = (await registry.run('camera_rig', { composition: 'depth', at: Number(orbit.at ?? 0) }, createContext(was))) as { camera: string };
          assert.equal(orbit.camera, filming.camera);
          const centre = pointUnder(await engine.hit(Number(orbit.at ?? 0), [540, 270]));
          assert.ok(centre && Math.hypot(...([0, 1, 2] as const).map((i) => about[i]! - centre[i]!)) < 4, JSON.stringify({ about, centre }));
          assert.ok(Math.abs(about[2]) < 1e-6, 'Kiko is at life size: ' + JSON.stringify(about));
          console.log('orbit about the point under the press:', JSON.stringify({ about, centre, move: orbit }));
        } finally {
          engine.close();
        }
        // the orbit was the last change: taken back, so the reopened project is the one the rest of the pass left
        const moved = fs.readFileSync(entryFile, 'utf8');
        await registry.run('undo', {}, ctx);
        assert.notEqual(fs.readFileSync(entryFile, 'utf8'), moved, 'the orbit is undone');
      }
      if (depth) {
        const card = await tsxElementParams(ctx, file, { element: 'card', t: 1.5 });
        assert.equal(card.depth?.projection, 'default-50mm');
        assert.ok(card.params.find((p) => p.name === 'originZ')?.stops?.length);
        assert.equal(card.params.find((p) => p.name === 'rotateY')?.stops?.length, 3);
        assert.equal((await tsxElementParams(ctx, file, { element: 'caption' })).depth?.mode, '2d');
        continue;
      }
      if (agent) {
        const camera = (await registry.run('camera_rig', { composition: 'acceptance', camera: 'orbit', at: 2 }, ctx)) as { pose: { eye: number[] } };
        assert.ok(Math.abs(camera.pose.eye[0]! - 990) < 0.01);
        continue;
      }
      if (multi) {
        for (const [frame, active] of [
          [29, 'orbit'],
          [30, 'detail'],
          [59, 'detail'],
          [60, 'orbit'],
          [89, 'orbit'],
          [90, null],
        ] as const) {
          const plan = (await registry.run(
            'camera_rig',
            { composition: 'acceptance', cuts: true, at: frame / 30 },
            ctx,
          )) as import('../core/parent-space.ts').CameraPlan;
          assert.equal(plan.active, active);
          if (along) {
            const a = plan.cameras[0]!;
            assert.equal(a.local.orient, 'path');
            assert.equal(a.local.target, null);
            assert.deepEqual(plan.cameras[1]!.local.target, [540, 244, 0]);
            assert.ok(a.world.forward[2] < -0.9 && a.world.forward[0] > 0);
          }
          assert.deepEqual(plan.cameras[0]!.effective, [
            [0, 30],
            [60, 90],
          ]);
          assert.deepEqual(plan.gaps, [[90, 120]]);
          assert.equal(plan.cameras[0]!.local.lens, 900);
          assert.equal(plan.cameras[1]!.local.lens, 1000);
          assert.equal(plan.cameras[0]!.local.shutter, 120);
          assert.equal(plan.cameras[0]!.local.motionBlurOff, false);
        }
        continue;
      }
      if (orbit) {
        assert.match(fs.readFileSync(entryFile, 'utf8'), /id="orbit"[^>]*rotateY=\{-[\d.]+\}/);
        for (const [at, expected] of [
          [0, 'orbit'],
          [1, 'orbit'],
          [2, 'detail'],
          [3, 'orbit'],
        ] as const) {
          const rig = (await registry.run('camera_rig', { composition: 'acceptance', at }, ctx)) as { camera: string; pose: { eye: number[] } };
          assert.equal(rig.camera, expected);
          if (at === 0) assert.ok(rig.pose.eye[0]! < 300);
          if (at === 1) assert.ok(rig.pose.eye[0]! > 780);
        }
        continue;
      }
      if (rig) {
        const read = async (element: string) => (await tsxElementParams(ctx, file, { element, t: 0 })).now!;
        const a = await read('kiko'),
          b = await read('twin');
        assert.equal(a.yaw, 24);
        assert.equal(b.yaw, theme === 'dark' ? 18 : 12);
        const end = async (element: string) => (await tsxElementParams(ctx, file, { element, t: 1 })).now!;
        assert.equal((await end('kiko')).yaw, 36);
        assert.equal((await end('twin')).yaw, theme === 'dark' ? 30 : 24);
        assert.equal(b.glassesColor, '#ed7357');
        assert.equal(a.blink, false);
        assert.ok((await tsxElementParams(ctx, file, { element: 'rig' })).params.find((p) => p.name === 'turn')?.stops?.length);
        continue;
      }
      if (trace) {
        for (const [t, wind] of [
          [0, 0],
          [0.5, 0.75],
          [1, 1],
        ] as const) {
          const left = await tsxProps(dir, file, 'kiko', t),
            right = await tsxProps(dir, file, 'twin', t),
            source = await tsxProps(dir, file, 'drift', t);
          assert(Array.isArray(left) && Array.isArray(right) && Array.isArray(source));
          assert.equal(left.find((x) => x.name === 'yaw')?.value, 28 * wind);
          if (fanout) assert.equal(left.find((x) => x.name === 'pitch')?.value, 12 * wind);
          assert.equal(right.find((x) => x.name === 'yaw')?.value, -32 * wind || 0);
          assert.deepEqual(source.find((x) => x.name === 'value')?.keys, [
            [0, 0],
            [0.5, 0.75],
            [1, 1],
          ]);
        }
        continue;
      }
      if (mapping) {
        for (const t of [0, 0.5, 1]) {
          const items = await tsxProps(dir, file, 'twin', t);
          assert(Array.isArray(items));
          const yaw = items.find((p) => p.name === 'yaw');
          assert.equal(yaw?.value, 31 * t);
          assert.equal(yaw?.kind, 'expression');
          const left = await tsxProps(dir, file, 'kiko', t);
          assert(Array.isArray(left));
          assert.equal(left.find((p) => p.name === 'yaw')?.value, -8);
        }
        continue;
      }
      const args = await tsxProps(dir, file, 'kiko', 1);
      assert(Array.isArray(args));
      const get = (key: string) => args.find((a) => a.name === key);
      assert.deepEqual(get('blink')?.stops, [
        [0, true],
        [1, false],
      ]);
      assert.equal(get('glassesColor')?.stops?.length, 2);
      assert.notEqual(get('glassesColor')?.value, 'rgba(86, 105, 200, 1)');
      const twin = await tsxProps(dir, file, 'twin', 1);
      assert(Array.isArray(twin));
      assert.equal(twin.find((p) => p.name === 'yaw')?.value, 28);
      assert.match(fs.readFileSync(path.join(dir, 'components/kiko.tsx'), 'utf8'), /y=\{50\}/);
      assert.equal(get('blink')?.value, false);
      assert.deepEqual(get('yaw')?.keys, [
        [0, 0],
        [1, 32],
      ]);
      assert.equal(get('yaw')?.value, 32);
      assert.equal(get('parent')?.value, 'drift');
      assert.match(fs.readFileSync(path.join(dir, file), 'utf8'), /slotOf=\{ref\(['"]seat['"]\)\}/);
    }
    const capture = path.join(
      out,
      follow
        ? 'follow-kiko'
        : focus
          ? 'focus-kiko'
          : views
            ? 'views-kiko'
            : axis
              ? 'axis-kiko'
              : depth
                ? 'depth-kiko'
                : agent
                  ? 'agent-kiko'
                  : along
                    ? 'path-kiko'
                    : multi
                      ? 'multi-kiko'
                      : orbit
                        ? 'orbit-kiko'
                        : rig
                          ? 'controls-kiko'
                          : trace
                            ? fanout
                              ? 'fanout-kiko'
                              : 'chain-kiko'
                            : mapping
                              ? 'mapped-kiko'
                              : 'kiko',
    );
    fs.cpSync(path.join(repo, 'engine/fixture/projects/kiko'), capture, { recursive: true });
    fs.cpSync(path.join(dir, 'components'), path.join(capture, 'components'), { recursive: true });
    fs.copyFileSync(path.join(dir, file), path.join(capture, file));
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  fs.rmSync(run, { recursive: true, force: true });
}
