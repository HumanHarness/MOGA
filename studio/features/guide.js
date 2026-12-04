// The onboarding: seven tasks, each shown by a pointer on the real Studio and then done by the person. A stepper across
// the top says where they are; a caption chip says what the pointer is doing; a tooltip beside the pointer names the
// action (点击, 输入, 拖动, 选「…」, 松开). The pointer works the controls through their own handlers (ui/spot.ts): its
// press is the button's press, its typing goes through the field's onChange a character at a time, its drag runs the
// lane's or the stage's responder, its drop brings a file in as a dropped one is. So everything that changes on screen
// is the real thing. Then it is the person's turn: the guide lights the place and waits until the same kind of change
// happens again. Plays ONBOARDING (guides.ts), on first launch, from Settings, or when an agent asks (show_in_studio);
// a panel's own guide (panel-guides.ts) plays the same way from its tab's right-click menu, with no card before it.
//
// How the pointer moves (the feel of Screen Studio's smoothed cursor): a hand does not go in a straight line at a
// constant speed. It follows a slight arc (a quadratic curve bowed by an eighth of the distance), on a minimum-jerk
// profile (10t³ − 15t⁴ + 6t⁵: it eases out, cruises and eases in with no jolt at either end), and takes longer for a
// longer way, as Fitts's law says (≈ 300 ms + 110 ms per doubling of distance, at most 1.1 s). A drag goes straight and
// a little slower, since the hand is holding something. Positions are set every frame, so a drag hands every point to
// the view's own move handler.
import { Animated, batch, createAnimatedValue, Easing, effect, Image, Overlay, reduceMotion, signal, Storage, Text, token, untracked, View } from 'nsh';
import pointer from '../art/pointer.svg';
import cookie from '../art/cookie-9.svg';
import { open, panelGuide, placeOf } from '../panels';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { Enter } from '../ui/motion';
import { refs, windowSize } from '../ui/panel';
import { spots } from '../ui/spot';
import { op } from '../api';
import { info, switchProject, timeline, uiLocale, tellError } from '../store';
import { here, scoped } from '../scope';
import { guideNamed, hasGuide, remember, showFilm } from './guides';
import { settingsOpen } from './settings-open';
import { t as tr } from 'nsh/i18n';
export const guide = signal(null);
/** What the pointer is doing, said in the caption chip. */
const caption = signal('');
/** The action, in the tooltip beside the pointer. */
const action = signal(null);
/** The place lit up. */
const box = signal(null);
/** A file being carried in from outside the window. */
const carrying = signal(null);
const shown = signal(false);
// the pointer's tip (set every frame), its press, and the ring that spreads where it presses
const tipX = createAnimatedValue(-60);
const tipY = createAnimatedValue(-60);
const tap = createAnimatedValue(1);
const ripple = createAnimatedValue(0);
/** A touchpad gesture: two fingertips instead of the arrow, `spreadX`/`spreadY` from the point they are about. */
const fingers = signal(null);
const spreadX = createAnimatedValue(12);
const spreadY = createAnimatedValue(0);
/** A mouse wheel: the mouse drawn beside the pointer, and how far its wheel has rolled (points, up negative). */
const wheeling = signal(false);
const roll = createAnimatedValue(0);
let cx = -60;
let cy = -60;
/** Bumped to stop whatever is playing (skip, end, replay). */
let token_ = 0;
const DONE_KEY = 'moga.onboarded';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The window the guide plays in: it shows there, and works that window's project whichever window has the focus. */
const playsIn = signal(null);
const G = () => untracked(playsIn) ?? here();
/** Runs what the guide does to the Studio (a press, a check of what changed) in the guide's window. */
const inG = (fn) => G().run(fn);
const task = () => {
    const g = guide();
    return g ? g.tasks[g.i] : undefined;
};
class Stopped extends Error {
}
const check = (t) => {
    if (t !== token_ || !guide())
        throw new Stopped();
};
/** Plays a guide: the onboarding, or a panel's by its id (it opens the panel and starts on its first task, with no card
 * before it); `auto` goes on by itself and skips the person's turns, for a recording. */
