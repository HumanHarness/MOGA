// The start screen's 发现项目: the Marketplace's projects (project packages), filtered by picks (MOGA's own first) or one
// of the Marketplace's rankings; the hot and rising ones say how often they were opened this week. Serve with a Hub that
// has project packages and downloads per day (MOGA_HUB_URL), one of them 品牌发布会全片（含素材） by 林小满.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const READY = { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' };

for (const colorScheme of ['light', 'dark'] as const)
  test(`start screen discover filters (${colorScheme})`, async () => {
    const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, colorScheme, network: 'live', storage: READY });
    await app.waitFor('id:launch-explore', { timeout: 20000 });
    await app.wait(3000); // the launch's zoom
    // the shelf follows the projects opened lately as closely as the first screen's rows follow each other
    const left = (await app.layout('id:launch-start'))!;
    const side = (await app.layout('id:launch-side'))!;
    const shelf = (await app.layout('id:launch-explore'))!;
    expect(shelf.y - Math.max(left.y + left.height, side.y + side.height)).toBeLessThan(40);
    await app.screenshot(out(`discover-first-${colorScheme}`));
    await app.press('id:explore-by-hot');
    await app.waitFor('label:打开副本 >> nth=0', { timeout: 10000 });
    await app.scroll('id:launch-explore', 560);
    await app.wait(500);
    await app.screenshot(out(`discover-hot-${colorScheme}`));
    // 打开副本 becomes the download's bar across its card, how far on its right; a press stops it
    await app.press('label:打开副本 >> nth=0');
    const stop = 'label:停止 品牌发布会全片（含素材）';
    await app.waitFor(stop, { timeout: 10000 });
    await app.wait(7000); // a way along: the Hub here sends chunks slowly
    await app.screenshot(out(`discover-opening-${colorScheme}`));
    await app.press(stop);
    await app.waitFor('label:打开副本 >> nth=0', { timeout: 10000 });
    await app.press('id:explore-by-rising');
    await app.wait(1000);
    await app.screenshot(out(`discover-rising-${colorScheme}`));
  }, 90000);
