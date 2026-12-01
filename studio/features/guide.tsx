// The guide: a pointer that walks through the Studio. It glides to a control, the rest of the window dims, a card says
// what the control is for, and on 点一下看看 the pointer clicks it: the control's own press, so what follows on screen is
// what a person's click does. Plays the steps in guides.ts, from Settings or when an agent asks (show_in_studio).
import { Animated, createAnimatedValue, type CompositeAnimation, Easing, Image, reduceMotion, signal, Text, View } from 'nsh';
import pointer from '../art/pointer.svg';
import { open } from '../panels';
import { Button } from '../ui/button';
import { windowSize } from '../ui/panel';
import { spots } from '../ui/spot';
import { GUIDES, type GuideStep } from './guides';

type Run = { name: string; steps: GuideStep[]; i: number; pressed: boolean; auto: boolean };
type Rect = { x: number; y: number; w: number; h: number };

export const guide = signal<Run | null>(null);
/** The control the guide is on, where it is drawn (null while it looks for it). */
const box = signal<Rect | null>(null);
const busy = signal(false);
// the pointer's tip, and its press
const tipX = createAnimatedValue(-40);
const tipY = createAnimatedValue(-40);
const tap = createAnimatedValue(1);
const ripple = createAnimatedValue(0);
let timer: ReturnType<typeof setTimeout> | undefined;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** An animation, given at most its length (and a little) to finish: the guide goes on even where it never reports back. */
const play = (a: CompositeAnimation, ms: number) => Promise.race([a.start(), wait(ms + 150)]);
const step = () => {
  const g = guide();
  return g ? g.steps[g.i] : undefined;
};

/** Plays a guide by name; `auto` goes on by itself (for a recording). Unknown names do nothing. */
export function startGuide(name: string, opts: { auto?: boolean } = {}) {
  const g = GUIDES[name];
  if (!g) return;
  guide.set({ name, steps: g.steps, i: 0, pressed: false, auto: !!opts.auto });
  void arrive();
}

export function endGuide() {
  clearTimeout(timer);
  guide.set(null);
  box.set(null);
}

async function measure(id: string): Promise<Rect | null> {
  // the control may take a moment to mount (a panel just opened)
  for (let k = 0; k < 40; k++) {
    const s = spots.get(id);
    const m = s ? await Promise.race([s.ref.measure().catch(() => null), wait(300).then(() => null)]) : null;
    if (m && m.bounds.size.width > 0) return { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height };
    await wait(50);
  }
  return null;
}

/** Goes to the current step's control: shows its panel, finds it, glides there. A control that never shows is skipped. */
async function arrive() {
  const s = step();
  if (!s) return endGuide();
  busy.set(true);
  box.set(null);
  if (s.open) open(s.open);
  const r = await measure(s.target);
  if (!guide()) return;
  if (!r) {
    busy.set(false);
    return advance();
  }
  box.set(r);
  const to = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  const ms = reduceMotion() ? 0 : 650;
  await play(
    Animated.parallel([
      Animated.timing(tipX, { toValue: to.x, duration: ms, easing: Easing.inOut(Easing.ease) }),
      Animated.timing(tipY, { toValue: to.y, duration: ms, easing: Easing.inOut(Easing.ease) }),
    ]),
    ms,
  );
  busy.set(false);
  hold();
}

/** In auto mode, goes on once there has been time to read the card. */
function hold() {
  clearTimeout(timer);
  const g = guide();
  const s = step();
  if (!g?.auto || !s) return;
  const text = g.pressed && s.after ? s.after : s.say;
  timer = setTimeout(() => void next(), Math.max(2400, text.length * 140));
}

/** The pointer presses down and lets go, and the control does what it does. */
async function click(s: GuideStep) {
  busy.set(true);
  ripple.set(1);
  await play(
    Animated.parallel([
      Animated.sequence([Animated.timing(tap, { toValue: 0.82, duration: 90 }), Animated.timing(tap, { toValue: 1, duration: 140 })]),
      Animated.timing(ripple, { toValue: 0, duration: 420 }),
    ]),
    420,
  );
  spots.get(s.target)?.press?.();
  // what the press changed settles, then the card says what happened, over where the control is now
  await wait(350);
  const r = await measure(s.target);
  if (r) box.set(r);
  busy.set(false);
}

function advance() {
  const g = guide();
  if (!g) return;
  if (g.i + 1 >= g.steps.length) return endGuide();
  guide.set({ ...g, i: g.i + 1, pressed: false });
  void arrive();
}

/** The card's button: click the control (if this step does), say what changed, then the next step. */
export async function next() {
  clearTimeout(timer);
  const g = guide();
  const s = step();
  if (!g || !s || busy()) return;
  if (s.press && !g.pressed) {
    await click(s);
    if (!guide()) return;
    guide.set({ ...guide()!, pressed: true });
    if (s.after) return hold();
  }
  advance();
}