export function startGuide(name = 'onboarding', opts = {}) {
    if (guide())
        leaveGuide();
    token_++;
    playsIn.set(here());
    const g = guideNamed(name);
    if (g.panel) {
        open(g.id);
        g.enter?.();
    }
    else
        remember();
    const tasks = g.tasks;
    const i = Math.max(0, tasks.findIndex((t) => t.id === opts.at));
    guide.set({ guide: g, tasks, i, phase: opts.at || g.panel ? 'demo' : 'intro', done: tasks.map(() => false), auto: !!opts.auto });
    caption.set('');
    if (opts.at || opts.auto || g.panel)
        void playTask();
}
// a panel's header offers its guide (ui/panel.tsx)
panelGuide.has = hasGuide;
panelGuide.start = (id) => startGuide(id);
/** Takes away what the guide set up for its demos, in the window it played in. */
function leaveGuide() {
    const g = untracked(guide);
    if (!g)
        return;
    inG(() => {
        g.tasks[g.i]?.reset?.();
        g.guide.leave?.();
    });
}
export function endGuide() {
    const panel = untracked(guide)?.guide.panel;
    leaveGuide();
    token_++;
    batch(() => {
        guide.set(null);
        box.set(null);
        action.set(null);
        carrying.set(null);
        shown.set(false);
        fingers.set(null);
        wheeling.set(false);
    });
    if (!panel)
        void Storage.setItem(DONE_KEY, '1');
    playsIn.set(null);
}
/** The sample project's name, in the language Studio shows; either name is the sample. */
export const sampleName = () => tr('guide.sample_name');
const SAMPLE_NAMES = new Set([
    'MOGA sample project',
    'MOGA 样例工程',
    'MOGA 樣例專案',
    'MOGA サンプルプロジェクト',
    'MOGA 샘플 프로젝트',
    'Proyecto de ejemplo de MOGA',
    'MOGA-Beispielprojekt',
    "Projet d'exemple MOGA",
    'Projeto de exemplo do MOGA',
]);
export const isSample = (name) => !!name && SAMPLE_NAMES.has(name);
const opening = signal(false);
/** Opens (a copy of) the sample project in this window: a film, pictures, footage and music to try things on, and
 * nothing of the person's own is touched. True once it is open and its timeline is in. */
export async function openSample() {
    opening.set(true);
    const w = here();
    try {
        const p = await op('new_project', { name: sampleName(), sample: true, lang: uiLocale() });
        await w.run(() => switchProject(p.id));
        for (let k = 0; k < 100 && !(info.of(w)()?.id === p.id && timeline.of(w)()); k++)
            await wait(100);
        return true;
    }
    catch (e) {
        w.run(() => tellError(tr('guide.sample_failed', { why: e.message }), e));
        return false;
    }
    finally {
        opening.set(false);
    }
}
/** The sample first, then the tasks start there. */
async function withSample() {
    const w = here();
    if (await openSample())
        w.run(remember);
    void playTask();
}
// ---- the pointer
const frame = (f) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 16));
/** Calls `f` with 0…1 on every frame for `ms`. */
function frames(ms, f) {
    return new Promise((done) => {
        const t0 = Date.now();
        const tick = () => {
            const t = ms <= 0 ? 1 : Math.min(1, (Date.now() - t0) / ms);
            f(t);
            if (t >= 1)
                done();
            else
                frame(tick);
        };
        tick();
    });
}
const minJerk = (t) => t * t * t * (10 + t * (-15 + 6 * t));
const put = (x, y) => {
    cx = x;
    cy = y;
    tipX.set(x);
    tipY.set(y);
};
/** Moves the tip to (x, y) as a hand does; with `drag`, straight and a little slower, handing each point on. */
async function glide(x, y, drag) {
    const x0 = cx;
    const y0 = cy;
    const d = Math.hypot(x - x0, y - y0);
    if (d < 1 || reduceMotion()) {
        put(x, y);
        drag?.(x, y);
        return;
    }
    const ms = Math.min(1100, 300 + 110 * Math.log2(1 + d / 16)) * (drag ? 1.5 : 1);
    // the arc bows to the right of the way (clockwise), as a wrist pivots; a drag goes straight
    const bow = drag ? 0 : d / 8;
    const mx = (x0 + x) / 2 + (-(y - y0) / d) * bow;
    const my = (y0 + y) / 2 + ((x - x0) / d) * bow;
    await frames(ms, (t) => {
        const s = minJerk(t);
        const u = 1 - s;
        const px = u * u * x0 + 2 * u * s * mx + s * s * x;
        const py = u * u * y0 + 2 * u * s * my + s * s * y;
        put(px, py);
        drag?.(px, py);
    });
}
/** Presses down (and, unless `hold`, lets go): the arrow dips and a ring spreads from its tip. */
async function pressDown(hold = false) {
    ripple.set(1);
    const ms = reduceMotion() ? 0 : 420;
    void Animated.timing(ripple, { toValue: 0, duration: ms, easing: Easing.out(Easing.ease) }).start();
    await Animated.timing(tap, { toValue: 0.86, duration: reduceMotion() ? 0 : 90 }).start();
    if (!hold)
        await letGo();
}
const letGo = () => Animated.timing(tap, { toValue: 1, duration: reduceMotion() ? 0 : 140 }).start();
// ---- where things are
const resolve = (t) => (typeof t === 'function' ? t() : (t ?? null));
async function measure(id, tries = 40) {
    // the control may take a moment to mount (a panel just opened, a card coming in)
    for (let k = 0; k < tries; k++) {
        const s = spots(G()).get(id);
        const m = s ? await Promise.race([s.ref.measure().catch(() => null), wait(300).then(() => null)]) : null;
        if (m && m.bounds.size.width > 0)
            return { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height };
        await wait(50);
    }
    return null;
}
const same = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
const inside = (r, c) => r.x >= c.x - 0.5 && r.y >= c.y - 0.5 && r.x + r.w <= c.x + c.w + 0.5 && r.y + r.h <= c.y + c.h + 0.5;
const overlap = (r, c) => {
    const x = Math.max(r.x, c.x);
    const y = Math.max(r.y, c.y);
    const w = Math.min(r.x + r.w, c.x + c.w) - x;
    const h = Math.min(r.y + r.h, c.y + c.h) - y;
    return w > 0 && h > 0 ? { x, y, w, h } : null;
};
/** Less than this of a control showing, across or down, is not enough to point at. */
const SLIVER = 8;
/** Where the panel `id` is drawn: its whole place, header and body (a popped-out panel has none here). */
async function placeRect(id) {
    const key = id ? inG(() => placeOf(id))?.tabs[0] : undefined;
    const ref = key ? refs(G()).bodies.get(key) : undefined;
    const m = ref ? await Promise.race([ref.measure().catch(() => null), wait(300).then(() => null)]) : null;
    return m && m.bounds.size.width > 0 ? { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height } : null;
}
/** Measures the control `id` (at `r` a moment ago) again until it stops moving, at least `min` times. */
async function settled(id, r, min = 0) {
    for (let k = 0; k < 20; k++) {
        await wait(reduceMotion() ? 16 : 60);
        const m = await measure(id, 1);
        if (!m)
            return r;
        const still = same(m, r);
        r = m;
        if (still && k >= min)
            return r;
    }
    return r;
}
/** Where a control is (`r`) and the part of it that shows (`seen`). A control scrolled out of its panel, or past the
 * end of a short one, is scrolled into view first (the scroll views around it, innermost first); what still does not
 * fit is cut at its panel's edges, so the lit place and the pointer never land on a panel next to it. `panel`: the
 * panel the control is in, when the guide knows it; a dialog's controls are over the panels and are not cut. */
