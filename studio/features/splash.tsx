// The launch: the MOGA mark on its tile plays the M3E loading indicator, the wordmark rises beside it, while the
// project loads behind. Once it has loaded, the mark settles on the soft-burst and the launch ends one of two ways
// (Settings → 外观 → 启动动画, launchStyle): it glides, the tile moving on a spring to where the start screen shows the
// same tile and landing on it as the screen fades in behind, one object from loading to home; or it zooms, the
// soft-burst a hole that grows until the app behind it fills the window. A launch into a project (no start screen)
// always zooms. Asked for less motion, there is none.
import { Canvas, cleanup, computed, createMotion, effect, reduceMotion, signal, Storage, Text, token, untracked, View, type ViewRef } from 'nsh';
import { launching } from '../store';
import { LogoMark } from '../ui/logo';
import { SPRING } from '../ui/motion';
import shapes from '../art/m3e-shapes.json';

const BURST = (shapes as Record<string, number[]>)['soft-burst']!;
/** The tile and the mark on it, as the app icon has them (logo/README.md): the mark is 63.9 % of the tile. */
const TILE = 112;
const MARK = 0.639;
const ZOOM = 750;
/** How the launch ends: the tile glides onto the start screen's, or the window zooms through it. Kept on this device
 * (Settings → 外观 → 启动动画). */
export type LaunchStyle = 'glide' | 'zoom';
export const launchStyle = signal<LaunchStyle>('glide');
void Storage.getItem('moga.launch')
  .then((v) => (v === 'glide' || v === 'zoom') && launchStyle.set(v))
  .catch(() => {});
export function setLaunchStyle(v: LaunchStyle) {
  launchStyle.set(v);
  void Storage.setItem('moga.launch', v).catch(() => {});
}
/** The start screen's tile, where a glide lands: the same tile at this size. */
export const HOME_TILE = 80;
export const TILE_RADIUS = 0.25;
export const MARK_SHARE = MARK;
/** The start screen's tile, once it is laid out (launcher.tsx). */
export const homeLogo = signal<ViewRef | null>(null);
/** How far the start screen is scrolled (launcher.tsx): a glide follows its tile when the page moves under it. */
export const homeScroll = signal(0);
/** Close enough to the start screen's tile to hand over to it: px off, and px moved in the last frame. */
const LANDED = 0.5;

const loaded = signal(false);
/** The project (or its absence) has loaded: the launch can end. */
export const splashReady = () => loaded.set(true);
/** True once the launch has zoomed into the app (or there was none): what opens over the app waits for it. */
export const splashDone = signal(false);

type Phase = 'loading' | 'settling' | 'glide' | 'zoom' | 'done';

