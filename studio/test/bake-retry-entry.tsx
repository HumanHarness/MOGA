import { keymap, mount, signal, Text, View } from 'nsh';
import { composition, lang, timeline } from '../store';
import { bakeAsShown } from '../features/bake-preview';
import { bakeView, previewCacheMessage } from '../features/bake-status';

composition.set('film');
lang.set('en');
timeline.set({ composition: 'film', asset: null, duration: 3, fps: 30, width: 320, height: 180, tracks: [], scenes: [], examples: [], notes: [] });

// Second 0 is on disk. Second 1 stops on a full disk the first time; second 2 is skipped (too large to bake).
const files: Record<number, (string | null)[]> = { 0: Array(30).fill('f0'), 1: Array(30).fill(null), 2: Array(30).fill(null) };
const parts = () => [0, 1, 2].map((second) => ({ second, segment: 'segment' + second, width: 320, height: 180, fps: 30, files: [...files[second]!] }));
const bakes = signal<number[]>([]);
const reply = (result: unknown) => ({ json: async () => ({ ok: true, result }) }) as Response;
globalThis.fetch = async (url, init) => {
  const look = JSON.parse(String(init?.body));
  if (String(url).endsWith('/bake_status')) return reply({ seconds: 3, baked: [0], keys: { 0: 'segment0' }, frameParts: parts() });
  if (String(url).endsWith('/bake') && look.seconds) {
    const s = look.seconds[0] as number;
    bakes.update((b) => [...b, s]);
    if (s === 2) return reply({ skipped: 1, keys: {}, frameParts: parts() });
    if (bakes().filter((b) => b === 1).length === 1) return reply({ baked: 0, full: true, keys: {}, frameParts: parts() });
    files[1] = Array(30).fill('f1');
    return reply({ baked: 1, keys: { 1: 'segment1' }, frameParts: parts() });
  }
  return reply({});
};

keymap.bind(
  {
    f4: bakeAsShown,
    // the stage reaching frames with no file: two in second 1, then one in second 0
    f5: () => {
      for (const n of [31, 35]) previewCacheMessage({ type: 'frame-need', n, segment: 'segment1' });
    },
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{`bakes [${bakes().join(',')}] live [${[...bakeView().live].sort().join(',')}] baked [${[...bakeView().baked].sort().join(',')}]`}</Text>
  </View>
));