async function locate(id, panel) {
    let r = await measure(id);
    if (!r)
        return null;
    // what the last beat did may still be moving things (a bar for what is picked coming in above the rows)
    r = await settled(id, r);
    const { width, height } = windowSize.of(G())();
    const dialog = layers.of(G())().length > 1;
    // the panel the control is drawn in, else the one the step names
    const mine = spots(G()).get(id)?.panel;
    const own = dialog ? null : await placeRect(mine ?? panel);
    const whole = { x: 0, y: 0, w: width, h: height };
    if (!inside(r, own ?? whole)) {
        const s = spots(G()).get(id);
        s?.ref.reveal({ vertical: 'nearest', horizontal: 'nearest', animated: !reduceMotion() });
        // the scroll eases there
        r = await settled(id, r, 2);
    }
    // cut at the panel's edges: the one it is drawn in, or the step's if it is in that one at all (a guide's step may
    // point at a control of another panel; revealing that one moves nothing, as it shows already)
    const seen = overlap(r, own && (mine || overlap(r, own)) ? own : whole);
    return seen && seen.w >= Math.min(SLIVER, r.w) && seen.h >= Math.min(SLIVER, r.h) ? { r, seen } : null;
}
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const at = (r, f) => ({ x: r.x + r.w * f[0], y: r.y + r.h * f[1] });
const point = (p, r) => ({
    locationX: p.x - r.x,
    locationY: p.y - r.y,
    pageX: p.x,
    pageY: p.y,
    modifiers: { shift: false, platform: false },
});
/** Time to read a caption. */
const reading = (s) => Math.max(900, (typeof s === 'function' ? s() : s).length * 70);
// ---- playing
/** Puts on screen what a beat or a turn needs (types `Needs`): Settings closed unless it is in Settings, its panel in
 * front, the film in the preview. Done before each one, so it holds however the person came to it (back, skip, the
 * stepper, Settings opened by hand in their turn). */
