// Attribute names in the Studio's language (issue 1792, features/attr-labels.ts), on the web target: a composition in TSX
// opened in Chinese names its card's values 不透明度, 圆角, 描边粗细 in the properties panel, and the same words on the
// timeline's key rows when the card is opened there; a star's radius is 半径, a text's letterSpacing 字距. Pictures land
// in out/studio-nsh/attr-labels-*.png.
// Against a running `moga serve` on its default port whose project has compositions/props.tsx (written by hand beside
// the seed, as the comment at its end shows): nsh test --target web test/attr-labels.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`attribute names in Chinese in the properties panel and on the timeline (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
      },
    });
    await app.waitFor('id:rail-timeline', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', 'props');
    await app.waitFor('id:palette-row-composition:props', { timeout: 5000 });
    await app.press('id:palette-row-composition:props');
    await app.wait(1500);
    await app.press('id:tsx-layer-card-properties');
    await app.waitFor('id:tsx-values-card', { timeout: 5000 });
    await app.wait(800);
    for (const word of ['不透明度', '圆角', '描边粗细', '位置 X', '缩放']) expect(app.shows(`text:${word}`)).toBe(true);
    expect(app.shows('text:strokeWidth')).toBe(false);
    await app.screenshot(out(`attr-labels-card-${colorScheme}`));
    await app.press('id:tsx-layer-card-properties');
    await app.press('id:tsx-layer-badge-properties');
    await app.waitFor('id:tsx-values-badge', { timeout: 5000 });
    expect(app.shows('text:半径')).toBe(true);
    expect(app.shows('text:角数')).toBe(true);
    await app.press('id:tsx-layer-badge-properties');
    await app.press('id:tsx-layer-title-properties');
    await app.waitFor('id:tsx-values-title', { timeout: 5000 });
    expect(app.shows('text:字距')).toBe(true);
    await app.wait(600);
    await app.screenshot(out(`attr-labels-text-${colorScheme}`));
    // the timeline's key rows: the card opened with all its values
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-open-card', { timeout: 10000 });
    await app.press('id:timeline-open-card');
    await app.waitFor('id:timeline-key-name-card-opacity', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`attr-labels-timeline-${colorScheme}`));
  }, 120000);

// compositions/props.tsx:
// export default (
//   <Composition id="props" width={1920} height={1080} fps={30} duration={4}>
//     <Rect id="card" w={640} h={360} x={960} y={540} radius={32} fill="#f5a524" stroke="#ffffff" strokeWidth={4} opacity={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} />
//     <Star id="badge" points={5} radius={120} inner={0.5} x={400} y={300} fill="#2a3a6a" />
//     <Text id="title" text="属性名" x={960} y={900} size={72} color="#ffffff" letterSpacing={0.02} />
//   </Composition>
// );
