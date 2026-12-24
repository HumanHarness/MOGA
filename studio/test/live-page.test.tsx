// The event stream says a file changed (studio/features/live.ts): the preview is drawn again for the files a page is
// made of, and not for one the stage draws nothing from.
import { expect, open, test } from 'nsh/test';

const project = 'http://127.0.0.1:8790/p/editor/api/';
const told = (file: string) => `data: ${JSON.stringify({ file })}\n\n`;

for (const [file, drawn] of [
  ['pages/orbit.html', true],
  ['pages/orbit/scene.js', true],
  ['descriptions.json', false],
] as const) {
  test(`${file} changed: the preview is ${drawn ? '' : 'not '}drawn again`, async () => {
    let streams = 0;
    const app = await open('./live-page-entry.tsx', {
      platform: 'macos',
      network: { ['GET ' + project + 'events']: () => ({ body: streams++ ? '' : told(file), delay: 300 }) },
    });
    await app.waitFor('text:drawn/0');
    // the stream ends after it and is asked for again: what it told is taken by then
    await app.waitUntil(() => streams > 1);
    await app.wait(200);
    expect(app.shows('text:drawn/0')).toBe(!drawn);
  });
}