function prepare(n) {
    inG(() => batch(() => {
        if (settingsOpen() !== !!n.settings)
            settingsOpen.set(!!n.settings);
        if (n.open)
            open(n.open);
        if (n.film)
            showFilm();
    }));
}
/** Plays one beat on the real Studio. A beat whose target never shows is passed over. */
async function beat(b, t) {
    if (inG(() => b.skip?.()))
        return;
    prepare(b);
    caption.set(b.say);
    const target = inG(() => resolve(b.do === 'drag' ? b.on : b.target));
    const g = untracked(guide);
    const found = target ? await locate(target, b.open ?? (g?.guide.panel ? g.guide.id : null)) : null;
    check(t);
    // the part that shows: what is lit, and where the pointer goes
    const r = found?.seen ?? null;
    box.set(r);
    if (target && !r && b.do !== 'wait')
        return;
    shown.set(true);
    switch (b.do) {
        case 'point': {
            action.set(null);
            await glide(centre(r).x, centre(r).y);
            await wait(reading(b.say));
            break;
        }
        case 'press': {
            action.set(b.shift ? tr('guide.act.shift_click') : tr('guide.act.click'));
            await glide(centre(r).x, centre(r).y);
            await wait(160);
            check(t);
            await pressDown();
            inG(() => spots(G()).get(target)?.press?.({ shift: b.shift }));
            await wait(Math.max(500, reading(b.say) / 2));
            break;
        }
        case 'type': {
            action.set(tr('guide.act.click'));
            await glide(centre(r).x, centre(r).y);
            await pressDown();
            action.set(tr('guide.act.type'));
            const s = spots(G()).get(target);
            const text = inG(() => (typeof b.text === 'function' ? b.text() : b.text));
            // about 16 characters a second, unevenly, as a person types (an editor that takes keys gets them one by one)
            for (let k = 1; k <= text.length; k++) {
                check(t);
                inG(() => (s?.key ? s.key(text[k - 1]) : s?.type?.(text.slice(0, k))));
                await wait(reduceMotion() ? 0 : 45 + ((k * 37) % 40));
            }
            await wait(500);
            break;
        }
        case 'choose': {
            const item = inG(() => (typeof b.item === 'function' ? b.item() : b.item));
            action.set(tr('guide.act.click'));
            await glide(centre(r).x, centre(r).y);
            await pressDown();
            action.set(tr('guide.act.choose', { item }));
            await wait(700);
            check(t);
            inG(() => spots(G())
                .get(target)
                ?.choose?.(typeof b.value === 'function' ? b.value() : b.value));
            await wait(600);
            break;
        }
        case 'drag': {
            const via = inG(() => resolve(b.via)) ?? target;
            // the handlers take points in the whole of what they cover, scrolled out of sight or not
            const vr = via === target ? found.r : await measure(via);
            const h = spots(G()).get(via)?.drag;
            if (!vr || !h)
                return;
            // across: fractions of what the handlers cover (a lane's body is the whole film); down: of the place pointed at
            const a = { x: at(vr, b.from).x, y: at(r, b.from).y };
            const onto = b.onto ? inG(() => resolve(b.onto)) : null;
            const or = onto ? await measure(onto) : null;
            if (b.onto && !or)
                return;
            const z = or ? at(or, b.to) : { x: at(vr, b.to).x, y: at(r, b.to).y };
            // the same point twice: a click, through the same handlers
            const tapOnly = b.from[0] === b.to[0] && b.from[1] === b.to[1];
            action.set(tapOnly ? tr('guide.act.click') : tr('guide.act.hold'));
            await glide(a.x, a.y);
            await pressDown(true);
            inG(() => h.grant(point(a, vr)));
            if (!tapOnly)
                action.set(tr('guide.act.drag'));
            await glide(z.x, z.y, (x, y) => inG(() => h.move(point({ x, y }, vr))));
            if (!tapOnly)
                action.set(tr('guide.act.release'));
            await wait(200);
            inG(() => h.release(point(z, vr)));
            await letGo();
            await wait(Math.max(600, reading(b.say) / 2));
            break;
        }
        case 'drop': {
            // the file comes in from beyond the window's right edge, carried by the pointer
            const { width } = windowSize.of(G())();
            const c = centre(r);
            put(width + 40, c.y - 40);
            carrying.set(b.file);
            action.set(tr('guide.act.drag_in'));
            await glide(c.x, c.y);
            action.set(tr('guide.act.release'));
            await wait(250);
            check(t);
            carrying.set(null);
            inG(() => spots(G()).get(target)?.drop?.(b.file, b.bytes()));
            await wait(600);
            break;
        }
        case 'gesture': {
            const a = at(r, b.from);
            const z = at(r, b.to);
            action.set(null);
            await glide(a.x, a.y);
            check(t);
            action.set(inG(b.act));
            const pinch = b.gesture === 'pinch';
            spreadX.set(pinch ? 10 : 12);
            spreadY.set(pinch ? 8 : 0);
            fingers.set(b.gesture === 'wheel' ? null : b.gesture);
            const up = b.gesture === 'wheel' && b.wheel === 'up';
            wheeling.set(b.gesture === 'wheel');
            const run = inG(() => b.make?.() ?? null);
            // slow enough to see the panel answer, as a hand moves when it is showing someone
            await frames(reduceMotion() ? 0 : 1600, (u) => {
                const s = minJerk(u);
                put(a.x + (z.x - a.x) * s, a.y + (z.y - a.y) * s);
                if (pinch) {
                    spreadX.set(10 + 42 * s);
                    spreadY.set(8 + 30 * s);
                }
                // the wheel turns notch by notch: four rolls over the gesture, each from the middle out the way it turns
                if (b.gesture === 'wheel')
                    roll.set(((u * 4) % 1) * WHEEL_TRAVEL * (up ? -1 : 1));
                if (run && t === token_)
                    inG(() => run(s));
            });
            check(t);
            roll.set(0);
            await wait(Math.max(600, reading(b.say) / 2));
            fingers.set(null);
            wheeling.set(false);
            break;
        }
        case 'wait': {
            action.set(null);
            if (r)
                await glide(centre(r).x, centre(r).y);
            const until = Date.now() + (b.timeout ?? 6000);
            while (!inG(b.until) && Date.now() < until) {
                check(t);
                await wait(150);
            }
            await wait(reading(b.say) / 2);
            break;
        }
    }
    action.set(null);
}
/** Plays the current task: its demo, then the person's turn (or, in auto, the next task). */
async function playTask() {
    const t = ++token_;
    const k = task();
    const g = guide();
    if (!k || !g)
        return;
    const why = inG(() => k.blocked?.());
    if (why) {
        guide.set({ ...g, phase: 'blocked' });
        caption.set(why);
        box.set(null);
        shown.set(false);
        if (g.auto)
            setTimeout(() => t === token_ && advance(), reading(why));
        return;
    }
    guide.set({ ...g, phase: 'demo' });
    try {
        for (const b of k.demo)
            await beat(b, t);
        check(t);
    }
    catch (e) {
        if (e instanceof Stopped)
            return;
        throw e;
    }
    if (k.yours && !guide().auto)
        return yours(t);
    finish(t);
}
/** The person's turn: the place is lit, the pointer steps aside, and the guide watches for the change. A turn whose
 * place cannot be shown is passed over (the task stays not done) rather than lighting nothing. */
