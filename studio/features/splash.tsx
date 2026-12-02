// The launch: the MOGA mark on its tile plays the M3E loading indicator, the wordmark rises beside it, while the
// project loads behind. Once it has loaded, the mark settles on the soft-burst and the window zooms into it: the
// soft-burst is a hole that grows until the app behind it fills the window. Asked for less motion, there is none.
import { Canvas, cleanup, computed, createMotion, effect, reduceMotion, signal, Text, token, View } from 'nsh';
import { LogoMark } from '../ui/logo';
import { SPRING } from '../ui/motion';
import shapes from '../art/m3e-shapes.json';

const BURST = (shapes as Record<string, number[]>)['soft-burst']!;
/** The tile and the mark on it, as the app icon has them (logo/README.md): the mark is 63.9 % of the tile. */
const TILE = 112;
const MARK = 0.639;
/** At least this long on screen, so the indicator plays once through a shape or two; then the zoom. */
const MIN = 1300;
const ZOOM = 750;

const loaded = signal(false);
/** The project (or its absence) has loaded: the launch can end. */
export const splashReady = () => loaded.set(true);
/** True once the launch has zoomed into the app (or there was none): what opens over the app waits for it. */
export const splashDone = signal(false);

type Phase = 'loading' | 'settling' | 'zoom' | 'done';

export function Splash() {
  const phase = signal<Phase>(reduceMotion() ? 'done' : 'loading');
  effect(() => {
    if (phase() === 'done') splashDone.set(true);
  });
  // only the step into the zoom swaps what is drawn: the tile and its mark are kept through loading and settling, so
  // the mark morphs back from wherever it is instead of starting over
  const zooming = computed(() => phase() === 'zoom');
  const showing = computed(() => phase() !== 'done');
  const z = signal(0);
  /** How far through the zoom, in time: the mark fades into the hole over its first part. */
  const zt = signal(0);
  const shown = signal(false);
  const word = createMotion({ initial: { opacity: 0, translateY: 10 } });
  void word.play({ keyframes: { opacity: [0, 1], translateY: [10, 0] }, spring: SPRING.spatial, delay: 250 });
  const timers: ReturnType<typeof setTimeout>[] = [];
  cleanup(() => timers.forEach(clearTimeout));
  timers.push(setTimeout(() => shown.set(true), MIN));
  effect(() => {
    if (phase() !== 'loading' || !loaded() || !shown()) return;
    // the indicator morphs back to the soft-burst, then the zoom
    phase.set('settling');
    // the wordmark goes while the mark settles, so the zoom starts from the tile alone
    void word.play({ keyframes: { opacity: [1, 0] }, duration: 300, easing: 'easeOut' });
    timers.push(setTimeout(() => phase.set('zoom'), 500));
  });
  effect(() => {
    if (phase() !== 'zoom') return;
    let start = -1;
    const step = (now: number) => {
      if (start < 0) start = now;
      const t = Math.min(1, (now - start) / ZOOM);
      // accelerating in, as a camera pushing through
      zt.set(t);
      z.set(t * t * t);
      if (t < 1) requestAnimationFrame(step);
      else phase.set('done');
    };
    requestAnimationFrame(step);
  });

  return (
    <If when={showing()}>
      <View class="absolute inset-0" style={{ pointerEvents: 'none' }} testID="splash">
        {/* the tile and its mark stay mounted from loading to the zoom: the mark morphs back from wherever it is */}
        <View class="flex-1 bg-background" style={{ opacity: zooming() ? 0 : 1 }}>
          {/* the tile in the very middle, where the zoom starts from; the wordmark under it */}
          <View class="absolute inset-0 items-center justify-center">
            <View
              class="items-center justify-center bg-primary-container"
              style={{ width: TILE, height: TILE, borderRadius: TILE * 0.25 }}
              testID="splash-logo"
            >
              <LogoMark size={TILE * MARK} playing={() => phase() === 'loading'} clock />
            </View>
          </View>
          <View class="absolute inset-x-0 items-center" style={{ top: '50%', marginTop: TILE / 2 + 24, ...word.style }}>
            <Text class="text-foreground" style={{ fontSize: 40, lineHeight: 48, fontWeight: '800', letterSpacing: 0 }} testID="splash-word">
              MOGA
            </Text>
          </View>
        </View>
        {/* the zoom is drawn over it, from the same tile in the same place */}
        <If when={zooming()}>
          <Canvas
            class="absolute inset-0"
            draw={(cx, size) => {
              const { width: w, height: h } = size;
              // the tile grows from its place in the middle until the soft-burst on it is wider than the window
              const cover = Math.hypot(w, h) / (0.42 * MARK * TILE);
              const s = 1 + (cover - 1) * z();
              const tile = TILE * s;
              const x = (w - tile) / 2;
              const y = (h - tile) / 2;
              cx.clearRect(0, 0, w, h);
              // the window's ground, round the tile
              cx.beginPath();
              cx.rect(0, 0, w, h);
              cx.roundRect(x, y, tile, tile, tile * 0.25);
              cx.fillStyle = token('background') as string;
              cx.fill('evenodd');
              // the tile, round the soft-burst: through the burst the app shows
              const m = tile * MARK;
              const mx = (w - m) / 2;
              const my = (h - m) / 2;
              cx.beginPath();
              cx.roundRect(x, y, tile, tile, tile * 0.25);
              cx.moveTo(mx + BURST[0]! * m, my + BURST[1]! * m);
              for (let k = 2; k < BURST.length; k += 2) cx.lineTo(mx + BURST[k]! * m, my + BURST[k + 1]! * m);
              cx.closePath();
              cx.fillStyle = token('primary-container') as string;
              cx.fill('evenodd');
              // the mark the loading showed melts into the hole, instead of the hole cutting in at once
              const fade = 1 - Math.min(1, zt() / 0.35);
              if (fade > 0) {
                cx.beginPath();
                cx.moveTo(mx + BURST[0]! * m, my + BURST[1]! * m);
                for (let k = 2; k < BURST.length; k += 2) cx.lineTo(mx + BURST[k]! * m, my + BURST[k + 1]! * m);
                cx.closePath();
                cx.globalAlpha = fade;
                cx.fillStyle = token('primary') as string;
                cx.fill();
                cx.globalAlpha = 1;
              }
            }}
          />
        </If>
      </View>
    </If>
  );
}
