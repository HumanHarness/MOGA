// How well search finds what a person editing a video asks for: a copy of the sample project, filled in as a project is
// after some weeks of work (tokens with names, media the agent described, review notes, folders),
// and the queries an editor or the agent types while working, each with the refs it should find. Reports recall (is
// one of them in the top 5, how many of them in the top 10) and ranking (the first right hit at 1, mean reciprocal
// rank), by scenario and in all, and lists the queries that miss.
//   node scripts/bench-search.ts                     every query, writes out/bench/search.json
//   node scripts/bench-search.ts --misses            also every query whose first right hit is not at 1, with its top 5
//   node scripts/bench-search.ts --only token        the scenarios whose name contains "token"
//   node scripts/bench-search.ts --holdout           the held-out queries instead (never tuned against)
//   node scripts/bench-search.ts --compare out/bench/search-before.json   the change against an earlier report
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const { registry } = await import('../ops/registry.ts');
const { createContext } = await import('../ops/context.ts');

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const ONLY = arg('--only');
const BEFORE = arg('--compare');
const MISSES = process.argv.includes('--misses');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-search-'));
fs.cpSync(path.join(REPO, 'examples', 'sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const run = (n: string, i: Record<string, unknown>) => registry.run(n, i, ctx) as Promise<any>;

// ---- the project after some weeks of work ----
for (const [ref, type, value, name] of [
  ['brand.primary', 'color', '#d93025', '品牌主色'],
  ['brand.ink', 'color', '#1b1b1f', '正文墨色'],
  ['brand.paper', 'color', '#fffbfe', '纸底色'],
  ['brand.accent', 'color', '#0b57d0', '强调蓝'],
  ['size.title', 'dimension', '96px', '标题字号'],
  ['size.caption', 'dimension', '40px', '字幕字号'],
  ['motion.quick', 'duration', '200ms', '快速'],
  ['motion.slow', 'duration', '600ms', '慢速'],
  ['font.display', 'fontFamily', 'Noto Sans SC', '标题字体'],
])
  await run('put_token', { ref: `{${ref}}`, type, value, name });

// what the agent wrote down after looking at each file
for (const [ref, text, tags] of [
  ['media:media/coffee.webp', '木桌上的一杯拿铁，奶泡拉花，暖色晨光', ['特写', '静物']],
  ['media:media/desk.webp', '整洁的工作台：笔记本电脑、键盘和一盆绿植，俯拍', ['俯拍']],
  ['media:media/street.webp', '傍晚的城市街道，行人和霓虹招牌，略带运动模糊', ['街景', '夜景']],
  ['media:media/postcard.webp', '一张手写明信片，邮票和邮戳，复古色调', ['特写']],
  ['media:media/music.mp3', '轻快的电子乐，鼓点清楚，约 120 BPM，适合铺在整条片子下面', ['配乐']],
  ['media:media/launch-sequence.mp3', '倒计时滴答声接一声上升的嗖声，最后一下重音', ['音效']],
  ['media:media/app.webm', '手机 App 的操作录屏：打开聊天、输入一句话、画面里的卡片动起来', ['录屏']],
  ['media:media/studio-take.webm', 'Studio 编辑器的屏幕录制：在时间线上拖动片段、改关键帧', ['录屏']],
] as const)
  await run('describe', { ref, text, tags: [...tags] });

// review notes on what was made, some judged good or bad
for (const [composition, t, text, verdict, element] of [
  ['el-panel-chat', 1.2, '字太小了，手机上看不清', 'bad', undefined],
  ['el-outro', 2.5, '功能飞入的节奏太快，一个都没看清就过去了', 'bad', undefined],
  ['el-logo-charge', 0.8, '蓄力那一下很有力量感，保留', 'good', undefined],
  ['x-wipe', 0.3, '转场的颜色和品牌色不一致', 'bad', undefined],
  ['el-ch2', 1, '章节卡的停留时间正好', 'good', undefined],
  ['moga-promo', 40, '这里音乐和画面没对上拍子', 'bad', undefined],
] as const)
  await run('add_note', { composition, t, text, verdict, ...(element ? { element } : {}) });

// folders, as a person files the library
for (const [folder, items] of [
  [
    '片头',
    [
      ['composition', 'el-logo-charge'],
      ['composition', 'el-reel-intro'],
    ],
  ],
  [
    '转场',
    [
      ['composition', 'x-wipe'],
      ['composition', 'x-rise'],
    ],
  ],
  ['面板', ['chat', 'circle', 'compare', 'repeat', 'review', 'taste', 'vague-hold'].map((n) => ['composition', `el-panel-${n}`])],
  [
    '品牌',
    [
      ['token', 'brand.primary'],
      ['token', 'brand.ink'],
      ['token', 'brand.paper'],
      ['token', 'brand.accent'],
    ],
  ],
  ['素材/图片', ['coffee.webp', 'desk.webp', 'street.webp', 'postcard.webp'].map((n) => ['media', `media/${n}`])],
  ['素材/声音', ['music.mp3', 'launch-sequence.mp3'].map((n) => ['media', `media/${n}`])],
] as const)
  await run('move_to_folder', { folder, items: items.map(([kind, name]) => ({ kind, name })) });

if (process.argv.includes('--dump')) {
  const all = (await run('search', { limit: 500 })) as { ref: string; title: string; detail?: string }[];
  for (const h of all) console.log(h.ref.padEnd(40), h.title, '·', h.detail ?? '');
  process.exit(0);
}

// ---- what people ask for while editing, and what each should find ----
// A ref, or "feedback~<words>" for the note whose text holds those words (a note's id is made when it is written).
// Each scenario is a kind of moment in the work; some queries are a person's words (Chinese, colloquial, pinyin,
// a near word), some the agent's (English ids and words in a Chinese project).
type Q = [q: string, want: string[]];
const ch = ['composition:el-ch1', 'composition:el-ch2', 'composition:el-ch3', 'composition:el-ch4'];
const intro = ['composition:el-logo-charge', 'composition:el-reel-intro'];
const outro = ['composition:el-outro', 'composition:el-reel-endcard'];
const wipes = ['composition:x-wipe', 'composition:x-rise'];
const promos = ['composition:moga-promo', 'composition:promo'];
const pics = ['media:media/coffee.webp', 'media:media/desk.webp', 'media:media/street.webp', 'media:media/postcard.webp'];
const recs = ['reference:media/app.webm', 'reference:media/studio-take.webm'];
const brand = ['token:brand.primary', 'token:brand.ink', 'token:brand.paper', 'token:brand.accent'];
const SCENARIOS: Record<string, Q[]> = {
  // a composition by the words of its title
  'composition-title': [
    ['章节卡', ch],
    ['片尾', ['composition:el-outro']],
    ['宣传片', promos],
    ['字幕条', ['composition:x-caption']],
    ['录屏框', ['composition:el-frame-long']],
    ['前后对比', ['composition:el-panel-compare']],
    ['自审', ['composition:el-panel-review']],
    ['名字的由来', ['composition:el-type-name-hold']],
    ['样例宣传片', ['composition:promo']],
    ['teaser', ['composition:el-reel-teaser']],
  ],
  // the way a person says it, not the title's own words
  'composition-colloquial': [
    ['片头', intro],
    ['开场', intro],
    ['开头', intro],
    ['结尾', outro],
    ['logo 动画', ['composition:el-logo-charge']],
    ['标志', ['composition:el-logo-charge']],
    ['转场', wipes],
    ['过场', wipes],
    ['对比面板', ['composition:el-panel-compare']],
    ['第二章', ['composition:el-ch2']],
    ['预告', ['composition:el-reel-teaser']],
    ['字幕', ['composition:x-caption']],
  ],
  // typed fast: pinyin, initials, a slip
  'pinyin-typo': [
    ['zhangjieka', ch],
    ['zjk', ch],
    ['pianwei', ['composition:el-outro']],
    ['zimutiao', ['composition:x-caption']],
    ['xuanchuanpian', promos],
    ['zhuanchang', wipes],
    ['章节片', ch],
    ['宣传篇', promos],
  ],
  // words on screen: "the one that says …"
  'on-screen-text': [
    ['你的审美，AI 记得住', ['composition:el-logo-charge']],
    ['逐帧精确', ['composition:el-outro']],
    ['最新版 MOGA 实录', ['composition:el-ch4']],
    ['标题挤成两行', ['composition:el-panel-repeat', 'composition:el-panel-taste']],
    ['DeepSeek', ['composition:el-panel-chat']],
    ['开头左边那个蓝的', ['composition:el-panel-vague-hold']],
  ],
  // a picture, video or sound, by what is in it
  media: [
    ['咖啡', ['media:media/coffee.webp']],
    ['拿铁', ['media:media/coffee.webp']],
    ['街道', ['media:media/street.webp']],
    ['夜景', ['media:media/street.webp']],
    ['霓虹', ['media:media/street.webp']],
    ['背景音乐', ['media:media/music.mp3']],
    ['配乐', ['media:media/music.mp3']],
    ['BGM', ['media:media/music.mp3']],
    ['音效', ['media:media/launch-sequence.mp3']],
    ['倒计时', ['media:media/launch-sequence.mp3']],
    ['录屏', recs],
    ['手机录屏', ['reference:media/app.webm']],
    ['明信片', ['media:media/postcard.webp']],
    ['绿植', ['media:media/desk.webp']],
    ['图片', pics],
    ['声音', ['media:media/music.mp3', 'media:media/launch-sequence.mp3']],
  ],
  // what was said in review
  feedback: [
    ['字太小', ['feedback~字太小了']],
    ['看不清', ['feedback~字太小了']],
    ['节奏太快', ['feedback~功能飞入的节奏']],
    ['太快', ['feedback~功能飞入的节奏']],
    ['品牌色不一致', ['feedback~转场的颜色']],
    ['没对上拍子', ['feedback~音乐和画面']],
    ['卡点', ['feedback~音乐和画面']],
    ['音乐对不上', ['feedback~音乐和画面']],
    ['蓄力', ['feedback~蓄力那一下', 'composition:el-logo-charge']],
  ],
  // a design token, by its id, name, value or what it is for
  token: [
    ['brand.primary', ['token:brand.primary']],
    ['品牌主色', ['token:brand.primary']],
    ['主色', ['token:brand.primary']],
    ['红色', ['token:brand.primary']],
    ['品牌色', brand],
    ['pinpaizhuse', ['token:brand.primary']],
    ['标题字号', ['token:size.title']],
    ['字号', ['token:size.title', 'token:size.caption']],
    ['200ms', ['token:motion.quick']],
    ['动效时长', ['token:motion.quick', 'token:motion.slow']],
    ['字体', ['token:font.display']],
    ['#d93025', ['token:brand.primary']],
    ['primary', ['token:brand.primary']],
    ['蓝色', ['token:brand.accent']],
    ['背景色', ['token:brand.paper']],
  ],
  // a component to build with, a skill to follow
  'component-skill': [
    ['按钮', ['component:m3e-button', 'component:m3e-icon-button']],
    ['button', ['component:m3e-button', 'component:m3e-icon-button']],
    ['加载', ['component:m3e-loading-indicator']],
    ['loading', ['component:m3e-loading-indicator']],
    ['输入框', ['component:m3e-text-field']],
    ['chip', ['component:m3e-chip']],
    ['加音乐', ['skill:sound']],
    ['音效怎么加', ['skill:sound']],
    ['改评审意见', ['skill:fix-notes']],
    ['3D', ['skill:three-d']],
    ['水墨', ['skill:styles']],
    ['粒子', ['skill:generative']],
    ['logo reveal', ['skill:promo']],
  ],
  // the agent's words: English in a Chinese project
  'agent-english': [
    ['chapter card', ch],
    ['outro', ['composition:el-outro']],
    ['logo', ['composition:el-logo-charge']],
    ['caption', ['composition:x-caption']],
    ['subtitle', ['composition:x-caption']],
    ['transition', wipes],
    ['music', ['media:media/music.mp3']],
    ['sound effect', ['media:media/launch-sequence.mp3']],
    ['screen recording', recs],
    ['brand color', brand],
    ['title font size', ['token:size.title']],
    ['coffee', ['media:media/coffee.webp']],
  ],
};

// Held out: written before any change to search and never tuned against, to tell a real gain from fitting the set
// above. Run with --holdout.
const HOLDOUT: Record<string, Q[]> = {
  holdout: [
    ['片头的标志', ['composition:el-logo-charge']],
    ['开头那段', intro],
    ['最后的结束画面', outro],
    ['第三章', ['composition:el-ch3']],
    ['章节', ch],
    ['宣传', promos],
    ['xcp', promos],
    ['zimu', ['composition:x-caption']],
    ['形状转场', ['composition:x-wipe']],
    ['上漂', ['composition:x-rise']],
    ['圈出来改', ['composition:el-panel-circle']],
    ['AI 评审', ['composition:el-panel-review']],
    ['说了十遍', ['composition:el-panel-repeat']],
    ['反馈变规则', ['composition:el-panel-taste']],
    ['静物特写', ['media:media/coffee.webp', 'media:media/postcard.webp']],
    ['城市', ['media:media/street.webp']],
    ['俯拍的桌面', ['media:media/desk.webp']],
    ['电子乐', ['media:media/music.mp3']],
    ['音乐', ['media:media/music.mp3']],
    ['编辑器录屏', ['reference:media/studio-take.webm']],
    ['App 演示', ['reference:media/app.webm']],
    ['文字太小', ['feedback~字太小了']],
    ['节奏', ['feedback~功能飞入的节奏']],
    ['颜色不对', ['feedback~转场的颜色']],
    ['拍子', ['feedback~音乐和画面']],
    ['正文颜色', ['token:brand.ink']],
    ['墨色', ['token:brand.ink']],
    ['强调色', ['token:brand.accent']],
    ['字幕大小', ['token:size.caption']],
    ['动画速度', ['token:motion.quick', 'token:motion.slow']],
    ['600ms', ['token:motion.slow']],
    ['brand', brand],
    ['Noto', ['token:font.display']],
    ['图标按钮', ['component:m3e-icon-button']],
    ['列表', ['component:m3e-list']],
    ['文本框', ['component:m3e-text-field']],
    ['角色动画', ['skill:characters']],
    ['做个宣传片', ['skill:promo']],
    ['ending', outro],
    ['intro', intro],
    ['opening', intro],
    ['sfx', ['media:media/launch-sequence.mp3']],
    ['red', ['token:brand.primary']],
    ['text field', ['component:m3e-text-field']],
    ['particles', ['skill:generative']],
  ],
};
const SETS = process.argv.includes('--holdout') ? HOLDOUT : SCENARIOS;

// ---- run ----
const notes = ((await run('search', { kind: 'feedback', limit: 500 })) as { ref: string; title: string }[]).map((h) => ({ ref: h.ref, note: h.title }));
const resolve = (w: string) => {
  if (!w.startsWith('feedback~')) return w;
  const e = notes.find((n) => n.note.includes(w.slice(9)));
  if (!e) throw new Error(`no note holds "${w.slice(9)}"`);
  return e.ref;
};
type Row = { scenario: string; q: string; want: string[]; rank: number; recall10: number; top: string[]; ms: number };
const rows: Row[] = [];
for (const [scenario, qs] of Object.entries(SETS)) {
  if (ONLY && !scenario.includes(ONLY)) continue;
  for (const [q, w] of qs) {
    const want = w.map(resolve);
    const t0 = performance.now();
    const hits = (await run('search', { q })) as { ref: string }[];
    const ms = performance.now() - t0;
    const top = hits.map((h) => h.ref);
    const k = top.findIndex((r) => want.includes(r));
    rows.push({
      scenario,
      q,
      want,
      rank: k < 0 ? 0 : k + 1,
      recall10: top.slice(0, 10).filter((r) => want.includes(r)).length / Math.min(want.length, 10),
      top: top.slice(0, 5),
      ms,
    });
  }
}
const sum = (rs: Row[]) => ({
  queries: rs.length,
  hit1: rs.filter((r) => r.rank === 1).length / rs.length,
  hit5: rs.filter((r) => r.rank >= 1 && r.rank <= 5).length / rs.length,
  recall10: rs.reduce((a, r) => a + r.recall10, 0) / rs.length,
  mrr: rs.reduce((a, r) => a + (r.rank ? 1 / r.rank : 0), 0) / rs.length,
  empty: rs.filter((r) => !r.top.length).length,
  ms: rs.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rs.length / 2)]!,
});
const report = {
  all: sum(rows),
  scenarios: Object.fromEntries([...new Set(rows.map((r) => r.scenario))].map((s) => [s, sum(rows.filter((r) => r.scenario === s))])),
  queries: rows.map(({ scenario, q, rank, recall10, top }) => ({ scenario, q, rank, recall10, top })),
};
const before = BEFORE ? (JSON.parse(fs.readFileSync(BEFORE, 'utf8')) as typeof report) : undefined;
const pct = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(5);
const delta = (a: number, b?: number) => (b === undefined ? '' : ` (${a - b >= 0 ? '+' : ''}${((a - b) * 100).toFixed(0)})`);
const line = (name: string, s: ReturnType<typeof sum>, b?: ReturnType<typeof sum>) =>
  console.log(
    `${name.padEnd(24)} n=${String(s.queries).padStart(3)}  hit@1 ${pct(s.hit1)}${delta(s.hit1, b?.hit1)}  hit@5 ${pct(s.hit5)}${delta(s.hit5, b?.hit5)}  recall@10 ${pct(s.recall10)}${delta(s.recall10, b?.recall10)}  MRR ${s.mrr.toFixed(2)}  empty ${s.empty}  ${s.ms.toFixed(0)} ms`,
  );
for (const [s, v] of Object.entries(report.scenarios)) line(s, v, before?.scenarios[s]);
line('ALL', report.all, before?.all);
const missed = rows.filter((r) => (MISSES ? r.rank !== 1 : r.rank === 0));
if (missed.length) {
  console.log(`\n${MISSES ? 'not first' : 'missed'} (${missed.length}):`);
  for (const r of missed) console.log(`  [${r.scenario}] ${r.q}  rank ${r.rank || '-'}  want ${r.want.join(' ')}  top ${r.top.join(' ') || '(nothing)'}`);
}
const out = path.join(REPO, 'out', 'bench');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, SETS === HOLDOUT ? 'search-holdout.json' : 'search.json'), JSON.stringify(report, null, 2) + '\n');
fs.rmSync(dir, { recursive: true, force: true });
