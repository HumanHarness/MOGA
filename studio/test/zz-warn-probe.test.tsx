import { open, test } from 'nsh/test';
const SERVER = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
test('probe', async () => {
  const app = await open('./palette-effects-entry.tsx', {
    platform: 'macos', locale: 'zh-CN', width: 1440, height: 900, network: 'live',
    storage: { 'moga.server': SERVER, 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off', 'moga.tabs': JSON.stringify({ width: 360 }) },
  });
  await app.waitFor('id:rail-search', { timeout: 60000 });
  await app.wait(3000);
  console.log('PROBE reqs ' + JSON.stringify(app.requests().slice(0, 10)));
  const ids: string[] = [];
  const walk = (n: any) => { if (n.testID) ids.push(n.testID + (n.hidden ? '(h)' : '') + '@' + Math.round(n.frame.x) + ',' + Math.round(n.frame.width)); n.children.forEach(walk); };
  app.layoutTree().forEach(walk);
  console.log('PROBE ids ' + ids.slice(0, 5).join(' '));
  await app.waitFor('id:rail-search', { timeout: 30000 });
  await app.wait(3000);
  console.log('PROBE: startup done');
  await app.keyboard.press('space');
  await app.wait(3000);
  await app.keyboard.press('space');
  await app.wait(500);
  console.log('PROBE: played');
  await app.keyboard.press('f6');
  await app.waitFor('id:tsx-phase-ready', { timeout: 20000 }).catch(() => console.log('PROBE: no tsx ready'));
  await app.wait(1500);
  console.log('PROBE: tsx tab open');
  await app.press('id:layer-effect-add-badge').catch(() => console.log('PROBE: no badge wand'));
  await app.waitFor('id:palette-row-effect:glow-neon', { timeout: 8000 }).catch(() => console.log('PROBE: no effect rows'));
  await app.wait(1500);
  console.log('PROBE: effect search open');
  await app.type('id:palette-input', '霓虹');
  await app.wait(1500);
  console.log('PROBE: typed');
  await app.keyboard.press('escape');
  await app.wait(800);
  await app.press('id:rail-search');
  await app.waitFor('id:palette-input', { timeout: 5000 }).catch(() => console.log('PROBE: no palette'));
  await app.type('id:palette-input', '暖色');
  await app.wait(2000);
  console.log('PROBE: search typed');
  console.log('PROBE screen: ' + JSON.stringify(app.texts().slice(0, 30)));
}, 120000);
