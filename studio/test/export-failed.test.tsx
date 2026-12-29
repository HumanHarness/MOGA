// Why an export failed can be read whole: its row has room for the beginning, its details say all of it.
import { expect, open, test } from 'nsh/test';
import { picture, THEMES } from './pictures';

for (const colorScheme of THEMES)
  test(`a failed export says all of why ${colorScheme}`, async () => {
    const app = await open('./export-failed-entry.tsx', { width: 400, height: 520, locale: 'en', colorScheme });
    await app.waitFor('id:export-line--1');
    const whole = () => app.texts().some((t) => t.startsWith('moga-gpu could not encode') && t.endsWith('(lib/three.js:2)'));
    expect(whole()).toBe(false);
    await app.press('label:Settings');
    await app.waitFor('text:Reason');
    expect(whole()).toBe(true);
    await picture(app, `../out/studio-nsh/export-failed-${colorScheme}.png`);
  });