async function yours(t) {
    const k = task();
    const y = k.yours;
    prepare(y);
    // the place is measured first, so the stepper and the caption come up where they stay (they ride high while it is
    // low) and their buttons do not jump away from a press
    const id = inG(() => resolve(y.target));
    const g = untracked(guide);
    const r = id ? ((await locate(id, y.open ?? (g?.guide.panel ? g.guide.id : null)))?.seen ?? null) : null;
    if (t !== token_ || !guide())
        return;
    if (id && !r)
        return skip();
    batch(() => {
        box.set(r);
        guide.set({ ...guide(), phase: 'yours' });
        caption.set(y.say);
        action.set(null);
        shown.set(false);
    });
    const before = inG(y.done);
    while (t === token_ && guide()) {
        const now = inG(y.done);
        if (now && now !== before)
            return finish(t);
        await wait(250);
    }
}
function finish(t) {
    if (t !== token_ || !guide())
        return;
    const g = guide();
    inG(() => g.tasks[g.i]?.reset?.());
    guide.set({ ...g, phase: 'done', done: g.done.map((d, i) => d || i === g.i) });
    caption.set(() => tr('guide.did_it'));
    box.set(null);
    action.set(null);
    setTimeout(() => t === token_ && advance(), g.auto ? 900 : 1400);
}
function advance() {
    const g = guide();
    if (!g)
        return;
    if (g.i + 1 >= g.tasks.length) {
        token_++;
        shown.set(false);
        box.set(null);
        guide.set({ ...g, phase: 'finished' });
        if (g.auto)
            setTimeout(endGuide, 2000);
        return;
    }
    guide.set({ ...g, i: g.i + 1 });
    void playTask();
}
/** Jumps to a task (the stepper), or plays the current one again. */
function goTo(i) {
    const g = guide();
    if (!g)
        return;
    inG(() => g.tasks[g.i]?.reset?.());
    fingers.set(null);
    wheeling.set(false);
    guide.set({ ...g, i });
    void playTask();
}
const skip = () => {
    token_++;
    const g = guide();
    if (g)
        inG(() => g.tasks[g.i]?.reset?.());
    fingers.set(null);
    wheeling.set(false);
    advance();
};
// ---- what is drawn
const PAD = 6;
const CAPTION_W = 680;
const CARD_W = 440;
/** The most of a narrow window the card takes across (a dialog's share, ui/dialog.ts). */
const CARD_SHARE = 0.92;
/** Room for the tooltip beside the pointer (it hugs its words inside). */
const TIP_W = 240;
/** A fingertip on the touchpad: a soft tertiary disc, as a touch shows in a screen recording. */
const FINGER = 'absolute h-7 w-7 rounded-(--radius-full) bg-tertiary/45';
const FINGER_R = 14;
/** The mouse drawn left of the pointer while its wheel turns, and how far the wheel's mark rolls each notch. */
const MOUSE_W = 26;
const MOUSE_H = 38;
const WHEEL_TRAVEL = 6;
const label = 'text-(length:--type-label-large) leading-(--type-label-large-line) font-medium';
const body = 'text-(length:--type-body-medium) leading-(--type-body-medium-line)';
/** In a demo, the window dimmed all round the place (four panes, so it stays lit); in the person's turn only a ring,
 * so everything stays theirs to use. Drawn again whenever the place moves. */
