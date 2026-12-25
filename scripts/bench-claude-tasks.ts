// The edits a coding agent makes that MOGA also has an operation for (#2518), as tasks for scripts/bench-claude.ts: a
// small project, what a person asks for, the operations an arm goes without, the result those operations give, and a
// check of what is left on disk. A check reads the compiled composition (its values, boxes or pixels), never how the
// agent got there, so an edit written by hand passes when it comes to the same film.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FORMAT } from '../core/format-version.ts';
import { createContext } from '../ops/context.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { registry } from '../ops/registry.ts';
import { tsxBoxesAt, tsxProps } from '../ops/tsx-compile.ts';
import { readComposition } from './bench-tsx.ts';

const wrap = (id: string, body: string, attrs = '', head = '') => `${head}export default (
  <Composition id="${id}" width={1280} height={720} fps={30} ${attrs}>
${body}
  </Composition>
);
`;
const near = (a: unknown, b: number, e = 0.01) => typeof a === 'number' && Math.abs(a - b) <= e;
const op = (dir: string, name: string, i: object) => registry.run(name, i, createContext(dir)) as Promise<any>;
const props = async (dir: string, comp: string, id: string, t: number) => {
  const p = await tsxProps(dir, `compositions/${comp}.tsx`, id, t);
  if (!Array.isArray(p)) throw new Error(`${comp}/${id} at ${t}: ${JSON.stringify(p).slice(0, 200)}`);
  return Object.fromEntries(p.map((x: any) => [x.name, x.value]));
};
const boxes = async (dir: string, comp: string, ts: number[]) => {
  const f = await tsxBoxesAt(dir, `compositions/${comp}.tsx`, ts);
  if (!('frames' in f)) throw new Error(JSON.stringify(f).slice(0, 300));
  return f.frames as any[][];
};
export type Task = {
  id: string;
  tools: string[];
  text: string;
  files: Record<string, string>;
  gold: (dir: string) => Promise<any>;
  check: (dir: string, gold: string, fx: string, reply: string) => Promise<string | true>;
};
const miss = (...x: (string | false | undefined)[]) => x.filter(Boolean).join('; ') || true;

const TALK = (cam: string, more = '') =>
  wrap(
    'talk',
    `    <Track id="titles">
      <Text id="title" text="今天做一杯手冲" x={640} y={600} size={48} color="#fff" start={3} duration={3} />
    </Track>
    <Track id="main">
${cam}
    </Track>
${more}    <Track id="music" locked={true} sync={false}>
      <Audio id="bgm" src="media/talk.mp4" start={0} duration={20} volume={0.1} />
    </Track>`,
    'timeline="tracks" duration={20}',
  );

const CAM_RIG = (cam: string) =>
  wrap(
    'space',
    `    <Rect id="ground" w={1280} h={720} x={640} y={360} z={-900} scale={4} fill="#101820" />
    <Null id="rig" x={640} y={360} z={-200} rotateY={[{ at: 0, value: 0 }, { at: 4, value: 80 }]} rotateX={10} />
    <Null id="arm" parent="rig" x={120} y={-60} z={90} rotate={15} scale={1.2} />
    <Rect id="cardA" w={320} h={200} x={300} y={260} z={-350} fill="#f5a524" />
    <Rect id="cardB" parent="rig" w={320} h={200} x={420} y={80} z={-150} fill="#75ead2" />
    <Rect id="cardC" w={320} h={200} x={900} y={520} z={-600} fill="#7765df" />
${cam}`,
    'duration={6} background="#0b0f14"',
  );

