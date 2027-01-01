// The words people editing a video use for the same thing: 片头, 开场 and intro are one ask, 配乐 and BGM another, and
// an agent writes English in a Chinese project. search reads a word as any word of its group, and a run of Chinese
// with no spaces ("片头的标志") as the words it is made of, so a query need not use the words a title or a note used.
// Pure data and string work; search-index.ts and search use it.
import { normalize } from './search-text.ts';

/** Each group: words that ask for the same thing in editing (Chinese and English). Not a dictionary: only what a
 * video's library is searched for. */
const GROUPS: string[][] = [
  // parts of a film
  ['片头', '开场', '开头', '开篇', 'intro', 'opening', 'opener'],
  ['片尾', '结尾', '结束', '收尾', 'outro', 'ending', 'endcard', 'end card'],
  ['转场', '过场', '过渡', 'transition', 'wipe'],
  ['字幕', '字幕条', 'caption', 'subtitle', 'subtitles'],
  ['预告', '预告片', 'teaser', 'trailer'],
  ['宣传片', '宣传', '广告', 'promo', 'commercial'],
  ['发布', '发布会', '上线', 'launch', 'release'],
  ['讲解', '解说', '教程', '科普', 'explainer', 'tutorial'],
  ['产品', 'product'],
  ['数据', '统计', 'data'],
  ['图表', 'chart', 'graph'],
  ['手机', 'phone', 'mobile'],
  ['电脑', '笔记本', 'laptop'],
  ['界面', 'ui', 'interface'],
  ['章节', '章节卡', 'chapter'],
  ['标志', 'logo', '徽标'],
  ['标题', 'title', 'headline'],
  ['卡片', '卡', 'card'],
  ['面板', 'panel'],
  ['镜头', 'shot'],
  ['场景', 'scene'],
  ['图层', '元素', 'layer', 'element'],
  ['合成', 'composition'],
  // media
  ['配乐', '背景音乐', '音乐', 'bgm', 'music', 'soundtrack'],
  ['音效', 'sfx', 'sound effect', '声效'],
  ['声音', '音频', 'audio', 'sound'],
  ['配音', '旁白', '人声', 'voice', 'voiceover', 'narration'],
  ['录屏', '屏幕录制', '演示', 'screen recording', 'screencast', 'demo'],
  ['图片', '照片', 'image', 'picture', 'photo'],
  ['视频', '影片', 'video', 'clip', 'footage'],
  ['参考', '参考视频', 'reference'],
  // look and motion
  ['颜色', '配色', 'color', 'colour'],
  ['品牌色', '主色', 'brand color', 'primary'],
  ['背景', '底色', 'background'],
  ['字号', '文字大小', '字大小', 'font size', 'type size'],
  ['字体', 'font', 'typeface', 'font family'],
  ['大小', '尺寸', 'size', 'dimension'],
  ['动效', '动画', '运动', 'motion', 'animation', 'animate'],
  ['时长', '时间', '速度', 'duration', 'speed'],
  ['节奏', '节拍', 'pacing', 'rhythm', 'tempo'],
  ['卡点', '拍子', '对拍', 'beat', 'on beat'],
  ['缓动', '曲线', 'easing', 'curve'],
  ['弹簧', 'spring'],
  ['形状', 'shape'],
  ['粒子', 'particles', 'particle'],
  ['三维', '3d', 'three-d'],
  ['角色', '人物', 'character', 'characters'],
  ['风格', '画风', 'style'],
  ['水墨', 'ink wash'],
  // controls a component draws
  ['按钮', 'button'],
  ['图标按钮', 'icon button'],
  ['加载', 'loading', 'loader', 'spinner'],
  ['输入框', '文本框', '输入', 'text field', 'input'],
  ['列表', 'list'],
  ['标签', 'chip'],
  // review
  ['反馈', '意见', '评审', '批注', 'feedback', 'note', 'review'],
  ['看不清', '太小', '可读性', 'readability', 'legible'],
  ['太快', '太急', 'too fast'],
  ['不一致', '不对', '对不上', '不统一', 'inconsistent', 'mismatch'],
];

const COLOURS: [string, string[]][] = [
  ['red', ['红', '红色', 'red']],
  ['orange', ['橙', '橙色', 'orange']],
  ['yellow', ['黄', '黄色', 'yellow']],
  ['green', ['绿', '绿色', 'green']],
  ['cyan', ['青', '青色', 'cyan']],
  ['blue', ['蓝', '蓝色', 'blue']],
  ['purple', ['紫', '紫色', 'purple']],
  ['pink', ['粉', '粉色', 'pink']],
  ['black', ['黑', '黑色', 'black']],
  ['white', ['白', '白色', 'white']],
  ['gray', ['灰', '灰色', 'gray', 'grey']],
];
for (const [, ws] of COLOURS) GROUPS.push(ws);