export function Splash() {
  if (untracked(splashDone)) return null;
  const now = signal<Phase>(reduceMotion() ? 'done' : 'loading');
  const phase = Object.assign(() => now(), {
    // the launch is over once it is done: what opens over the app waits for that
    set: (p: Phase) => {
      now.set(p);
      if (p === 'done') splashDone.set(true);
    },
  });
  if (now() === 'done') splashDone.set(true);
  // only the step into the zoom swaps what is drawn: the tile and its mark are kept through loading and settling, so
  // the mark morphs back from wherever it is instead of starting over
  const zooming = computed(() => phase() === 'zoom');
  const showing = computed(() => phase() !== 'done');
  const z = signal(0);
  /** How far through the zoom, in time: the mark fades into the hole over its first part. */
  const zt = signal(0);
  const word = createMotion({ initial: { opacity: 0, translateY: 10 } });
  /** The tile on its way to the start screen's, and the ground fading off the start screen. */
  const tile = createMotion();
  const ground = createMotion();
  let tileRef: ViewRef | null = null;
  /** Where the start screen was scrolled when the glide measured its tile: the tile in flight moves with the page. */
  let scrolledFrom = 0;
  const following = computed(() => (phase() === 'glide' ? scrolledFrom - homeScroll() : 0));
  void word.play({ keyframes: { opacity: [0, 1], translateY: [10, 0] }, spring: SPRING.spatial, delay: 250 });
  const timers: ReturnType<typeof setTimeout>[] = [];
  cleanup(() => {
    timers.forEach(clearTimeout);
    phase.set('done');
  });
  effect(() => {
    if (phase() !== 'loading' || !loaded()) return;
    // at once, however short the launch was: nobody waits for it to have been seen. The indicator morphs back to the
    // soft-burst, then the zoom
    phase.set('settling');
    // the wordmark goes while the mark settles, from however far it had come in, so the zoom starts from the tile alone
    void word.play({ keyframes: { opacity: [{ offset: 1, value: 0 }] }, duration: 300, easing: 'easeOut' });
    timers.push(
      setTimeout(() => {
        // looked for only now: the project can be there before the start screen is laid out
        const target = untracked(() => (launchStyle() === 'glide' && launching() ? homeLogo() : null));
        void (target && tileRef ? glide(tileRef, target) : phase.set('zoom'));
      }, 500),
    );
  });
  /** From the middle of the window onto the start screen's tile: moved and scaled on the expressive slow spatial spring,
   * the ground fading as it goes so the start screen is there when it lands. Whatever cannot be measured zooms. */
  async function glide(from: ViewRef, to: ViewRef) {
    const [a, b] = await Promise.all([from.measure().catch(() => null), to.measure().catch(() => null)]);
    if (phase() !== 'settling') return;
    if (!a || !b || !b.bounds.size.width) return phase.set('zoom');
    const center = (m: NonNullable<typeof a>) => ({ x: m.pagePosition.x + m.bounds.size.width / 2, y: m.pagePosition.y + m.bounds.size.height / 2 });
    const [p, q] = [center(a), center(b)];
    const [dx, dy, ds] = [q.x - p.x, q.y - p.y, b.bounds.size.width / a.bounds.size.width];
    scrolledFrom = untracked(homeScroll);
    phase.set('glide');
    void ground.play({ keyframes: { opacity: [1, 0] }, duration: 420, easing: 'easeOut', delay: 80 });
    const flight = tile.play({ keyframes: { translateX: [0, dx], translateY: [0, dy], scale: [1, ds] }, spring: SPRING.spatialSlow });
    // the spring takes about another second to come to rest after the tile is on its place, to well under a pixel; the
    // start screen's tile takes over the moment the one in flight lands, so a page scrolled at once takes it along
    await Promise.race([flight, landed(dx, dy, ds).catch(() => flight)]);
    phase.set('done');
  }
  /** Resolves on the first frame the tile is on its target and no longer moving: within LANDED of it, and moved less
   * than that since the frame before (a spring that overshoots passes through its target fast on the way). */
  async function landed(dx: number, dy: number, ds: number) {
    let last: number[] | null = null;
    for (;;) {
      await new Promise(requestAnimationFrame);
      if (phase() !== 'glide') return;
      const [x, y, s] = await Promise.all([tile.translateX.getValue(), tile.translateY.getValue(), tile.scale.getValue()]);
      const near = Math.abs(x - dx) < LANDED && Math.abs(y - dy) < LANDED && Math.abs(s - ds) * TILE < LANDED;
      const still = last && Math.abs(x - last[0]!) < LANDED && Math.abs(y - last[1]!) < LANDED;
      if (near && still) return;
      last = [x, y];
    }
  }
  effect(() => {
    if (phase() !== 'zoom') return;
    let start = -1;
    const step = (now: number) => {
      if (phase() !== 'zoom') return;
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
        <View class="flex-1" style={{ opacity: zooming() ? 0 : 1 }}>
          <View class="absolute inset-0 bg-background" style={ground.style} />
          {/* the tile in the very middle, where the zoom starts from; the wordmark under it. Gliding, it moves with the
              start screen when that is scrolled under it, so it lands where the tile it lands on is now */}
          <View class="absolute inset-0 items-center justify-center" style={{ transform: [{ translateY: following() }] }}>
            <View
              ref={(r: ViewRef) => (tileRef = r)}
              class="items-center justify-center bg-primary-container"
              style={{ width: TILE, height: TILE, borderRadius: TILE * TILE_RADIUS, ...tile.style }}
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
            testID="splash-zoom"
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