const PAD = 6;
const CARD_W = 320;
const CARD_H = 184;
const GAP = 16;
/** Beside the control: right of it, else left, else under, else over; always inside the window. */
function cardAt(r: Rect | null) {
  const { width, height } = windowSize();
  if (!r) return { left: (width - CARD_W) / 2, top: (height - CARD_H) / 2 };
  const clampY = (y: number) => Math.min(Math.max(y, GAP), height - CARD_H - GAP);
  const clampX = (x: number) => Math.min(Math.max(x, GAP), width - CARD_W - GAP);
  if (r.x + r.w + PAD + GAP + CARD_W < width) return { left: r.x + r.w + PAD + GAP, top: clampY(r.y) };
  if (r.x - PAD - GAP - CARD_W > 0) return { left: r.x - PAD - GAP - CARD_W, top: clampY(r.y) };
  if (r.y + r.h + PAD + GAP + CARD_H < height) return { left: clampX(r.x), top: r.y + r.h + PAD + GAP };
  return { left: clampX(r.x), top: clampY(r.y - PAD - GAP - CARD_H) };
}

/** The window dimmed all round the control: four panes, so the control itself stays lit and pressable. */
function Dim() {
  const { width, height } = windowSize();
  const r = box();
  if (!r) return <View class="absolute inset-0 bg-scrim/40" />;
  const x0 = Math.max(r.x - PAD, 0);
  const y0 = Math.max(r.y - PAD, 0);
  const x1 = Math.min(r.x + r.w + PAD, width);
  const y1 = Math.min(r.y + r.h + PAD, height);
  return (
    <>
      <View class="absolute bg-scrim/40" style={{ left: 0, top: 0, width, height: y0 }} />
      <View class="absolute bg-scrim/40" style={{ left: 0, top: y1, width, height: height - y1 }} />
      <View class="absolute bg-scrim/40" style={{ left: 0, top: y0, width: x0, height: y1 - y0 }} />
      <View class="absolute bg-scrim/40" style={{ left: x1, top: y0, width: width - x1, height: y1 - y0 }} />
      {/* a ring round the control */}
      <View
        class="absolute rounded-(--radius-sm) bg-primary/10"
        style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0, pointerEvents: 'none' }}
        testID="guide-spot"
      >
        <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
        <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
        <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
        <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
      </View>
    </>
  );
}

function Card() {
  const g = () => guide()!;
  const s = () => step()!;
  const said = () => (g().pressed && s().after ? s().after! : s().say);
  const last = () => g().i + 1 >= g().steps.length && (!s().press || g().pressed);
  const label = () => (s().press && !g().pressed ? '点一下看看' : last() ? '完成' : '下一步');
  return (
    <View
      class="absolute gap-(--space-3) rounded-(--radius-lg) bg-surface-container-highest p-(--space-5) shadow-lg"
      style={{ width: CARD_W, ...cardAt(box()) }}
      testID="guide-card"
    >
      <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-primary" testID="guide-count">
        {`${g().i + 1} / ${g().steps.length}`}
      </Text>
      <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground" testID="guide-title">
        {s().title}
      </Text>
      <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground" testID="guide-say">
        {said()}
      </Text>
      <View class="flex-row items-center pt-(--space-1)">
        <Button label="跳过导览" variant="text" size="sm" onPress={endGuide} testID="guide-skip" />
        <View class="flex-1" />
        <Button label={label()} size="sm" disabled={busy()} onPress={() => void next()} testID="guide-next" />
      </View>
    </View>
  );
}

/** The pointer: its tip is the point it is at; a ring spreads from the tip when it clicks. */
function Pointer() {
  return (
    <View class="absolute left-0 top-0" style={{ pointerEvents: 'none', transform: [{ translateX: tipX }, { translateY: tipY }] }} testID="guide-pointer">
      <View
        class="absolute h-10 w-10 rounded-(--radius-full) bg-primary/40"
        style={{ left: -20, top: -20, opacity: ripple, transform: [{ scale: ripple.mul(-1).add(2) }] }}
      />
      {/* the arrow's tip sits at (5, 3) in its picture */}
      <View style={{ position: 'absolute', left: -5, top: -3, transform: [{ scale: tap }] }}>
        <Image src={pointer} style={{ width: 28, height: 28 }} />
      </View>
    </View>
  );
}

/** Over the whole window while a guide plays. */
export function Guide() {
  return (
    <If when={guide()}>
      <View class="absolute inset-0" testID="guide">
        <Dim />
        <If when={step()}>
          <Card />
        </If>
        <Pointer />
      </View>
    </If>
  );
}
