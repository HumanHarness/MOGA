// 标签颜色 in a clip's menu on the desktop, whose dots are bitmaps the system's menu takes (ui/label-dots.ts): each colour,
// in a random order and in light and dark, sets the label it names.
import { expect, open, test } from 'nsh/test';

const URL = 'http://127.0.0.1:8790/api/ops/set_layers';
const NAMES = { 蓝: 'blue', 紫: 'purple', 粉: 'pink', 红: 'red', 陶土: 'clay', 琥珀: 'amber', 绿: 'green', 青绿: 'teal' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`each label colour in a clip's menu sets its own label (${colorScheme})`, async () => {
    const app = await open('./clip-label-entry.tsx', {
      platform: 'macos',
      colorScheme,
      width: 480,
      height: 500,
      locale: 'zh-CN',
      network: { [`POST ${URL}`]: { body: { ok: true, result: {} } } } as never,
    });
    const asked = () => app.requests().filter((r) => r.url === URL);
    const left = Object.entries(NAMES);
    for (let n = 1; left.length; n++) {
      const [[name, label]] = left.splice(Math.floor(Math.random() * left.length), 1) as [[string, string]];
      await app.keyboard.press('f7');
      await app.rightClick('id:clip-main/a');
      await app.waitUntil(() => app.menu() !== null);
      await app.chooseMenuItem(`标签颜色 > ${name}`);
      await app.waitUntil(() => asked().length === n);
      expect((JSON.parse(asked()[n - 1]!.body!) as { label: string }).label).toBe(label);
    }
  });
