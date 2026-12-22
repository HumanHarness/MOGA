// A Camera's focus target in the native Studio (issue 2001), on a disposable copy of the Kiko depth composition with
// two cameras whose apertures are not zero: pick the detail camera, follow Kiko from its lens group, show the target,
// change it, see the notes while the other camera films and at aperture 0, undo and redo; the reopened run clears the target and
// gets the parked distance back. Only navigation and seeking use test shortcuts (kiko-entry.tsx).
import { open, test, expect } from 'nsh/test';

const stack = (id: string) => ({ t: 'stack', id, tabs: [id] });
export function checkFocus(server: string, colorScheme: 'dark' | 'light', reopen: boolean) {
  test(
    'Kiko focus target ' + (reopen ? 'reopen' : 'edit'),
    async () => {
      const app = await open('./kiko-entry.tsx', {
        platform: 'macos',
        locale: 'zh-CN',
        colorScheme,
        network: 'live',
        width: 1500,
        height: 1100,
        storage: {
          'moga.tabs': JSON.stringify({ width: 330 }),
          'moga.server': server,
          'moga.launcher': 'off',
          'moga.ask-analytics': 'off',
          'moga.timeline.columns': JSON.stringify({ off: true, solo: true, locked: true, muted: true, sync: true, depth: true, blur: true, parent: true }),
          'moga.settings': JSON.stringify({ ui: 'zh-CN' }),
          'moga.layout.v2': JSON.stringify({
            layout: { t: 'split', id: 'root', axis: 'col', kids: [stack('preview'), stack('timeline')] },
            fronts: {},
            sizes: { root: [700, 374] },
            homes: {},
            floating: [],
          }),
        },
      });
      const press = async (id: string) => {
        await app.waitFor('id:' + id, { timeout: 10000 });
        await app.press('id:' + id);
        await app.wait(450);
      };
      const shot = async (s: string) => {
        await app.wait(900);
        await app.screenshot('../out/2001/focus-' + colorScheme + '-' + s + '.png');
      };
      const reads = (text: string) => app.texts().some((t) => t.startsWith(text));
      const until = (text: string) => app.waitUntil(() => reads(text), { timeout: 10000 });
      // the detail camera's properties: its lens group with 对焦目标 is open by default
      const camera = async () => {
        if (!app.shows('id:camera-focus-detail')) await press('tsx-layer-detail-properties');
        await app.waitFor('id:camera-focus-detail', { timeout: 10000 });
        // the lens group is under the transform group: bring its header up under the tab's head for the captures
        const lens = app.layout('id:camera-lens-detail')!,
          head = app.layout('text:图层 8')!;
        if (Math.abs(lens.y - head.y - 40) > 20) await app.scroll('id:camera-focus-detail', lens.y - head.y - 40);
        await app.wait(700);
      };
      // the open list's option, not the layer's rows in the tab and the timeline
      const follow = async (name: string) => {
        await press('camera-focus-pick-detail');
        await app.waitFor('role:listbox');
        await app.press('role:option[' + name + ']');
        await until('跟随 ' + name);
      };
      // a drag on the timeline's ruler from its middle (2 s of the 4 s composition), as a person scrubs to a time
      const seek = async (t: number) => {
        const ruler = app.layout('id:timeline-ruler')!;
        await app.drag('id:timeline-ruler', { x: (ruler.width * (t - 2)) / 4 });
        await app.wait(1500);
      };
      await app.waitFor('id:rail-preview', { timeout: 50000 });
      await app.keyboard.press('f6');
      await app.waitFor('id:tsx-layer-kiko', { timeout: 30000 });
      await app.wait(1300);
      if (app.shows('id:error-notice-close')) await press('error-notice-close');
      // detail films from 2 s
      await app.keyboard.press('f10');
      await camera();
      if (reopen) {
        // what was saved: Kiko followed, the keyed distance parked; clearing brings the keys back
        await until('跟随 kiko');
        expect(app.shows('id:camera-focus-parked-detail')).toBe(true);
        await shot('reopened');
        await press('camera-focus-clear-detail');
        await until('手动距离');
        expect(app.shows('id:camera-focus-parked-detail')).toBe(false);
        await shot('cleared');
        await follow('kiko');
        await shot('saved');
        expect(app.shows('id:tsx-refused')).toBe(false);
        return;
      }
      expect(reads('手动距离')).toBe(true);
      await shot('manual');
      // the other order in dark: the card first
      if (colorScheme === 'dark') await follow('card');
      await follow('kiko');
      expect(app.shows('id:camera-focus-parked-detail')).toBe(true);
      await shot('follow');
      await press('camera-focus-reveal-detail');
      await app.waitFor('id:picked-box-kiko', { timeout: 10000 });
      await shot('reveal');
      // let the pick go, so its toolbar does not cover the notes in the next captures
      await press('pick-close');
      await camera();
      await follow('card');
      await shot('change');
      await press('playbar-undo');
      await until('跟随 kiko');
      await press('playbar-redo');
      await until('跟随 card');
      await press('playbar-undo');
      await until('跟随 kiko');
      // at 0.5 s orbit films: the note says this camera's focus shows only where it films
      await seek(0.5);
      await shot('idle');
      await app.waitFor('id:camera-focus-idle-detail', { timeout: 10000 });
      await seek(2);
      // aperture 0: every depth sharp, said under the target; then put the aperture back
      const field = 'tsx-value-detail-aperture-field';
      await press(field);
      await app.waitFor('id:' + field + '-input');
      for (let i = 0; i < 6; i++) await app.keyboard.press('backspace');
      await app.type('id:' + field + '-input', '0');
      await app.submit('id:' + field + '-input');
      await app.waitFor('id:camera-focus-sharp-detail', { timeout: 10000 });
      await shot('aperture-zero');
      await press('playbar-undo');
      await app.wait(800);
      expect(app.shows('id:camera-focus-sharp-detail')).toBe(false);
      expect(reads('跟随 kiko')).toBe(true);
      await shot('final');
      expect(app.shows('id:tsx-refused')).toBe(false);
    },
    150000,
  );
}