function Spot() {
    return () => {
        const { width, height } = windowSize();
        const r = box();
        if (!r)
            return null;
        const x0 = Math.max(r.x - PAD, 0);
        const y0 = Math.max(r.y - PAD, 0);
        const x1 = Math.min(r.x + r.w + PAD, width);
        const y1 = Math.min(r.y + r.h + PAD, height);
        const dim = guide()?.phase === 'demo';
        return (<>
        <If when={dim}>
          <View class="absolute bg-scrim/30" style={{ left: 0, top: 0, width, height: y0, pointerEvents: 'none' }}/>
          <View class="absolute bg-scrim/30" style={{ left: 0, top: y1, width, height: height - y1, pointerEvents: 'none' }}/>
          <View class="absolute bg-scrim/30" style={{ left: 0, top: y0, width: x0, height: y1 - y0, pointerEvents: 'none' }}/>
          <View class="absolute bg-scrim/30" style={{ left: x1, top: y0, width: width - x1, height: y1 - y0, pointerEvents: 'none' }}/>
        </If>
        <View class="absolute rounded-(--radius) bg-tertiary/10" style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0, pointerEvents: 'none' }} testID="guide-spot">
          <View class="absolute inset-x-0 top-0 h-0.5 bg-tertiary"/>
          <View class="absolute inset-x-0 bottom-0 h-0.5 bg-tertiary"/>
          <View class="absolute inset-y-0 left-0 w-0.5 bg-tertiary"/>
          <View class="absolute inset-y-0 right-0 w-0.5 bg-tertiary"/>
        </View>
      </>);
    };
}
/** The seven tasks across the top: done ones checked, the current one open with its title, the rest numbered. */
function Stepper() {
    const g = () => guide();
    return (<View class="flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-surface-container-highest py-(--space-2) pl-(--space-3) pr-(--space-2) shadow-lg" testID="guide-stepper">
      {g().tasks.map((k, i) => (<Step k={k} i={i}/>))}
      <View class="w-(--space-2)"/>
      <Button label={tr('guide.skip_all')} variant="text" size="sm" onPress={endGuide} testID="guide-skip"/>
    </View>);
}
function Step(props) {
    const g = () => guide();
    const now = () => g().i === props.i && g().phase !== 'intro' && g().phase !== 'finished';
    const done = () => g().done[props.i];
    return (<View onPress={() => goTo(props.i)} role="button" accessibilityLabel={tr('guide.step', { n: props.i + 1, title: props.k.title })} class={`h-8 flex-row items-center gap-(--space-3) rounded-(--radius-full) ${now() ? 'bg-tertiary-container pl-(--space-1) pr-(--space-4)' : 'px-(--space-1)'}`} testID={`guide-step-${props.k.id}`}>
      <View class={`h-6 w-6 items-center justify-center rounded-(--radius-full) ${done() ? 'bg-tertiary' : now() ? 'bg-tertiary' : 'bg-surface-container'}`}>
        {done() ? (<Icon name="check" size={16} tone="on-tertiary"/>) : (<Text class={`tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${now() ? 'text-on-tertiary' : 'text-muted-foreground'}`}>
            {String(props.i + 1)}
          </Text>)}
      </View>
      <If when={now()}>
        <Text class={`${label} text-on-tertiary-container`}>{props.k.title}</Text>
      </If>
    </View>);
}
/** The caption: a tertiary pill, the task's number on a nine-sided cookie, what is happening, and the buttons of the
 * moment. It sits at the bottom centre, out of the way of what the pointer does. */
