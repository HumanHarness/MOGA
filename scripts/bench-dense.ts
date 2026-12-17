// A timeline with baked motion before and after the requested edit. Same source on every run.
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import type { Read } from './bench-tsx.ts';
import type { TsxEl } from '../core/tsx-tree.ts';

export function denseFixture(dir: string, repo: string, long = false) {
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  for (const file of ['coffee.webp', 'desk.webp', 'street.webp', 'music.mp3'])
    fs.copyFileSync(path.join(repo, 'examples/sample/media', file), path.join(dir, 'media', file));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Dense', lang: 'zh' }));
  const track = (id: string, contents: string) => `  <Track id="${id}">\n${contents}\n  </Track>`;
  const each = (make: (n: number) => string) => Array.from({ length: 12 }, (_, i) => '    ' + make(i)).join('\n');
  const keys = (n: number, length = 180) =>
    Array.from({ length }, (_, j) => `{at:${+(j / 60).toFixed(6)},value:${640 + Math.round(70 * Math.sin(j / 20 + n))}}`).join(',');
  const source = [
    'export default (<Composition id="dense" width={1280} height={720} fps={60} duration={36} timeline="tracks">',
    ...(long ? [track('overlay', `    <Text id="counter" text="行程" start={0} duration={36} x={[${keys(0, 2160)}]} y={50} size={28} />`)] : []),
    track(
      'pictures',
      each(
        (n) => `<Image id="pic${n}" src="media/${n % 2 ? 'desk' : 'street'}.webp" start={${3 * n}} duration={3} w={1280} h={720} x={[${keys(n)}]} y={360} />`,
      ),
    ),
    track(
      'titles',
      each((n) => `<Text id="title${n}" text="行程 ${n + 1}" start={${3 * n + 0.5}} duration={2} size={60} x={640} y={510} />`),
    ),
    track(
      'notes',
      each((n) => `<Text id="note${n}" text="第 ${n + 1} 站" start={${3 * n}} duration={2} size={32} x={640} y={600} />`),
    ),
    track('music', '    <Audio id="music" src="media/music.mp3" volume={0.4} />'),
    '</Composition>);',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'compositions/dense.tsx'), source);
  return dir;
}

// Check the entire tree, including every other key and the order and parent of every element.
const cases: [string, string | string[], (el: TsxEl) => void][] = [
  [
    'dense-range',
    '只把 titles 轨道上在第 6 到 10 秒之间开始的文字下移 35 像素。其他内容和时间不动。',
    (e) => {
      if (['title2', 'title3'].includes(e.id)) e.attrs.y = '{545}';
    },
  ],
  [
    'dense-media',
    '把 pictures 轨道第 22 秒正在显示的图片换成 media/coffee.webp，保留全部关键帧和时间。其他图片不变。',
    (e) => {
      if (e.id === 'pic7') e.attrs.src = '"media/coffee.webp"';
    },
  ],
  [
    'dense-key',
    '把 pic9 的 x 动画在自身第 1.5 秒的关键帧改为 700，只改这一个值。',
    (e) => {
      if (e.id === 'pic9') e.attrs.x = e.attrs.x!.replace(/at:1\.5,value:\d+/, 'at:1.5,value:700');
    },
  ],
  [
    'dense-track',
    '把 notes 轨道上的每个文字都提前结束半秒，开始时间不变。其他轨道保持原样。',
    (e) => {
      if (e.id.startsWith('note') && e.tag === 'Text') e.attrs.duration = '{1.5}';
    },
  ],
  [
    'dense-pair',
    '把 title10 的文字改成「抵达」，字号改为 72，同时把 note10 的纵坐标改成 635。其他内容保持不变。',
    (e) => {
      if (e.id === 'title10') Object.assign(e.attrs, { text: '"抵达"', size: '{72}' });
      if (e.id === 'note10') e.attrs.y = '{635}';
    },
  ],
  [
    'dense-insert',
    [
      '在 notes 轨道第 6 到 10 秒内的第一个完整空隙插入一张 Image，填满这个空隙。id 用 coffee，src 用 media/coffee.webp，x=640、y=360、w=320、h=180，其他属性用默认值。按时间顺序插入，保留原有内容和关键帧。',
      '把刚加的图片缩至 240×135，中心不动。只把 titles 轨道上和它重叠的文字改成「休息」，原有时间和其他所有属性不变。',
    ],
    (e) => {
      if (e.id === 'notes')
        e.children.splice(3, 0, {
          id: 'coffee',
          tag: 'Image',
          attrs: { src: '"media/coffee.webp"', start: '{8}', duration: '{1}', x: '{640}', y: '{360}', w: '{240}', h: '{135}' },
          children: [],
        });
      if (e.id === 'title2') e.attrs.text = '"休息"';
    },
  ],
  [
    'dense-tail',
    '修改 overlay 轨道上 counter 的 x 动画，把第 34.5 秒那个关键帧的值增加 23，其他关键帧和内容全部保留。',
    (e) => {
      if (e.id === 'counter') e.attrs.x = e.attrs.x!.replace(/at:34\.5,value:(\d+)/, (_, n) => 'at:34.5,value:' + (Number(n) + 23));
    },
  ],
];
export const denseTasks = cases.map(([id, text, change]) => ({
  id,
  project: id === 'dense-tail' || id === 'dense-insert' ? ('long' as const) : ('dense' as const),
  open: 'dense',
  reads: ['dense'],
  turns: [text].flat().map((text) => ({ text })),
  done: ({ dense }: Record<string, Read>, base: Record<string, Read>): true | string => {
    const expected = structuredClone(base.dense!.tree);
    const visit = (el: TsxEl) => {
      change(el);
      el.children.forEach(visit);
    };
    expected.root.forEach(visit);
    return isDeepStrictEqual(expected, dense!.tree) || 'The requested change or preservation of the rest of the timeline failed';
  },
}));
