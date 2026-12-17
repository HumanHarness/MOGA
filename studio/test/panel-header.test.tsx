import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const) {
  test(
    'header overflow ' + colorScheme,
    async () => {
      const app = await open('./panel-header-entry.tsx', { width: 760, height: 520, colorScheme, locale: colorScheme === 'light' ? 'zh-CN' : 'en-US' });
      if (colorScheme === 'dark') await app.keyboard.press('f5');
      await app.waitFor('id:header-more-camera');
      await app.wait(300);
      const shot = async (name: string) => app.screenshot('../out/studio-nsh/header-' + name + '-' + colorScheme + '.png');
      await shot('narrow');
      expect(app.shows('id:camera-device')).toBe(false);
      const header = app.layout('id:header-chat')!;
      const more = app.layout('id:header-more-camera')!;
      expect(more.x + more.width <= header.x + header.width).toBe(true);
      await app.press('id:header-more-camera');
      await app.waitFor('id:camera-device');
      await shot('more');
      await app.press(colorScheme === 'light' ? 'text:镜像' : 'text:Mirror');
      await app.press('id:camera-fit');
      await app.press(colorScheme === 'light' ? 'text:选择摄像头' : 'text:Choose camera');
      await app.waitFor(colorScheme === 'light' ? 'text:默认摄像头' : 'text:Default camera');
      await shot('picker');
      await app.keyboard.press('escape');
      await app.keyboard.press('escape');
      await app.waitUntil(() => !app.shows('id:header-menu-camera'));
      await app.keyboard.press('f6');
      await app.wait(400);
      await shot('wide');
      expect(app.shows('id:header-more-camera')).toBe(false);
      expect(app.shows('id:camera-device')).toBe(true);
      expect(app.shows('id:timeline-search')).toBe(true);
      await app.keyboard.press('f7');
      await app.wait(300);
      await app.press('id:timeline-search-button');
      await app.waitFor('id:timeline-search');
      await app.type('id:timeline-search', 'intro');
      await app.keyboard.press('escape');
      await app.keyboard.press('f8');
      await app.wait(300);
      await shot('tiny');
      expect(app.shows('id:handle-camera')).toBe(true);
      expect(app.shows('id:header-more-graph')).toBe(false);
      await app.press('id:header-more-camera');
      await app.waitFor('id:handle-chat');
      await app.press('id:camera-zoom-in');
      await app.keyboard.press('escape');
      await app.keyboard.press('f6');
      await app.wait(300);
      expect(app.shows('id:camera-device')).toBe(true);
      expect(app.value('id:timeline-search')).toBe('intro');
      expect(app.shows('text:1.5×')).toBe(true);
    },
    90000,
  );
}
