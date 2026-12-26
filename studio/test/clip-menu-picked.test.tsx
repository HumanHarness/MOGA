// A clip's menu with several clips picked: in random turns, what is picked, the clip it is opened on and the entry. An
// entry that sets something sets it on every picked clip it applies to, in one change, when the clip is one of them;
// else on that clip alone. A clip on a locked track is left out.
import { expect, open, test } from 'nsh/test';

const URL = 'http://127.0.0.1:8790/api/ops/';
const CLIPS = ['main/a', 'main/b', 'top/c', 'locked/d'];
const SOUND = ['main/b', 'top/c'];
const free = (ids: string[]) => ids.filter((id) => !id.startsWith('locked/'));

const ENTRIES = [
  { name: '标签颜色 > 红', op: 'set_layers', sent: { label: 'red' }, on: free },
  { name: '隐藏', op: 'set_layers', sent: { off: true }, on: free },
  { name: '关闭原声', op: 'set_layers', sent: { muted: true }, on: (ids: string[]) => ids.filter((id) => SOUND.includes(id)) },
  { name: '创建副本', op: 'paste_elements', sent: {}, on: (ids: string[]) => ids },
  { name: '删除', op: 'delete_elements', sent: {}, on: (ids: string[]) => ids },
];

test("a clip's menu acts on every picked clip when the clip is one of them", async () => {
  const body = { ok: true, result: {} };
  const app = await open('./clip-label-entry.tsx', {
    platform: 'macos',
    width: 480,
    height: 500,
    locale: 'zh-CN',
    network: Object.fromEntries(['set_layers', 'paste_elements', 'delete_elements'].map((op) => [`POST ${URL}${op}`, { body }])) as never,
  });
  const asked = () => app.requests().filter((r) => ENTRIES.some((e) => r.url === URL + e.op));
  const any = <T,>(of: T[]) => of[Math.floor(Math.random() * of.length)]!;
  for (let n = 1; n <= 40; n++) {
    await app.keyboard.press('f7');
    await app.keyboard.press('0');
    const picked = CLIPS.filter(() => Math.random() < 0.6);
    for (const id of picked) await app.keyboard.press(String(CLIPS.indexOf(id) + 1));
    const entry = any(ENTRIES);
    const clip = any(entry.name === '关闭原声' ? SOUND : free(CLIPS));
    await app.rightClick(`id:clip-${clip}`);
    await app.waitUntil(() => app.menu() !== null);
    // hiding several says how many
    const label = entry.name === '隐藏' ? app.menu()!.find((m) => m.label.startsWith('隐藏'))!.label : entry.name;
    await app.chooseMenuItem(label);
    await app.waitUntil(() => asked().length === n);
    const request = asked()[n - 1]!;
    const sent = JSON.parse(request.body!) as { elements: string[] };
    const turn = `${entry.name} on ${clip}, picked ${picked.join(' ')}`;
    expect([turn, request.url]).toEqual([turn, URL + entry.op]);
    expect([turn, [...sent.elements].sort()]).toEqual([turn, entry.on(picked.includes(clip) ? picked : [clip]).sort()]);
    expect(sent).toEqual({ ...sent, ...entry.sent });
  }
});

test("a locked layer's own row labels it, whatever is picked with it", async () => {
  const app = await open('./clip-label-entry.tsx', { platform: 'macos', width: 480, height: 500, locale: 'zh-CN' });
  await app.keyboard.press('f7');
  for (const [keys, want] of [
    ['1', 'locked/d'],
    ['4', 'locked/d'],
    ['41', 'locked/d main/a'],
    ['431', 'locked/d main/a top/c'],
  ] as const) {
    await app.keyboard.press('0');
    for (const k of keys) await app.keyboard.press(k);
    await app.keyboard.press('f8');
    await app.waitUntil(() => app.texts().at(-1) === want, { timeout: 2000 });
  }
});
