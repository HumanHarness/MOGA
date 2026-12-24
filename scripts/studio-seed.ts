// A demo project for the Studio's pictures and usability runs: the Tobs example plus judged examples, a template,
// review notes, a reference video with a mark, and a conversation with messages (written, not generated, so no model
// is needed). Prints the project's folder.
// `--lang en` writes everything a person or the agent says in English (the Studio's English pictures), else Chinese.
// `--nested` adds compositions nested in others (badge used once, stamp three times; studio/test/used-in.test.tsx), and
// a reel of two shots stacked in one place that play one after the other (studio/test/nested-pick.test.tsx).
// `--comparison` includes the two versions of the press in the saved reply (studio/test/reply-comparison.test.tsx).
// `--tracks` adds `cut`, a track composition of two tracks (studio/test/timeline-move-track.test.tsx), `street`, `mix`
// and `voice` (a video with its own sound and music under it: studio/test/timeline-clip-wave.test.tsx).
// `--timeline-layers` adds three timed layers for timeline-panel and timeline-range.
// `--units` adds `type`, a text with a text animator and one without (studio/test/timeline-units.test.tsx).
// `--subtitles` adds `subs`, a track composition with three subtitles on tracks of their own over a ground and under a
// logo (studio/test/timeline-nest-clips.test.tsx).
// `--said` (with --tracks) adds what talk.mp4 says and a subtitle file (studio/test/palette-said.test.tsx).
//   node scripts/studio-seed.ts [--reference <video>] [--lang en] [--nested] [--tracks] [--timeline-layers] [--units] [--subtitles] [--said]   then   node scripts/studio-bench.ts --project <dir> --port 8790
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clipsSettled, registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { showcase } from './showcase.ts';
import { cut, mix, street, voice } from './studio-seed-cut.ts';
import { idOf } from '../ops/media-ids.ts';
import { transcriptPath } from '../core/transcript.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const flag = process.argv.indexOf('--reference');
const en = process.argv[process.argv.indexOf('--lang') + 1] === 'en' && process.argv.includes('--lang');
/** The words in the seed's language: Chinese, or English with `--lang en`. */
const L = (zh: string, english: string) => (en ? english : zh);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-studio-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
process.env.MOGA_JSON_STAGE ??= '1'; // the demo is still in JSON when its pictures are drawn; opening it converts it
// Seed in order. Two overlapping feedback renders can leave no room for the next
// media probe under the 4 GiB cap, even though each operation fits on its own.
const run = async (name: string, input: Record<string, unknown>): Promise<any> => {
  const result = await registry.run(name, input, ctx);
  if (name === 'mark_example' || name === 'add_note') await clipsSettled();
  return result;
};

// feedback said before
const good = await run('mark_example', {
  composition: 'teaser',
  scope: 'element',
  element: 'team',
  verdict: 'good',
  note: L('三张卡片依次弹出，节奏刚好', 'The three cards pop in one after another, nicely paced'),
});
await run('mark_example', {
  composition: 'teaser',
  scope: 'frame',
  t: 2.2,
  verdict: 'bad',
  note: L('标题停太久，最后半秒画面是死的', 'The title holds too long; the last half second is dead'),
});
const logoGood = await run('mark_example', {
  composition: 'teaser',
  scope: 'element',
  element: 'logo',
  verdict: 'good',
  note: L('收尾 logo 放大落定很干净', 'The end logo scales up and settles cleanly'),
});
const bad = await run('mark_example', {
  composition: 'teaser',
  scope: 'frame',
  t: 6.2,
  region: { x: 760, y: 560, w: 400, h: 160 },
  layers: ['cta'],
  verdict: 'bad',
  note: L('按钮按下的时候形状来回变形，看着很晃。', 'When the button is pressed its shape wobbles back and forth; it looks shaky.'),
});
await run('promote_example', { id: good.id, name: 'cardTrio' });
await run('add_note', { composition: 'teaser', t: 0, to: 2.67, text: L('标题出现太慢', 'The title comes in too slowly') });
await run('add_note', {
  composition: 'teaser',
  t: 2.2,
  text: L('标题停太久，最后半秒画面是死的，提前接下一个动作', 'The title holds too long and the last half second is dead; start the next move earlier'),
});
// said of one element: it sits on that element's block, not on the lane
await run('add_note', {
  composition: 'teaser',
  t: 3.4,
  element: 'card2',
  text: L('三张卡片依次出场，节奏清楚', 'The three cards come in one by one with a clear rhythm'),
  verdict: 'good',
});

