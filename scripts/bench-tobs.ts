// Real edits that mix local key times and static values. Check both compositions, including unrelated animation.
import { isDeepStrictEqual } from 'node:util';
import { isKeys, plain, type Read } from './bench-tsx.ts';

type Change = [element: string, attr: string, value: number, at?: number];
type Reads = Record<string, Read>;

const reads = ['teaser', 'teaser-slash'];

function mixedEdit(id: string, open: string, text: string, changes: Change[]) {
  return {
    id,
    open,
    reads,
    turns: [{ text }],
    done(result: Reads, base: Reads): true | string {
      for (const name of reads) {
        const expected = base[name]!;
        const actual = structuredClone(result[name]!);
        if (name === open) {
          for (const [element, attr, value, at] of changes) {
            const matches = expected.all.filter((e) => e.id === element);
            if (matches.length !== 1) throw new Error(`Fixture needs one ${element}`);
            const target = matches[0]!.el;
            const edited = actual.all.find((e) => e.id === element)?.el;
            if (!edited) return `Missing ${element}`;
            const source = target.attrs[attr] ?? '';
            const got = edited.attrs[attr] ?? '';
            const prior = plain(source);
            let wanted = prior;
            if (at === undefined) {
              // (a size kept as its token, {token("video.type.headline")}, rests too)
              const rests = typeof prior === 'number' || source.startsWith('{token(');
              if (!rests || prior === value) throw new Error(`Fixture changed at ${element}.${attr}`);
              wanted = value;
            } else {
              const hits = isKeys(prior) ? prior.filter((k) => k.at === at) : [];
              if (hits.length !== 1 || hits[0]!.value === value) throw new Error(`Fixture changed at ${element}.${attr} @ ${at}`);
              hits[0]!.value = value;
            }
            if (!isDeepStrictEqual(plain(got), wanted)) return `Wrong value or animation on ${element}.${attr}`;
            // Accept equivalent formatting of the edited value. Everything else must still match.
            edited.attrs[attr] = source;
          }
        }
        if (!isDeepStrictEqual([actual.tree, actual.files], [expected.tree, expected.files])) return `Unrequested change in ${name}`;
      }
      return true;
    },
  };
}

export const mixedTasks = [
  mixedEdit(
    'tobs-type',
    'teaser-slash',
    '把开场「Skill，一个 / 就到」字号缩到 104，向上移 16，逐字入场在本地 0.3 秒的 unitY 改成 30。副标题「Tobs 新功能」同时上移 16，0.6 秒的 unitBlur 改成 8。其他内容和合成保持原样。',
    [
      ['headline', 'size', 104],
      ['headline', 'y', 484],
      ['headline', 'unitY', 30, 0.3],
      ['sub', 'y', 604],
      ['sub', 'unitBlur', 8, 0.6],
    ],
  ),
  mixedEdit(
    'tobs-action',
    'teaser',
    '把第 6 秒「一句话，组一支小队」的字号减 8，逐字 unitY 本地 0.2 秒的值改成 36。「建一个技术小队」按钮增高到 108，按钮中心下移 12。片尾的 Tobs 字号改成 148，网址上移 18。其他内容和合成保持原样。',
    [
      ['ask', 'size', 80],
      ['ask', 'unitY', 36, 0.2],
      ['cta', 'h', 108],
      ['cta', 'y', 632],
      ['logo', 'size', 148],
      ['url', 'y', 82],
    ],
  ),
];

// A tool call's preamble is also part of the reply. Parse the same text a caller would receive.
export const queryTask = {
  id: 'tobs-query',
  open: 'teaser-slash',
  reads,
  turns: [{ text: '不要修改工程。只返回一个 JSON 数组，依次给出开场 headline 的 unitY 和片尾 logo 的 letterSpacing 各自第一个关键帧的数值。' }],
  done(result: Reads, base: Reads, reply?: string): true | string {
    if (reads.some((name) => !isDeepStrictEqual([result[name]!.tree, result[name]!.files], [base[name]!.tree, base[name]!.files]))) return 'Unexpected edit';
    const first = (id: string, attr: string) => {
      const keys = base['teaser-slash']!.all.find((p) => p.id === id)?.attrs[attr];
      if (!isKeys(keys)) throw new Error(`Missing animation on ${id}.${attr}`);
      return keys[0]!.value;
    };
    const expected = [first('headline', 'unitY'), first('logo', 'letterSpacing')];
    try {
      return isDeepStrictEqual(JSON.parse(reply ?? ''), expected) || 'Wrong keyframe values';
    } catch {
      return 'Expected a JSON-only reply';
    }
  },
};
