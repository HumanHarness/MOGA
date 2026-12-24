// A text's font picker lists the project's own fonts under 项目 and this machine's under 系统, light and dark; picking a
// machine font copies it into the project first (add_font). nsh test --target web test/font-picker.test.tsx
import { expect, open, test } from 'nsh/test';
import { picture, THEMES } from './pictures';

const url = (op: string) => `http://127.0.0.1:8790/p/first/api/ops/${op}`;
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const FONTS = { bundled: ['sans', 'serif', 'mono', 'flex'], project: ['Field Sans'], system: ['DejaVu Serif', 'Field Sans'] };

for (const colorScheme of THEMES)
  test(`the font picker (${colorScheme})`, async () => {
    const app = await open('./font-picker-entry.tsx', {
      platform: 'web',
      locale: 'zh-CN',
      colorScheme,
      width: 480,
      height: 420,
      network: {
        [`POST ${url('list_tokens')}`]: { body: { ok: true, result: [] } },
        [`POST ${url('list_fonts')}`]: { body: { ok: true, result: FONTS } },
        [`POST ${url('add_font')}`]: { body: { ok: true, result: { family: 'DejaVu Serif', files: ['fonts/DejaVu Serif-Book.ttf'] } } },
      },
    });
    await app.press('id:font-input');
    await app.waitFor('text:DejaVu Serif');
    await app.wait(400);
    await picture(app, out(`font-picker-${colorScheme}`));
    // typing narrows the list (the Combo filters, not the combobox): only the family that holds the words is left
    await app.type('id:font-input', 'dejavu');
    await app.wait(300);
    expect(app.shows('text:Field Sans')).toBe(false);
    await app.press('text:DejaVu Serif');
    await app.wait(400);
    expect(app.requests().filter((r) => r.url === url('add_font')).length).toBe(1);
  });