// a reference: the one given, or a generated clip
fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
const ref = path.join(dir, 'media', 'reference.mp4');
if (flag > 0) fs.copyFileSync(process.argv[flag + 1], ref.replace(/\.mp4$/, path.extname(process.argv[flag + 1])));
else execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8', '-pix_fmt', 'yuv420p', ref]);
// a picture and a sound from the sample project: the library shows the one and plays the other. Imported, not copied,
// so each gets its id and `mix` names them by the src the import answers (a copied file has no id until something
// asks for it, and a `media:<id>` that names no file is drawn as nothing); one after the other, as each import writes
// the media table
const sample = { coffee: '', music: '' };
for (const f of ['coffee', 'music'] as const)
  sample[f] = (await run('import_file', { path: path.join(REPO, 'examples/sample/media', f === 'coffee' ? 'coffee.webp' : 'music.mp3') })).src;
const [r] = await run('list_references', {});
await run('mark_example', {
  scope: 'reference',
  reference: r.path,
  from: 1.5,
  to: 3,
  region: { x: Math.round(r.width * 0.1), y: Math.round(r.height * 0.2), w: Math.round(r.width * 0.4), h: Math.round(r.height * 0.4) },
  verdict: 'good',
  note: L('@agent 这里卡片进场的节奏可以照着做', '@agent follow the rhythm of these cards coming in'),
});

// a named version, then the agent's changes in answer to the conversation below, kept in the history
await run('snapshot', { name: L('给客户的第一版', 'First cut for the client') });
const checkpoint = history.checkpoint(ctx.project);
const agent = { ...ctx, surface: 'mcp' as const, by: { chat: 'cdemo0001', message: 'mdemo02' } };
// the agent's first answer remakes the plain first cut with live footage, textures and glows (examples/showcase), so a
// before and after shows a real difference; --plain keeps the first cut (no footage is fetched)
if (!process.argv.includes('--plain')) {
  const doc = await showcase(dir);
  // two elements by the title with names longer than a chip, one in each language: the selection toolbar's nearby
  // chips show a long name whole, wrapped (studio/test/nearby.test.tsx)
  const LONG: Record<string, string> = {
    rec: '录制标记：左上角一闪一闪的红点和 REC 字样',
    'frame-tl': 'Top-left corner bracket that frames the opening title card',
  };
  // the document may still be scenes of layers (version 1) or elements: every list of things with ids, all the way down
  const named = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(named);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (typeof o.id === 'string' && LONG[o.id]) o.name = LONG[o.id];
    for (const k of ['scenes', 'layers', 'elements']) named(o[k]);
  };
  named(doc);
  await registry.run(
    'put_composition',
    {
      name: 'teaser',
      composition: doc,
      message: L('换成实拍素材、纹理和光效，镜头慢推', 'Live footage, textures and glows instead of flat colour, with a slow push in'),
    },
    agent,
  );
}
// colour labels and icons, as the agent gives them when it makes compositions
await run('set_label', { composition: 'teaser', icon: 'rocket' });
await run('set_label', { composition: 'teaser-slash', label: 'pink', icon: 'sparkles' });
for (const [element, label, icon] of [
  ['intro', 'blue', 'film'],
  ['team', 'green', 'users'],
  ['action', 'pink', 'mouse-pointer-click'],
  ['endcard', 'red', 'party-popper'],
])
  await run('set_label', { composition: 'teaser', element, label, icon });
