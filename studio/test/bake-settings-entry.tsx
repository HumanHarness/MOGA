import { keymap, mount, signal, Text, View } from 'nsh';
import { composition, lang, timeline } from '../store';
import { bakeAsShown } from '../features/bake-preview';
import { framePreview, setFramePreview, previewResolution } from '../features/preview-quality';
import { bakeProgress, bakeView, heardBake, bakedRanges, previewCacheMessage } from '../features/bake-status';

composition.set('film');
lang.set('en');
timeline.set({ composition: 'film', asset: null, duration: 2, fps: 30, width: 320, height: 180, tracks: [], scenes: [], examples: [], notes: [] });
previewResolution.set('half');

// Hold the disk reads so a switch can overtake them, even when the old request ignores cancellation.
const pending: (() => void)[] = [];
const calls = signal<string[]>([]);
let lookups = 0;
let frames = false;
let changeMode = false;
const modes = signal<string[]>([]);
let files: (string | null)[] = Array(30).fill(null);
const parts = () => [{ second: 0, segment: 'segment', width: 960, height: 540, fps: 30, files: [...files] }];
const requests = signal<number[]>([]);
const progress = signal<string[]>([]);
const reply = (result: unknown) => ({ json: async () => ({ ok: true, result }) }) as Response;
globalThis.fetch = async (url, init) => {
  const look = JSON.parse(String(init?.body));
  if (String(url).endsWith('/bake_status')) {
    if (changeMode) {
      modes.update((m) => [...m, look.framePreview ? 'frames' : 'segments']);
      return reply({ seconds: 1, baked: [0], ...(look.framePreview ? { frameParts: parts() } : {}) });
    }
    if (frames) return reply({ seconds: 1, baked: [], frameParts: parts() });
    if (!lookups++) return reply({ seconds: 2, baked: [0, 1] });
    return new Promise((resolve) => pending.push(() => resolve(reply({ seconds: 2, baked: look.previewScale === 0.5 ? [0] : [1] }))));
  }
  if (String(url).endsWith('/bake')) {
    if (frames) {
      if (look.frame === undefined) return new Promise((resolve) => init?.signal?.addEventListener('abort', () => resolve(reply({}))));
      requests.update((ns) => [...ns, look.frame]);
      return new Promise((resolve) =>
        pending.push(() => {
          files[look.frame] = 'file' + look.frame;
          resolve(reply({ frameParts: parts() }));
        }),
      );
    }
    calls.update((current) => [...current, [look.scale, look.previewScale, look.lang, look.seconds].join('/')]);
    const event = { composition: 'film', second: look.seconds[0], share: 0.5 };
    const report = (request: string) => {
      heardBake({ ...event, request });
      progress.update((v) => [...v, String(bakeProgress()?.share ?? 0)]);
    };
    if (calls().length === 1) {
      // The transport delivers a successful reply even after the interaction cancelled it.
      return new Promise((resolve) =>
        init!.signal!.addEventListener('abort', () => {
          report(look.request);
          resolve(reply({ baked: 1, skipped: 0 }));
        }),
      );
    }
    report('another-client');
    report(look.request);
    return reply({ baked: 1, skipped: 0 });
  }
  return reply({});
};

keymap.bind(
  {
    f4: bakeAsShown,
    f5: () => previewResolution.set('half'),
    f6: () => previewResolution.set('quarter'),
    f7: () => pending.shift()?.(),
    f9: () => {
      frames = true;
      files[0] = 'start';
      bakeAsShown();
    },
    f11: () => {
      changeMode = true;
      bakeAsShown();
    },
    f12: () => setFramePreview(!framePreview()),
    f10: () => {
      for (const n of [5, 8, 12]) previewCacheMessage({ type: 'frame-need', n, segment: 'segment' });
    },
    f8: () => {}, // interrupt the first bake
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{`${previewResolution()} ${bakeView().checking ? 'checking' : 'ready'} [${[...bakeView().baked].join(',')}]`}</Text>
    <Text>{`modes [${modes().join(',')}] showing ${bakeView().frameParts ? 'frames' : 'segments'}`}</Text>
    <Text>{`bakes [${calls().join(',')}]`}</Text>
    <Text class="tabular-nums">{`needs [${requests().join(',')}] ranges [${bakedRanges(bakeView(), 'film')
      .map((r) => [r.from, r.to].map((t) => Math.round(t * 30)).join('-'))
      .join(',')}]`}</Text>
    <Text>{`progress [${progress().join(',')}]`}</Text>
  </View>
));
