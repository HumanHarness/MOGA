// Feedback in a composition written in TSX (compositions/layers.tsx: 3 s), which has no timeline response of its own.
// With nothing picked, C opens the words on the frame at the playhead; I then O mark a stretch from the first playhead
// time to the second, the playhead stays on the out point and the stretch's two handles sit on the play bar.
// Against `moga serve --project <a copy of examples/tobs with engine/fixture/source/layers.tsx as compositions/layers.tsx>`
// on its default port, on the desktop's own host: nsh test --target macos|linux|windows test/tsx-comment.test.tsx
import { expect, open, test } from 'nsh/test';
import { quiet } from './place';
// MOGA's own keys on track compositions, which these steps press (剪映's are the default)
const MOGA_KEYS = JSON.stringify({ tracks: 'moga' });

const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const ZH = JSON.stringify({ ui: 'zh-CN' });
type App = Awaited<ReturnType<typeof open>>;
const seconds = (v: string | null) => {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(v ?? '');
  return m ? +m[1]! * 60 + +m[2]! : NaN;
};
async function at(app: App, t: number) {
  await app.clear('id:clock');
  await app.type('id:clock', String(t));
  await app.submit('id:clock');
  await app.waitUntil(() => Math.abs(seconds(app.value('id:clock')) - t) < 1e-3, { timeout: 3000 });
}

test('a composition in TSX: C comments on the frame, I and O mark a stretch', async () => {
  const app = await open('./timeline-tsx-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.keys.presets': MOGA_KEYS, 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:rail-chat', { timeout: 60000 });
  await app.keyboard.press('f6');
  await app.waitFor('id:tsx-phase-ready', { timeout: 10000 });
  await quiet(app);

  // nothing picked: C opens the words about the frame at 1.6 s
  await at(app, 1.6);
  await app.keyboard.press('c');
  await app.waitFor('id:toolbar-draft', { timeout: 3000 });
  expect(app.texts().includes('1.60 s')).toBe(true);
  await app.keyboard.press('escape');
  await app.waitUntil(() => !app.shows('id:toolbar-draft'), { timeout: 3000 });

  // I at 1.00 s, O at 2.50 s: a stretch 1.00–2.50 s, the playhead on its end, both its handles on the play bar
  await at(app, 1);
  await app.keyboard.press('i');
  await app.wait(200);
  expect(seconds(app.value('id:clock'))).toBe(1);
  await at(app, 2.5);
  await app.keyboard.press('o');
  await app.wait(200);
  expect(seconds(app.value('id:clock'))).toBe(2.5);
  await app.waitFor('id:note-span-from', { timeout: 3000 });
  await app.waitFor('id:note-span-to', { timeout: 3000 });
  await app.screenshot('../out/studio-nsh/tsx-comment-range.png');
}, 90000);