// the button's place in the document: the "action" composition nested in the teaser
const teaser = await run('get_composition', { name: 'teaser' });
const action = teaser.elements.findIndex((e: { id: string }) => e.id === 'action');
const cta = teaser.elements[action].elements.findIndex((l: { id: string }) => l.id === 'cta');
// two comments the agent worked on: one fix the person accepted (kept from then on), one waiting for their look
const press = await run('add_note', {
  composition: 'teaser',
  t: 6.2,
  element: 'cta',
  text: L('按钮按下的时候形状来回变形', 'When the button is pressed its shape wobbles'),
});
const small = await run('add_note', {
  composition: 'teaser',
  t: 9.2,
  element: 'logo',
  text: L('logo 再大一点，手机上看不清', 'Make the logo a bit bigger; it is hard to read on a phone'),
});
// each change names the comment it answers, so the reply's card says which feedback each element is for
const pressed1 = await run('get_composition', { name: 'teaser' });
pressed1.elements[action].elements[cta].motion[1] = { use: 'press', at: 1.4, scale: 0.96 };
await registry.run(
  'put_composition',
  {
    name: 'teaser',
    composition: pressed1,
    message: L('按下只缩放 0.96，圆角不变', 'Press only scales to 0.96; the corners stay'),
    feedback: [press.id],
    // and what it followed: the rule against a morphing shape, the bad mark on this press, the project's taste
    basis: ['rule:motion/shape-morph', `feedback:${bad.id}`, 'taste'],
  },
  agent,
);
// the version that change made: the reply cites it, a chip that opens it before and after
const pressed = history.head(ctx.project)!.id;
await registry.run(
  'set_props',
  {
    composition: 'teaser',
    element: 'logo',
    props: { fontSize: 260 },
    message: L('结尾 logo 放大到 260，看得清', 'End logo up to 260, readable now'),
    feedback: [small.id],
    basis: ['rule:text/too-small', 'rule:layout/collision', `feedback:${logoGood.id}`],
  },
  agent,
);
// the person kept the press and marked its comment resolved, so that change is its fix; the logo still waits for a look
await run('review_change', { from: checkpoint, to: history.head(ctx.project)!.id, units: ['c:teaser/action/cta'], decision: 'accept' });
await run('review_note', { composition: 'teaser', id: press.id, verdict: 'accepted' });

