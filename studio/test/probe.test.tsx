import { test } from 'nsh/test';
import { open } from './studio';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
test('probe', async () => {
  const app = await open('./probe/Probe.tsx', {
    locale: 'zh-CN',
    storage: { 'moga.settings': ZH },
    width: 400,
    height: 200,
  });
  await app.wait(2500);
  console.log(JSON.stringify(await app.texts()));
});
