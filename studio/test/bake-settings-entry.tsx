import { keymap, mount, signal, Text, View } from 'nsh';
import { composition, lang, timeline } from '../store';
import { bakeAsShown } from '../features/bake-preview';
import { previewResolution, setPreviewResolution } from '../features/preview-quality';
import { projectId } from '../api';
import { bakeProgress, bakeView, heardBake } from '../features/bake-status';

projectId.set('test-bake');
composition.set('film');
lang.set('en');
timeline.set({ composition: 'film', asset: null, duration: 2, fps: 30, width: 320, height: 180, tracks: [], scenes: [], examples: [], notes: [] });
setPreviewResolution('half');

// Hold the disk reads so a switch can overtake them, even when the old request ignores cancellation.
const pending: (() => void)[] = [];
const calls = signal<string[]>([]);
let lookups = 0;
let finish: (() => void) | undefined;
const reply = (result: unknown) => ({ json: async () => ({ ok: true, result }) }) as Response;
globalThis.fetch = async (url, init) => {
  const look = JSON.parse(String(init?.body));
  if (String(url).endsWith('/bake_status')) {
    if (!lookups++) return reply({ seconds: 2, baked: [0, 1] });
    return new Promise((resolve) => pending.push(() => resolve(reply({ seconds: 2, baked: look.previewScale === 0.5 ? [0] : [1] }))));
  }
  if (String(url).endsWith('/bake')) {
    calls.update((current) => [...current, [look.scale, look.previewScale, look.lang, look.seconds].join('/')]);
    return new Promise((resolve) => (finish = () => resolve(reply({ skipped: 0 }))));
  }
  return reply({});
};

function progress(current: boolean) {
  const v = bakeView();
  heardBake({ composition: 'film', second: v.baking!, request: current ? v.request! : 'another-client', share: 0.5 });
}
keymap.bind(
  {
    f4: bakeAsShown,
    f5: () => setPreviewResolution('half'),
    f6: () => setPreviewResolution('quarter'),
    f7: () => pending.shift()?.(),
    f8: () => progress(false),
    f9: () => progress(true),
    f10: () => finish?.(),
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{`${previewResolution()} ${bakeView().checking ? 'checking' : 'ready'} [${[...bakeView().baked].join(',')}]`}</Text>
    <Text>{`bakes [${calls().join(',')}]`}</Text>
    <Text>{`progress ${bakeProgress()?.share ?? 0}`}</Text>
  </View>
));