function Caption() {
    const g = () => guide();
    const k = () => task();
    const said = () => {
        const c = caption();
        return typeof c === 'function' ? c() : c;
    };
    return (<>
      <View style={{ maxWidth: CAPTION_W }} class="flex-row items-center gap-(--space-4) rounded-(--radius-full) bg-tertiary-container py-(--space-3) pl-(--space-3) pr-(--space-5) shadow-lg" testID="guide-card">
        <View class="h-10 w-10 items-center justify-center">
          <Image src={cookie} style={{ position: 'absolute', width: 40, height: 40, tintColor: token('tertiary') }}/>
          {g().done[g().i] ? (<Icon name="check" size={18} tone="on-tertiary"/>) : (<Text class="tabular-nums text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-on-tertiary" testID="guide-count">
              {String(g().i + 1)}
            </Text>)}
        </View>
        <View class="shrink gap-(--space-1)">
          <Text class={`${label} text-on-tertiary-container/80`} testID="guide-title">
            {k().title}
          </Text>
          <Text class={`${body} text-on-tertiary-container`} testID="guide-say">
            {said()}
          </Text>
        </View>
        <If when={g().phase === 'yours'}>
          <View class="flex-row items-center gap-(--space-1)">
            <Button label={tr('guide.replay')} variant="text" size="sm" onPress={() => goTo(g().i)} testID="guide-replay"/>
            <Button label={tr('guide.skip_step')} variant="tonal" size="sm" onPress={skip} testID="guide-next"/>
          </View>
        </If>
        <If when={g().phase === 'demo'}>
          <Button label={tr('guide.skip_step')} variant="text" size="sm" onPress={skip} testID="guide-skip-step"/>
        </If>
        <If when={g().phase === 'blocked'}>
          <Button label={tr('guide.next')} size="sm" onPress={skip} testID="guide-next"/>
        </If>
      </View>
    </>);
}
/** Before the first task and after the last: what this is, and how it ends. */
function Card(props) {
    const g = () => guide();
    return (<View class="absolute inset-0 items-center justify-center bg-scrim/30">
      <Enter from="grow">
        <View style={{ width: Math.min(CARD_W, windowSize().width * CARD_SHARE) }} class="gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-7) shadow-lg" testID="guide-intro">
          <View class="h-14 w-14 items-center justify-center">
            <Image src={cookie} style={{ position: 'absolute', width: 56, height: 56, tintColor: token('tertiary') }}/>
            <Icon name={props.last ? 'check-check' : 'mouse-pointer-click'} size={24} tone="on-tertiary"/>
          </View>
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
            {props.last ? (g().guide.panel ? tr('guide.panel.done_title', { name: g().guide.title }) : tr('guide.all_done')) : g().guide.title}
          </Text>
          <Text class={`${body} tabular-nums text-muted-foreground`}>
            {props.last
            ? g().guide.panel
                ? tr('guide.panel.done_body')
                : tr('guide.finished', { n: g().done.filter(Boolean).length })
            : tr('guide.intro', { n: g().tasks.length })}
          </Text>
          <View class="flex-row flex-wrap justify-end gap-(--space-2) pt-(--space-2)">
            {props.last ? (<>
                <If when={g().guide.panel}>
                  <Button label={tr('guide.panel.again')} variant="text" onPress={() => goTo(0)} testID="guide-again"/>
                </If>
                <Button label={tr('guide.finish')} onPress={endGuide} testID="guide-finish"/>
              </>) : (<>
                <Button label={tr('guide.later')} variant="text" onPress={endGuide} testID="guide-later"/>
                <If when={!isSample(info()?.name)}>
                  <Button label={tr('guide.here')} variant="tonal" disabled={opening()} onPress={() => void playTask()} testID="guide-start-here"/>
                </If>
                <Button label={isSample(info()?.name) ? tr('settings.start') : tr('guide.open_sample')} disabled={opening()} onPress={() => void (isSample(info()?.name) ? playTask() : withSample())} testID="guide-start"/>
              </>)}
          </View>
        </View>
      </Enter>
    </View>);
}
/** The pointer: its tip is the point it is at; a ring spreads from the tip when it presses; the action rides beside it. */
function Pointer() {
    return (<View class="absolute left-0 top-0" style={{ pointerEvents: 'none', transform: [{ translateX: tipX }, { translateY: tipY }] }} testID="guide-pointer">
      <View class="absolute h-10 w-10 rounded-(--radius-full) bg-tertiary/40" style={{ left: -20, top: -20, opacity: ripple, transform: [{ scale: ripple.mul(-1).add(2) }] }}/>
      <If when={carrying()}>
        <View class="absolute items-start" style={{ left: 14, top: 10, width: TIP_W }}>
          <View class="flex-row items-center gap-(--space-2) rounded-(--radius) bg-surface-container-highest px-(--space-3) py-(--space-2) shadow-lg" testID="guide-file">
            <Icon name="image" size={16} tone="primary"/>
            <Text class={`${body} truncate text-foreground`}>{carrying()}</Text>
          </View>
        </View>
      </If>
      {/* a mouse wheel: a mouse beside the arrow, its wheel rolling the way it turns */}
      <If when={wheeling()}>
        <View class="absolute" style={{ left: -MOUSE_W - 14, top: 6 }}>
          <View class="items-center rounded-(--radius-full) bg-inverse-surface pt-(--space-2) shadow-lg" style={{ width: MOUSE_W, height: MOUSE_H }} testID="guide-mouse">
            <View class="h-3.5 w-2 overflow-hidden rounded-(--radius-full) bg-inverse-on-surface/30">
              <View class="h-3.5 w-2 rounded-(--radius-full) bg-tertiary" style={{ transform: [{ translateY: roll }] }}/>
            </View>
          </View>
        </View>
      </If>
      {/* a touchpad gesture: two fingertips about the point; otherwise the arrow, its tip at (5, 3) in its picture */}
      <If when={fingers()} else={<View style={{ position: 'absolute', left: -5, top: -3, transform: [{ scale: tap }] }}>
            <Image src={pointer} style={{ width: 28, height: 28 }}/>
          </View>}>
        <View class="absolute" style={{ left: 0, top: 0 }}>
          <View testID="guide-fingers" class={FINGER} style={{ left: -FINGER_R, top: -FINGER_R, transform: [{ translateX: spreadX.mul(-1) }, { translateY: spreadY.mul(-1) }] }}/>
          <View class={FINGER} style={{ left: -FINGER_R, top: -FINGER_R, transform: [{ translateX: spreadX }, { translateY: spreadY }] }}/>
        </View>
      </If>
      <If when={action() && !carrying()}>
        <View class="absolute items-start" style={{ left: 22, top: 22, width: TIP_W }}>
          <View class="rounded-(--radius-full) bg-inverse-surface px-(--space-4) py-(--space-2)" testID="guide-action">
            <Text class={`${label} truncate text-inverse-on-surface`}>{action()}</Text>
          </View>
        </View>
      </If>
    </View>);
}
/** Whether the guide's own controls go to the top: the lit place is in the lower half of the window. */
const high = () => {
    const r = box();
    return !!r && r.y + r.h / 2 > windowSize().height / 2;
};
/** The guide's open layers in this window, newest last: the window's own, then one inside each open dialog. */
const layers = scoped([]);
let layerSeq = 0;
/** The guide (the lit place, the pointer and its tooltip, the stepper and the caption) over the whole window while the
 * onboarding plays; only its own controls take presses, so the Studio under it stays the person's to use in their turn.
 * The window puts one over everything in it. A dialog is a window layer of its own, drawn over that one, so every dialog
 * puts one inside itself too: the newest open layer draws the guide, over the dialog and its scrim (新建合成), and the
 * window's takes it back when the dialog closes. */
export function GuideLayer() {
    const s = here();
    const id = ++layerSeq;
    effect(() => {
        s.run(() => layers.set([...untracked(layers), id]));
        return () => s.run(() => layers.set(untracked(layers).filter((l) => l !== id)));
    });
    // only in the window it plays in
    const g = () => (!playsIn() || playsIn() === s ? guide() : null);
    return (<If when={g() && layers().at(-1) === id}>
      <Overlay class="absolute inset-0" style={{ pointerEvents: 'box-none' }}>
        <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} testID="guide">
          <If when={g().phase === 'intro' || g().phase === 'finished'} else={<Spot />}>
            <Card last={g().phase === 'finished'}/>
          </If>
          <If when={g().phase !== 'intro' && g().phase !== 'finished'}>
            {/* the stepper and the caption ride together, at the bottom, or at the top while the lit place is low */}
            <View class={`absolute inset-x-0 items-center gap-(--space-3) ${high() ? 'top-(--space-5)' : 'bottom-(--space-7)'}`} style={{ pointerEvents: 'box-none' }} testID="guide-dock">
              <Stepper />
              <Caption />
            </View>
          </If>
          <If when={shown()}>
            <Pointer />
          </If>
        </View>
      </Overlay>
    </If>);
}