export const TASKS: Task[] = [
  {
    id: 'split',
    tools: ['split_element'],
    text: '把 talk 里的 cam 在时间线第 7 秒处切成两段，画面和推近动作要跟原来一模一样地接着走；然后只把后半段的音量降到 0.3。',
    files: {
      talk: TALK(
        `      <Video id="cam" src="media/talk.mp4" start={2} duration={10} offset={3} speed={1.5} volume={0.9} x={640} y={360} w={1280} h={720} scale={[{ at: 0, value: 1 }, { at: 8, value: 1.4, ease: 'inOut(2)' }]} opacity={[{ at: 0, value: 0 }, { at: 0.5, value: 1 }, { at: 9, value: 1 }, { at: 10, value: 0 }]} />`,
      ),
    },
    gold: async (d) => {
      const r = await op(d, 'split_element', { composition: 'talk', element: 'cam', at: 7 });
      const f = path.join(d, 'compositions/talk.tsx');
      let k = 0;
      fs.writeFileSync(
        f,
        fs.readFileSync(f, 'utf8').replace(/volume=\{0\.9\}/g, (m) => (k++ ? 'volume={0.3}' : m)),
      );
      return r;
    },
    check: async (d, _g, fx) => {
      const r = await readComposition(d, 'talk');
      const cams = r.all.filter((p: any) => p.tag === 'Video').sort((a: any, b: any) => a.start - b.start);
      if (cams.length !== 2) return `${cams.length} videos`;
      const [a, b] = cams;
      const bad: string[] = [];
      for (let t = 2.1; t < 12; t += 0.3) {
        const o = await props(fx, 'talk', 'cam', t),
          n = await props(d, 'talk', t < 7 ? a.id : b.id, t);
        for (const k of ['scale', 'opacity']) if (!near(Number(o[k]), Number(n[k] ?? 1), 0.004)) bad.push(`${k}@${t.toFixed(1)} ${n[k]} not ${o[k]}`);
      }
      return miss(
        !near(a.start, 2) && `a start ${a.start}`,
        !near(a.end, 7) && `a end ${a.end}`,
        !near(b.start, 7) && `b start ${b.start}`,
        !near(b.end, 12) && `b end ${b.end}`,
        !near(a.attrs.offset, 3) && `a offset ${a.attrs.offset}`,
        !near(b.attrs.offset, 10.5) && `b offset ${b.attrs.offset}`,
        a.attrs.volume !== 0.9 && `a volume ${a.attrs.volume}`,
        b.attrs.volume !== 0.3 && `b volume ${b.attrs.volume}`,
        bad.length > 0 && `${bad.length} samples off: ${bad.slice(0, 3)}`,
      );
    },
  },
  {
    id: 'slip',
    tools: ['slip_elements'],
    text: '把 talk 里 b1、b2、b3 三段素材的内容都往后滑动 12 帧（按时间线的帧算，和按住 Alt 拖动片段一样：时间线上的位置和长度都不动，现在第 12 帧处看到的画面变成片段的第一帧）。',
    files: {
      talk: TALK(`      <Video id="b1" src="media/talk.mp4" start={0} duration={5} offset={2} muted={true} x={640} y={360} w={1280} h={720} />
      <Video id="b2" src="media/talk.mp4" start={5} duration={5} offset={4.5} speed={2} muted={true} x={640} y={360} w={1280} h={720} />
      <Video id="b3" src="media/talk.mp4" start={10} duration={6} offset={1.2} speed={0.5} muted={true} x={640} y={360} w={1280} h={720} />`),
    },
    gold: (d) => op(d, 'slip_elements', { composition: 'talk', elements: ['b1', 'b2', 'b3'], by: 12 }),
    check: async (d) => {
      const r = await readComposition(d, 'talk');
      const f = (id: string) => r.all.find((p: any) => p.id === id);
      return miss(
        ...(
          [
            ['b1', 2.4, 0, 5],
            ['b2', 5.3, 5, 10],
            ['b3', 1.4, 10, 16],
          ] as const
        ).map(([id, o, s, e]) => {
          const p = f(id);
          return !(p && near(p.attrs.offset, o, 0.002) && near(p.start, s) && near(p.end, e)) && `${id} offset ${p?.attrs.offset} (${o})`;
        }),
      );
    },
  },
  {
    id: 'audio',
    tools: ['separate_audio'],
    text: '把 talk 里 cam 和 cam2 的原声分离出来，变成单独的音频片段，方便我后面单独挪声音。听起来要和现在完全一样。',
    files: {
      talk: TALK(
        `      <Video id="cam" src="media/talk.mp4" start={1} duration={7} offset={3} volume={0.8} fadeIn={0.5} x={640} y={360} w={1280} h={720} />
      <Video id="cam2" src="media/talk.mp4" start={8} duration={9} offset={12.5} volume={[{ at: 0, value: 0.2 }, { at: 1, value: 1 }]} x={640} y={360} w={1280} h={720} />`,
        `    <Track id="fx">
      <Audio id="ding" src="media/talk.mp4" start={6} duration={4} volume={0.5} />
    </Track>
`,
      ),
    },
    gold: (d) => op(d, 'separate_audio', { composition: 'talk', elements: ['cam', 'cam2'] }),
    check: async (d, _g, fx) => {
      const r = await readComposition(d, 'talk'),
        o = await readComposition(fx, 'talk');
      const out: any[] = [];
      for (const [id, s, e, off] of [
        ['cam', 1, 8, 3],
        ['cam2', 8, 17, 12.5],
      ] as const) {
        const v = r.all.find((p: any) => p.id === id);
        const a = r.all.find((p: any) => p.tag === 'Audio' && near(p.start, s) && near(p.end, e));
        const was = o.all.find((p: any) => p.id === id)!.attrs;
        out.push(
          !v && `no ${id}`,
          v && v.attrs.muted !== true && v.attrs.volume !== 0 && `${id} not muted`,
          !a && `no audio of ${id}`,
          a && !near(a.attrs.offset ?? 0, off) && `${id} audio offset ${a.attrs.offset}`,
          a && JSON.stringify(a.attrs.volume) !== JSON.stringify(was.volume) && `${id} audio volume ${JSON.stringify(a.attrs.volume)}`,
          a && was.fadeIn !== undefined && a.attrs.fadeIn !== was.fadeIn && `${id} audio fadeIn ${a.attrs.fadeIn}`,
        );
      }
      out.push(!r.all.find((p: any) => p.id === 'ding') && 'ding gone');
      return miss(...out);
    },
  },
  {
    id: 'nest',
    tools: ['nest_elements'],
    text: '把 film 里的 chart、badge、caption、underline 四个元素收进一个新的合成 stats-card，原来的位置放上这个新合成，画面不能有任何变化。',
    files: {
      film: wrap(
        'film',
        `    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Text id="heading" text="本周数据" size={64} x={640} y={90} color="#ffffff" />
    <Chart id="chart" x={640} y={400} start={1.2} duration={5} scale={[{ at: 0, value: 0.6 }, { at: 0.8, value: 1, ease: 'out(3)' }]} />
    <Rect id="line" w={900} h={4} x={640} y={600} fill="#445" />
    <Ellipse id="badge" w={80} h={80} x={[{ at: 0, value: 1000 }, { at: 1, value: 900 }]} y={200} fill="#ff5566" start={2.5} duration={3} />
    <Text id="caption" text="增长 38%" size={40} x={900} y={280} color="#ffffff" start={2.8} duration={4.1} opacity={[{ at: 0, value: 0 }, { at: 0.4, value: 1 }]} />
    <Rect id="underline" w={[{ at: 0, value: 0 }, { at: 0.6, value: 160 }]} h={6} x={900} y={312} fill="#ff5566" start={3.1} duration={3.8} />
    <Text id="source" text="来源：后台" size={24} x={640} y={680} color="#99a" />`,
        'duration={8}',
        'import Chart from "./film/chart.tsx";\n\n',
      ),
      'film/chart': `export default () => (
  <Group id="root">
    <Rect id="bar1" w={90} h={[{ at: 0.2, value: 0 }, { at: 1, value: 180 }]} x={-150} y={0} fill="#75ead2" />
    <Rect id="bar2" w={90} h={[{ at: 0.4, value: 0 }, { at: 1.2, value: 260 }]} x={0} y={0} fill="#f5a524" />
    <Rect id="bar3" w={90} h={t => 120 + 40 * sin(t * 2)} x={150} y={0} fill="#7765df" />
  </Group>
);
`,
    },
    gold: (d) => op(d, 'nest_elements', { composition: 'film', elements: ['chart', 'badge', 'caption', 'underline'], name: 'stats-card' }),
    check: async (d, _g, fx) => {
      const ts = Array.from({ length: 79 }, (_, i) => (i * 3 + 1) / 30);
      const o = await boxes(fx, 'film', ts),
        n = await boxes(d, 'film', ts);
      const ids = ['bar1', 'bar2', 'bar3', 'badge', 'caption', 'underline', 'line', 'heading', 'source'];
      const bad: string[] = [];
      const get = (f: any[], id: string) => {
        const b = f.find((x) => String(x.id).split('/').at(-1) === id);
        return b && [b.x, b.y, b.w, b.h, b.opacity].map((v) => (typeof v === 'number' ? +v.toFixed(2) : v));
      };
      ts.forEach((t, i) =>
        ids.forEach((id) => {
          const a = JSON.stringify(get(o[i], id)),
            b = JSON.stringify(get(n[i], id));
          if (a !== b) bad.push(`${id}@${t.toFixed(2)} ${b} not ${a}`);
        }),
      );
      const src = fs.existsSync(path.join(d, 'compositions/stats-card.tsx'));
      const film = fs.readFileSync(path.join(d, 'compositions/film.tsx'), 'utf8');
      return miss(
        !src && 'no stats-card',
        /id="(chart|badge|caption|underline)"/.test(film) && 'left in film',
        !/stats-card/.test(film) && 'not placed',
        bad.length > 0 && `${bad.length} boxes differ: ${bad.slice(0, 3)}`,
      );
    },
  },
  {
    id: 'rig',
    tools: ['camera_rig'],
    text: '我想手动对一下机位：space 合成第 2 秒时，相机 cam 的眼睛在合成空间里的坐标是多少（x、y、z，像素）？镜头正对的方向（单位向量）是多少？最后一行只回一个 JSON：{"eye":[x,y,z],"forward":[x,y,z]}。不要改文件。',
    files: {
      space: CAM_RIG(
        `    <Camera id="cam" parent="arm" x={[{ at: 0, value: 0 }, { at: 4, value: 200 }]} y={40} z={1500} rotateY={-12} rotateX={6} roll={5} lens={1500} />`,
      ),
    },
    gold: (d) => op(d, 'camera_rig', { composition: 'space', camera: 'cam', at: 2, cuts: true }),
    check: async (_d, _g, fx, reply) => {
      const g = await op(fx, 'camera_rig', { composition: 'space', camera: 'cam', at: 2, cuts: true });
      const w = g.cameras[0].world;
      const m = /\{[^{}]*"eye"[^{}]*\}/.exec(reply);
      if (!m) return 'no JSON';
      const r = JSON.parse(m[0]);
      return miss(
        !w.eye.every((v: number, i: number) => near(v, r.eye[i], 1)) && `eye ${r.eye} not ${w.eye}`,
        !w.forward.every((v: number, i: number) => near(v, r.forward[i], 0.005)) && `forward ${r.forward} not ${w.forward}`,
      );
    },
  },
  {
    id: 'move',
    tools: ['move_camera'],
    text: '在 space 合成第 0 秒，让相机 cam 绕着它正盯着的目标点向右环绕 35 度、再抬高 10 度，和 After Effects 的环绕工具一样：离目标的距离不变，环绕后仍然正对目标。',
    files: { space: CAM_RIG(`    <Camera id="cam" parent="arm" x={60} y={40} z={1100} target={[80, -30, -250]} lens={1500} />`) },
    gold: (d) => op(d, 'move_camera', { composition: 'space', camera: 'cam', at: 0, orbit: { x: -35, y: -10 } }),
    check: async (d, g) => {
      const a = await op(d, 'camera_rig', { composition: 'space', camera: 'cam', at: 0 }),
        b = await op(g, 'camera_rig', { composition: 'space', camera: 'cam', at: 0 });
      return miss(
        !a.pose.eye.every((v: number, i: number) => near(v, b.pose.eye[i], 3)) && `eye ${a.pose.eye} not ${b.pose.eye}`,
        !(a.pose.target && a.pose.target.every((v: number, i: number) => near(v, b.pose.target[i], 1))) && `target ${a.pose.target} not ${b.pose.target}`,
      );
    },
  },
  {
    id: 'look',
    tools: ['look_at'],
    text: '在 space 合成第 1 秒，把相机 cam 转过去正对 cardA、cardB、cardC 三张卡片的中心，机位不要动。',
    files: { space: CAM_RIG(`    <Camera id="cam" parent="arm" x={60} y={40} z={1100} rotateY={8} rotateX={-4} lens={1500} />`) },
    gold: (d) => op(d, 'look_at', { composition: 'space', camera: 'cam', at: 1, elements: ['cardA', 'cardB', 'cardC'] }),
    check: async (d, g) => {
      const q = async (x: string) => (await op(x, 'camera_rig', { composition: 'space', camera: 'cam', at: 1, cuts: true })).cameras[0].world;
      const a = await q(d),
        b = await q(g);
      const dot = a.forward.reduce((s: number, v: number, i: number) => s + v * b.forward[i], 0);
      const deg = (Math.acos(Math.min(1, dot)) * 180) / Math.PI;
      return miss(
        deg > 0.5 && `aims ${deg.toFixed(2)}° off`,
        !a.eye.every((v: number, i: number) => near(v, b.eye[i], 1)) && `eye moved ${a.eye} not ${b.eye}`,
      );
    },
  },
  {
    id: 'text',
    tools: ['convert_text'],
    text: '把 film 里 title 这行字的逐字动画拆成可以单独控制的节点（每个字一个单元的 <Units>），动画效果要和现在一样；拆好后让每个字的颜色单独变成 #ffcc00。',
    files: {
      film: wrap(
        'film',
        `    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Text id="title" text="让它 move 起来" size={96} x={640} y={300} color="#ffffff" start={0.2} opacity={0.9} split="auto" stagger={0.05} staggerFrom="center" unitY={[{ at: 0, value: 40 }, { at: 0.4, value: 0, ease: 'out(3)' }]} unitOpacity={[{ at: 0, value: 0 }, { at: 0.3, value: 1 }]} unitScale={0.9} />`,
        'duration={4}',
      ),
    },
    gold: async (d) => {
      await op(d, 'convert_text', { path: 'compositions/film.tsx', element: 'title', to: 'units' });
      const f = path.join(d, 'compositions/film.tsx');
      const s = fs.readFileSync(f, 'utf8');
      fs.writeFileSync(f, s.replace(/id="title-unit"/, 'id="title-unit" color="#ffcc00"'));
      return 'ok';
    },
    check: pixels('film', [0.25, 0.35, 0.45, 0.6, 0.8, 1.5]),
  },
  {
    id: 'bake',
    tools: ['control_bake_target', 'bake_control'],
    text: '把 meter 合成里由控制器 wind 驱动的动画都烘成普通关键帧，之后不再依赖 wind。每一帧和现在的误差不超过 0.5 像素。wind 自己的关键帧留着。',
    files: {
      meter:
        `export const meta = {"controls":[{"element":"wind","attr":"value","type":"slider","min":0,"max":1,"step":0.01,"scope":"composition"}]};\n` +
        wrap(
          'meter',
          `    <Null id="wind" value={[{ at: 0, value: 0.1 }, { at: 1.5, value: 0.9, ease: 'inOut(3)' }, { at: 3, value: 0.3, ease: 'out(2)' }]} />
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Rect id="bar" h={40} x={640} y={300} w={t => 80 + 640 * prop('wind', 'value')} fill="#75ead2" />
    <Ellipse id="ball" w={60} h={60} y={450} x={t => 300 + 500 * prop('wind', 'value') * prop('wind', 'value') + 20 * sin(t * 5)} fill="#f5a524" start={0.5} duration={3} />`,
          'duration={4}',
        ),
    },
    gold: async (d) => {
      const s = { path: 'compositions/meter.tsx', element: 'wind', control: 0 };
      const p = await op(d, 'control_bake_target', s);
      await op(d, 'bake_control', { ...s, before: p.before });
      return p;
    },
    check: async (d, _g, fx) => {
      const ts = Array.from({ length: 120 }, (_, i) => i / 30);
      const o = await boxes(fx, 'meter', ts),
        n = await boxes(d, 'meter', ts);
      let worst = 0,
        at = '';
      ts.forEach((t, i) =>
        (['bar', 'ball'] as const).forEach((id) => {
          const a = o[i].find((x) => x.id === id),
            b = n[i].find((x) => x.id === id);
          const e = !a && !b ? 0 : !a || !b ? 999 : Math.max(Math.abs(a.x - b.x), Math.abs(a.w - b.w));
          if (e > worst) {
            worst = e;
            at = `${id}@${t.toFixed(2)}`;
          }
        }),
      );
      const s = fs.readFileSync(path.join(d, 'compositions/meter.tsx'), 'utf8');
      const r = await readComposition(d, 'meter');
      return miss(
        /prop\(/.test(s) && 'still linked',
        worst > 0.5 && `off by ${worst.toFixed(2)} at ${at}`,
        !Array.isArray(r.all.find((p: any) => p.id === 'wind')?.attrs.value) && 'wind keys gone',
        ['w', 'x'].some((k) => {
          const e = r.all.find((p: any) => p.id === (k === 'w' ? 'bar' : 'ball'));
          return !Array.isArray(e?.attrs[k]);
        }) && 'not keyframes',
      );
    },
  },
  {
    id: 'preset',
    tools: ['save_preset'],
    text: '把 film 里 title 图层上的效果（不含文字本身）存成一个可以复用的预设，名字叫 title-look，以后要能套到别的图层上。',
    files: {
      film: wrap(
        'film',
        `    <Layer id="title" x={640} y={300}>
      <Text id="words" text="MOGA" size={120} color="#fff" />
      <Draw id="title-draw" in={[ref('words')]} />
      <Blur id="soft" in={ref('title-draw')} radius={[{ at: 0, value: 12 }, { at: 0.6, value: 0 }]} />
      <Glow id="glow" in={ref('soft')} color="#f5a524" radius={18} />
      <Output id="title-out" in={ref('glow')} />
    </Layer>
    <Layer id="badge" x={640} y={520}>
      <Ellipse id="dot" w={80} h={80} fill="#75ead2" />
      <Draw id="badge-draw" in={[ref('dot')]} />
      <Output id="badge-out" in={ref('badge-draw')} />
    </Layer>`,
        'duration={4} background="#101820"',
      ),
    },
    gold: (d) => op(d, 'save_preset', { path: 'compositions/film.tsx', layer: 'title', name: 'title-look', effects: true }),
    check: async (d) => {
      const f = path.join(d, 'presets/title-look.layer.tsx');
      if (!fs.existsSync(f)) return 'no presets/title-look.layer.tsx';
      const t = d + '-applied';
      fs.rmSync(t, { recursive: true, force: true });
      fs.cpSync(d, t, { recursive: true });
      try {
        await op(t, 'apply_preset', { path: 'compositions/film.tsx', layer: 'badge', preset: 'presets/title-look.layer.tsx' });
      } catch (e) {
        return `does not apply: ${(e as Error).message.slice(0, 200)}`;
      }
      const s = fs.readFileSync(f, 'utf8');
      return miss(!/<Blur/.test(s) && 'no Blur', !/<Glow/.test(s) && 'no Glow', /<Text/.test(s) && 'has the text', !/value: 12/.test(s) && 'blur keys lost');
    },
  },
];

/** Whether these times look the same as the operation's own result. */
function pixels(comp: string, ts: number[]) {
  return async (d: string, g: string): Promise<string | true> => {
    if (!/<Units/.test(fs.readFileSync(path.join(d, `compositions/${comp}.tsx`), 'utf8'))) return 'no <Units>';
    const shots = async (dir: string) => {
      const stills = (await op(dir, 'still', { composition: comp, t: ts })) as { file: string }[];
      return stills.map(({ file }) =>
        execFileSync(ffmpeg(), ['-v', 'error', '-i', path.resolve(dir, file), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 }),
      );
    };
    const [a, b] = [await shots(d), await shots(g)];
    const off = a.map((x, i) => x.reduce((n, v, k) => n + (Math.abs(v - b[i]![k]!) > 24 ? 1 : 0), 0));
    return miss(off.some((n) => n > 1500) && `pixels differ at ${ts}: ${off}`);
  };
}

/** A fresh project of the task in `dir`. */
export function make(dir: string, t: Task) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'demo', lang: 'zh', format: FORMAT }, null, 2) + '\n');
  for (const [n, s] of Object.entries(t.files)) {
    const file = path.join(dir, 'compositions', `${n}.tsx`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, s);
  }
  if (!Object.values(t.files).some((s) => s.includes('talk.mp4'))) return;
  fs.mkdirSync(path.join(dir, 'media'));
  const talk = [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=1280x720:r=30:d=30',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=220:duration=30',
    '-pix_fmt',
    'yuv420p',
    '-shortest',
  ];
  execFileSync(ffmpeg(), ['-y', '-v', 'error', ...talk, path.join(dir, 'media', 'talk.mp4')]);
}