const groupsOf = new Map<string, string[][]>();
for (const g of GROUPS)
  for (const w of g) {
    const k = normalize(w);
    groupsOf.set(k, [...(groupsOf.get(k) ?? []), g]);
  }
/** Longest word of any group, in characters: how far a run of Chinese is looked into for one. */
const LONGEST = Math.max(...[...groupsOf.keys()].map((w) => [...w].length));

/** The word and the words of its groups, the word itself first. */
export function alternatives(word: string): string[] {
  const w = normalize(word);
  return [...new Set([w, ...(groupsOf.get(w) ?? []).flat().map(normalize)])];
}

const HAN = /\p{Script=Han}/u;
// words that carry no ask on their own: 的, 那个, 一下, 做个
const STOP = new Set([
  '的',
  '了',
  '个',
  '那',
  '这',
  '那个',
  '这个',
  '一个',
  '那段',
  '这段',
  '一下',
  '把',
  '给',
  '做',
  '做个',
  '有',
  '是',
  '在',
  '和',
  '怎么',
  '哪个',
  '里',
  '上',
]);

/** The pieces a word is read as when it is not found whole: a run of Chinese as the group words in it, longest first,
 * and the rest as pairs of characters (片头的标志 → 片头, 标志; 正文颜色 → 正文, 颜色); any other word as itself. */
export function pieces(word: string): string[] {
  const w = normalize(word);
  if (!HAN.test(w)) return [w];
  const cs = [...w];
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length === 1) out.push(run[0]!);
    for (let k = 0; k + 1 < run.length; k++) out.push(run[k]! + run[k + 1]!);
    run = [];
  };
  for (let i = 0; i < cs.length;) {
    let len = 0;
    for (let n = Math.min(LONGEST, cs.length - i); n >= 2; n--)
      if (groupsOf.has(cs.slice(i, i + n).join('')) || STOP.has(cs.slice(i, i + n).join(''))) {
        len = n;
        break;
      }
    if (!len && STOP.has(cs[i]!)) len = 1;
    if (len) {
      flush();
      const piece = cs.slice(i, i + len).join('');
      if (!STOP.has(piece)) out.push(piece);
      i += len;
    } else run.push(cs[i++]!);
  }
  flush();
  return [...new Set(out.filter((p) => p.trim()))];
}

// English words that carry no ask in a sentence a person or an agent searches with
const STOP_EN = new Set('a an and are as at be by can do for from i in is it like make me my of on or our that the this to we with you your'.split(' '));

/** A sentence as the words it asks for, each with the words that ask for the same ("产品发布 video" → 产品 or product,
 * 发布 or launch, video or clip): for a search that ranks by how many of them a thing holds. Words that ask for nothing
 * are left out, unless there are no others. */
export function askedFor(sentence: string): string[][] {
  const words = joinPhrases(normalize(sentence).split(/\s+/).filter(Boolean));
  const asking = words.filter((w) => !STOP_EN.has(w));
  const all = (asking.length ? asking : words).flatMap((w) => pieces(w));
  return [...new Set(all.length ? all : words)].map(alternatives);
}

/** The colour words a hex colour is found by: its hue (红, red), or black, white or gray. */
export function colourWords(hex: string): string[] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex.trim());
  if (!m) return [];
  const h6 = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!;
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(h6.slice(k, k + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  let name: string;
  if (l < 0.15) name = 'black';
  else if (l > 0.92 && s < 0.6) name = 'white';
  else if (s < 0.15) name = 'gray';
  else {
    const d = max - min;
    const hue = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
    name =
      hue < 15 || hue >= 345
        ? 'red'
        : hue < 40
          ? 'orange'
          : hue < 70
            ? 'yellow'
            : hue < 160
              ? 'green'
              : hue < 195
                ? 'cyan'
                : hue < 255
                  ? 'blue'
                  : hue < 290
                    ? 'purple'
                    : hue < 345
                      ? 'pink'
                      : 'red';
  }
  return COLOURS.find(([n]) => n === name)![1];
}

/** Words that make one phrase of a group kept together ("screen recording", "font size"), the rest as they are. */
export function joinPhrases(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    let n = Math.min(3, words.length - i);
    for (; n > 1; n--) if (groupsOf.has(normalize(words.slice(i, i + n).join(' ')))) break;
    out.push(words.slice(i, i + n).join(' '));
    i += n;
  }
  return out;
}