// a conversation about the bad press, with the agent's answer
const at = (m: number) => new Date(Date.now() - m * 60000).toISOString();
fs.mkdirSync(path.join(dir, 'chats'), { recursive: true });
fs.writeFileSync(
  path.join(dir, 'chats', 'cdemo0001.json'),
  JSON.stringify(
    {
      id: 'cdemo0001',
      title: L('这里按钮按下的时候形状来回变形，看着很晃', 'The button wobbles when it is pressed here; it looks shaky'),
      engine: 'deepseek',
      createdAt: at(30),
      messages: [
        {
          id: 'mdemo01',
          role: 'user',
          text: L('这里按钮按下的时候形状来回变形，看着很晃', 'The button wobbles when it is pressed here; it looks shaky'),
          at: at(30),
          quotes: [{ kind: 'moment', composition: 'teaser', t: 6.2, region: { x: 760, y: 560, w: 400, h: 160 }, layers: ['cta'] }],
        },
        // the reply in the order it happened: a thought, a tool, what it found, more tools, what it did; and what it took
        (() => {
          const found = L(
            `记成反例了（${bad.id}）。按下时圆角从 full 弹到 medium 再弹回去，0.3 秒里变了三次形。`,
            `Kept it as a bad example (${bad.id}). On press the corners spring from full to medium and back, three shape changes in 0.3 s.`,
          );
          // what it changed, cited as the app shows it: the element and the version, each a chip (agent/chat.ts CITING)
          const did = L(
            `我把 <mention kind="element" composition="teaser" id="cta"/> 的按下改成只缩放 0.96，圆角不变 <mention kind="commit" id="${pressed}"/>，lint 也过了。`,
            `I made the press of <mention kind="element" composition="teaser" id="cta"/> only scale to 0.96 with the corners unchanged <mention kind="commit" id="${pressed}"/>, and lint passes.`,
          );
          const text = `${found}\n\n${did}`;
          return {
            id: 'mdemo02',
            role: 'agent',
            text,
            at: at(29),
            status: 'done',
            checkpoint,
            thinking: [
              {
                text: L(
                  '用户圈出了 6.2 秒的按钮。先把这一刻记成反例，再看按下时的动效：圆角在变，说明 shape 也做了关键帧。',
                  'The person circled the button at 6.2 s. Keep that moment as a bad example first, then look at the press: the corners change, so shape is keyframed too.',
                ),
                at: 0,
                tools: 0,
              },
            ],
            tools: [
              { name: 'mark_example', input: { composition: 'teaser', scope: 'frame', t: 6.2 }, ok: true, at: 0 },
              { name: 'look', input: { composition: 'teaser', element: 'cta', t: 6.2 }, ok: true, at: 0 },
              // a sticker that was over the button, taken away: gone, its chip cannot be pressed
              { name: 'patch_composition', input: { name: 'teaser', patch: [{ op: 'remove', path: '/elements/sticker' }] }, ok: true, at: found.length },
              { name: 'set_props', input: { composition: 'teaser', element: 'cta' }, ok: true, at: found.length },
              { name: 'lint', input: { composition: 'teaser' }, ok: true, at: found.length },
              ...(process.argv.includes('--comparison')
                ? [
                    {
                      name: 'show_in_studio',
                      input: {
                        compare: [
                          { composition: 'teaser', version: checkpoint, title: L('原版', 'Original') },
                          { composition: 'teaser', version: pressed, title: L('只缩放', 'Scale only') },
                        ],
                        t: 6.2,
                      },
                      ok: true,
                      at: found.length,
                    },
                  ]
                : []),
            ],
            usage: { input: 18342, output: 612, ms: 21400 },
          };
        })(),
      ],
    },
    null,
    2,
  ),
);
// an agent outside MOGA (Claude Code over MCP, no conversation here) changed two things on its own: they wait for a
// look in the stack over the preview
const outsider = { ...ctx, surface: 'mcp' as const, client: 'claude-code', session: 'sdemo01' };
const tight = await run('add_note', {
  composition: 'teaser',
  t: 1.2,
  element: 'headline',
  text: L('标题和副标题挤在一起', 'The title and the subtitle are crammed together'),
});
await registry.run(
  'set_props',
  {
    composition: 'teaser',
    element: 'headline',
    props: { y: 470 },
    message: L('标题往上挪一点，给副标题留气口', 'Headline up a little to give the subtitle room'),
    feedback: [tight.id],
  },
  outsider,
);
if (process.argv.includes('--nested')) {
  const card = (title: string, id: string, fill: string) => ({
    version: 2,
    meta: { title, width: 1920, height: 1080, fps: 30, duration: 2, background: '{md.sys.color.surface-container}' },
    elements: [
      { id: `${id}-box`, type: 'shape', props: { x: 960, y: 540, w: 900, h: 400, radius: 48, fill } },
      { id: `${id}-text`, type: 'text', props: { text: title, x: 960, y: 540, fontSize: 120, color: '{md.sys.color.on-primary-container}' } },
    ],
  });
  const nest = (id: string, composition: string, start: number, end: number, y = 540) => ({
    id,
    type: 'composition',
    start,
    end,
    props: { composition, x: 960, y, w: 960, h: 540 },
  });
  const film = (title: string, elements: unknown[]) => ({
    version: 2,
    meta: { title, width: 1920, height: 1080, fps: 30, duration: 8, background: '{md.sys.color.surface}' },
    elements,
  });
  await run('put_composition', { name: 'badge', composition: card(L('徽章', 'Badge'), 'badge', '{md.sys.color.primary-container}') });
  await run('put_composition', { name: 'stamp', composition: card(L('印章', 'Stamp'), 'stamp', '{md.sys.color.tertiary-container}') });
  await run('put_composition', {
    name: 'intro',
    composition: film(L('片头', 'Intro'), [nest('badge-a', 'badge', 1, 3, 300), nest('stamp-a', 'stamp', 3, 5, 780)]),
  });
  await run('put_composition', { name: 'outro', composition: film(L('片尾', 'Outro'), [nest('stamp-b', 'stamp', 0, 2), nest('stamp-c', 'stamp', 4, 8)]) });
  // shots stacked in one place, each element spanning the whole reel as nests made before they took their own length:
  // shot-one plays 0–2 s on top, shot-two from 4 s under it (studio/test/nested-pick.test.tsx)
  await run('put_composition', { name: 'shot-one', composition: card(L('第一镜', 'Shot one'), 'one', '{md.sys.color.primary-container}') });
  await run('put_composition', { name: 'shot-two', composition: card(L('第二镜', 'Shot two'), 'two', '{md.sys.color.tertiary-container}') });
  const full = (id: string, composition: string, start: number) => ({
    id,
    type: 'composition',
    props: { composition, x: 960, y: 540, w: 1920, h: 1080, start },
  });
  await run('put_composition', { name: 'reel', composition: film(L('样片', 'Reel'), [full('shot-two', 'shot-two', 4), full('shot-one', 'shot-one', 0)]) });
}
if (process.argv.includes('--tracks')) {
  await run('put_composition', { name: 'cut', composition: cut(L) });
  await run('put_composition', { name: 'street', composition: street(L) });
  // a video that plays its own sound: a tone at full scale with two pauses, for `voice`'s waveforms
  // prettier-ignore
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6',
    '-filter_complex', "[1:a]volume='if(between(t,1.5,2.2)+between(t,3.6,4),0,4+3*sin(t*5))':eval=frame[a]", '-map', '0:v', '-map', '[a]', '-shortest',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(dir, 'media', 'talk.mp4')]);
  await run('put_composition', { name: 'voice', composition: voice(L) });
  await run('put_composition', { name: 'mix', composition: mix(L, sample) });
}
if (process.argv.includes('--timeline-layers')) {
  const tsx = `export default (
  <Composition id="timed" width={1920} height={1080} fps={30} duration={10}>
    <Rect id="endcard" start={7} duration={3} w={800} h={400} fill="{md.sys.color.secondary}" />
    <Rect id="team" start={3} duration={4} w={800} h={400} fill="{md.sys.color.primary}" />
    <Rect id="intro" duration={3} scale={1} x={960} y={540} w={800} h={400} fill="{md.sys.color.tertiary}" />
  </Composition>
);
`;
  await run('put_composition', { name: 'timed', tsx });
}
if (process.argv.includes('--units')) {
  const tsx = `export default (
  <Composition id="type" width={1920} height={1080} fps={30} duration={4}>
    <Rect id="ground" w={1920} h={1080} x={960} y={540} fill="{md.sys.color.surface}" />
    <Text
      id="title"
      text="让每个字依次出现"
      size={140}
      x={960}
      y={480}
      color="{md.sys.color.on-surface}"
      split="auto"
      stagger={0.06}
      unitY={[{ at: 0.3, value: 60 }, { at: 0.8, value: 0, ease: 'out(3)' }]}
      unitOpacity={[{ at: 0.3, value: 0 }, { at: 0.6, value: 1 }]}
    />
    <Text id="kicker" text="Text animators" size={56} x={960} y={680} color="{md.sys.color.primary}" />
  </Composition>
);
`;
  await run('put_composition', { name: 'type', tsx });
}
if (process.argv.includes('--subtitles')) {
  const line = (id: string, text: string, start: number, y: number) =>
    `<Text id="${id}" text="${text}" size={64} x={960} y={${y}} color="{md.sys.color.on-surface}" start={${start}} duration={2} />`;
  const tsx = `export default (
  <Composition id="subs" timeline="tracks" width={1920} height={1080} fps={30} duration={8}>
    <Track id="main">
      <Rect id="ground" w={1920} h={1080} x={960} y={540} fill="{md.sys.color.surface-container}" start={0} duration={8} />
    </Track>
    <Track id="sub1">
      ${line('line1', L('第一句字幕', 'The first line'), 0.5, 900)}
    </Track>
    <Track id="sub2">
      ${line('line2', L('第二句字幕', 'The second line'), 2.5, 900)}
    </Track>
    <Track id="sub3">
      ${line('line3', L('第三句字幕', 'The third line'), 4.5, 900)}
    </Track>
    <Track id="logo">
      <Ellipse id="mark" w={120} h={120} x={1760} y={160} fill="{md.sys.color.primary}" start={0} duration={8} />
    </Track>
  </Composition>
);
`;
  await run('put_composition', { name: 'subs', tsx });
}
// `--said` (with --tracks): what talk.mp4 says, written down as transcribe writes it, and a subtitle file of three
// lines, for the palette's moments said (studio/test/palette-said.test.tsx)
if (process.argv.includes('--said')) {
  const talk = path.join(dir, 'media', 'talk.mp4');
  const id = idOf(dir, talk);
  if (!id) throw new Error('--said needs --tracks (media/talk.mp4)');
  const lines = [
    L('先把水烧开。', 'First boil the water.'),
    L('水温到九十二度。', 'Wait for ninety two degrees.'),
    L('再慢慢倒进滤杯。', 'Then pour it into the filter.'),
  ];
  // each line two seconds, its words (a character, or an English word) one after another
  const words = lines.flatMap((l, k) => {
    const parts = en ? l.split(' ') : [...l];
    return parts.map((text, n) => ({ text: en && n ? ' ' + text : text, start: k * 2 + n * 0.2, end: k * 2 + (n + 1) * 0.2 }));
  });
  const f = path.join(dir, transcriptPath(id));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ version: 1, media: id, hash: '', duration: 6, lang: en ? 'en' : 'zh', by: 'seed', made: '', segments: [], words }));
  fs.writeFileSync(
    path.join(dir, 'media', 'steps.srt'),
    [L('第一步：称豆子', 'Step one: weigh the beans'), L('第二步：磨粉', 'Step two: grind them'), L('第三步：闷蒸', 'Step three: let it bloom')]
      .map((t, k) => `${k + 1}\n00:00:0${k * 2},000 --> 00:00:0${k * 2 + 1},500\n${t}\n`)
      .join('\n'),
  );
}
// The revert-row test compares edits made after the Studio upgrade, at the paths it can revert today.
if (process.argv.includes('--review-changes')) {
  await run('separate_compositions', {});
  for (const [fontSize, message] of [
    [220, L('缩小结尾标志', 'Reduce the end logo')],
    [280, L('再放大结尾标志', 'Enlarge the end logo again')],
  ] as const)
    await registry.run('set_props', { composition: 'endcard', element: 'logo', props: { fontSize }, message }, outsider);
}
// Always create the test content here in the disposable project, never through a running Studio.
if (process.argv.includes('--version-grid')) {
  const name = 'version-grid-demo';
  for (const k of [0, 1, 2, 3]) {
    const duration = 4 + k;
    const meta = { title: '节奏练习', width: 1920, height: 1080, fps: k % 2 === 0 ? 24 : 60, duration, background: '{md.sys.color.surface}' };
    const elements = Array.from({ length: 17 }, (_, i) => {
      const phase = (i - 8) * 0.51 + k * 1.2;
      const fill = ['primary', 'secondary', 'tertiary', 'primary'][k];
      return {
        id: `ribbon-${i}`,
        type: 'shape',
        start: 0,
        end: duration,
        props: { x: 320 + i * 80, y: 540, w: 64, h: 235 + 155 * Math.cos(phase * 2), radius: 32, fill: `{md.sys.color.${fill}}`, rotate: k * 10 },
        anim: [{ prop: 'y', from: 540 + 250 * Math.sin(phase), to: 540 + 250 * Math.cos(phase), at: 0, dur: duration, ease: 'linear' }],
      };
    });
    const music = { id: 'music', type: 'audio', start: 0, end: duration, props: { src: '/media/music.mp3', in: k, volume: 0.2 } };
    await run('put_composition', { name, composition: { version: 2, meta, elements: [...elements, music] } });
  }
}
await clipsSettled();
await ctx.renderer.close();
console.log(dir);
