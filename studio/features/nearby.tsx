import { previewFormat } from './preview-format';
// What is picked and what sits next to it, at the note's own time (its start, or its start to its end; never the
// playhead, which may play on while the note stays where it was made): a row of cards in the selection toolbar that scrolls
// sideways (more rows when the toolbar is made taller by a corner, toolbar-size.tsx) (docs/decisions/studio.md#selection-model). First every picked element the row did not offer, then the
// elements drawn nearest the pick (the stage ranks them by the gap between boxes, core/near.ts). Each card shows its
// element as drawn at the note's start (cut from one still of that frame, fitted into the card's height, so the card is as wide
// as the element's shape), its name and what it holds: a text's words, a clip's length, a picture's size, a
// component's tag. A picked card is told apart by its background alone. Pressed, a card's element joins the pick or
// leaves it and the card stays where it is (the last one picked stays: taking it out would close the toolbar and its
// words); what is near the grown pick comes after the rest, so the row only grows while a person picks from it. A pick
// made anywhere else (the frame, the element list) or its start or end dragged to another frame asks for the row again;
// the playhead moving alone does not. With an end, what is near the start or the end is offered (its smallest gap of the two). Hovered, or held by a
// finger, a card outlines its element on the preview (peek.ts). With the toolbar's stretch this is how several elements
// and a time range are picked without a timeline.
import { cleanup, computed, effect, Image, Scroll, signal, Text, untracked, View } from 'nsh';
import { Button } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { asset, lang, mode, playing, selection, stamp, timeline, shownComposition } from '../store';
import { Icon } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { POINTER } from '../ui/cursors';
import { LABEL, PASS } from '../ui/floating';
import { pressing, working } from '../background';
import { here } from '../scope';
import { elementsOf, span, toggleLayer } from './feedback';
import { drawn, drawnRevision, near, type Near } from './preview-stage';
import { clearHover } from './element-hover';
import { peek } from './peek';
import { elementIcon, elementLabel } from './labels';
import { base, outUrl, rpc, viewable, type Region } from '../api';

/** The element's name as the Studio shows it: its own name when it has one, else its id. */
const nameOf = (layer: string) => {
  for (const t of timeline()?.tracks ?? []) for (const p of t.parts) if (p.layer === layer) return p.name ?? layer;
  return layer;
};

/** Adds a nearby element to what is picked, or takes it out (toggleLayer: a circled region becomes the elements it
 * held, and a stretch the person set is kept). */
export function toggleNearby(n: { scene: string; element: string; box?: Region }) {
  toggleLayer(n.scene, n.element, n.box);
}

/** A card's picture is this tall; its width follows the element's shape, between these. */
const TALL = 56;
const NARROW = 64;
const WIDE = 168;
/** A small element is drawn at most this much larger than on the frame, so it stays sharp. */
const GROW = 3;
/** The widest a card's picture is cut, in pixels: the row is small, and the picture only tells which element a card is
 * (the preview shows the frame itself). */
const CUT_W = 128;

/** What a card says of its element besides its name: a text's words, a clip's length, a picture's size, a component's
 * tag (and the words it draws), else its size on the frame. */
export function aboutOf(layer: string, n: { box?: Region; text?: string; size?: [number, number] } | undefined): string {
  const track = timeline()?.tracks.find((t) => t.parts.some((p) => p.layer === layer));
  const part = track?.parts.find((p) => p.layer === layer);
  const type = track?.type;
  if (type === 'video' && part) return stamp(part.end - part.start);
  if (type === 'image' && n?.size) return `${n.size[0]}×${n.size[1]}`;
  if (type === 'component' && track?.component) return n?.text ? `${track.component} · ${n.text}` : track.component;
  if (n?.text) return n.text;
  return n?.box ? `${Math.round(n.box.w)}×${Math.round(n.box.h)}` : '';
}

/** How a card draws its element: the picture's width, and where the frame's still sits in it so the element's box is
 * fitted and centred (its surroundings showing around it). The card shows only its own cut of the still (cutFor), never
 * the whole still scaled: grown 3 times, that was a picture three times the frame's size per card (5760 × 3240 for
 * 1080p, 75 MB once drawn), and a row of them, drawn again for each new still as the start was dragged, ran an iPad's
 * tab out of memory. */
export function cutOf(box: Region, frame: { w: number; h: number }) {
  const w = Math.round(Math.min(WIDE, Math.max(NARROW, (box.w / Math.max(1, box.h)) * TALL)));
  const k = Math.min(TALL / Math.max(1, box.h), w / Math.max(1, box.w), GROW);
  return {
    w,
    image: {
      position: 'absolute' as const,
      width: frame.w * k,
      height: frame.h * k,
      left: (w - box.w * k) / 2 - box.x * k,
      top: (TALL - box.h * k) / 2 - box.y * k,
    },
  };
}

/** The part of the frame a card shows (frame pixels) and the picture cut from it for the card (cut_still). */
export function cutFor(box: Region, frame: { w: number; h: number }) {
  const c = cutOf(box, frame);
  const k = c.image.width / frame.w;
  return {
    x: +(-c.image.left / k).toFixed(2),
    y: +(-c.image.top / k).toFixed(2),
    w: +(c.w / k).toFixed(2),
    h: +(TALL / k).toFixed(2),
    width: Math.min(CUT_W, c.w),
    height: Math.round((TALL * Math.min(CUT_W, c.w)) / c.w),
  };
}

/** A card's width, as PickCard draws it. */
const cardW = (n: Card) => {
  const f = { w: previewFormat()?.width ?? 1920, h: previewFormat()?.height ?? 1080 };
  return cutOf(n.box ?? { x: 0, y: 0, w: f.w, h: f.h }, f).w + 8;
};

/** `t`: the frame its box is from, when that is not the note's start (an element drawn only later in its stretch). */
type Card = { scene: string; element: string; box?: Region; text?: string; size?: [number, number]; t?: number };

/** The cards in one order: what was offered stays where it was, picked or not, and what is new comes after it. */
export function merged(was: Near[], now: Near[]): Near[] {
  const have = new Set(was.map((n) => n.element));
  return [...was, ...now.filter((n) => !have.has(n.element))];
}

/** The stills and cards' pictures already made, kept as the toolbar closes and opens again, while the film is as it was
 * (the same timeline: an edit or a switch reads a new one, and they are made again). A still is a whole frame drawn, which
 * on an iPad holds the UI's thread about 1.5 s: each frame and element is drawn and cut once, not at each opening. */
const made = { tl: null as unknown, stills: new Map<string, string>(), cuts: new Map<string, string>() };
const madeNow = () => {
  const tl = untracked(timeline);
  if (made.tl !== tl) Object.assign(made, { tl, stills: new Map(), cuts: new Map() });
  return made;
};

/** A frame of what is shown, as a still (its file, '' until it is in): the cards' pictures are cut from it. Asked again
 * when the pick or the theme changes (PickRows). */
function frameStill(onIn: () => void) {
  /** The still's file under out/ ('' until it is in), and a count that changes with each one. */
  const url = signal('');
  const w = here();
  let key = '';
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  const ask = (t: number, version: number) => {
    const target = untracked(shownComposition) ? { composition: untracked(shownComposition) } : untracked(asset) ? { asset: untracked(asset) } : null;
    const theme = untracked(mode);
    const language = untracked(lang);
    const k = target ? JSON.stringify([base(), target, t, theme, language, version]) : '';
    if (k === key) return;
    key = k;
    const n = ++asked;
    clearTimeout(wait);
    url.set('');
    if (!target) return;
    const cache = madeNow().stills;
    const had = cache.get(k);
    if (had) return void (url.set(had), onIn());
    // drawing a still is a whole frame drawn by a stage, which in WebKit shares the UI's thread (about 1.5 s for a heavy
    // frame on an iPad): not while the UI is worked (the stretch's start or end dragged, the playhead scrubbed or stepped
    // frame by frame with the arrow keys), only once it rests
    const fire = () => {
      if (n !== asked) return;
      if (working()) return void (wait = setTimeout(fire, 200));
      // perf: at rest (not while working(); kept per frame in madeNow)
      void rpc('still', { ...target, theme, t: [t], cover: true, ...(language ? { lang: language } : {}) }, w)
        .then((r) => w.run(() => n === asked && (r[0]?.file && cache.set(k, r[0].file), url.set(r[0]?.file ?? ''), onIn())))
        .catch(() => w.run(() => n === asked && url.set('')));
    };
    wait = setTimeout(fire, 200);
  };
  const stop = () => {
    asked++;
    clearTimeout(wait);
  };
  return { url, ask, stop };
}

/** The cards dealt into `rows` rows, each to the row that is shortest so far, so the
 * nearest stay at the left in every row and the rows end about together. */
export function dealt<T>(cards: T[], width: (c: T) => number, rows: number): T[][] {
  const out: T[][] = Array.from({ length: Math.max(1, rows) }, () => []);
  const len = out.map(() => 0);
  for (const c of cards) {
    const i = len.indexOf(Math.min(...len));
    out[i].push(c);
    len[i] += width(c) + 8; // the gap between cards (--space-2)
  }
  return out.filter((r, i) => r.length || i === 0);
}

export function PickRows(props: { rows?: number; onRowH?: (h: number) => void } = {}) {
  const found = signal<Near[]>([]);
  // what the stage says of every element drawn (its box, words, picture size): for the picked ones the row did not offer
  const seen = signal<Record<string, Near>>({});
  const still = frameStill(() => recut());
  const picks = computed(() => elementsOf(selection()));
  const layers = computed(() => picks().map((k) => k.layer));
  const picked = computed(() => new Set(layers()));
  const key = computed(() => layers().join('|'));
  const cards = computed<Card[]>(() => {
    const offered = new Set(found().map((n) => n.element));
    const s = selection();
    const own = picks()
      .filter((k) => !offered.has(k.layer))
      .map((k) => ({
        ...seen()[k.layer],
        scene: k.scene,
        element: k.layer,
        box: seen()[k.layer]?.box ?? s?.boxes?.[k.layer] ?? (s?.layer === k.layer ? s.box : undefined),
      }));
    return [...own, ...found()];
  });
  const w = here();
  // each card's picture, cut from the still (cut_still): element → its URL. An element is cut once, from the still taken
  // when the pick changed; a card the row offers later is cut then, from that same still
  const cuts = signal<Record<string, string>>({});
  let cutFile = '';
  let measured = false;
  let cutAsked = 0;
  let cutWait: ReturnType<typeof setTimeout> | undefined;
  const recut = () => {
    const file = untracked(still.url);
    const f = { w: untracked(previewFormat)?.width ?? 1920, h: untracked(previewFormat)?.height ?? 1080 };
    const had = cutFile === file ? untracked(cuts) : {};
    // a card whose box is from a later frame of the stretch than its start is not on the still: its icon stays
    const from = untracked(span).from;
    const on = untracked(cards).filter((c) => c.box && !had[c.element] && (c.t === undefined || Math.abs(c.t - from) < 1e-3));
    const n = ++cutAsked;
    clearTimeout(cutWait);
    if (!file || !measured || !on.length) return;
    // a card cut before (this still, this box) shows its picture at once; only the rest are cut
    const m = madeNow().cuts;
    const server = base();
    const keyOf = (c: Card) => JSON.stringify([server, file, c.element, c.box]);
    const old = Object.fromEntries(on.flatMap((c) => (m.has(keyOf(c)) ? [[c.element, m.get(keyOf(c))!]] : [])));
    if (Object.keys(old).length) {
      cutFile = file;
      cuts.set({ ...had, ...old });
    }
    const want = on.filter((c) => !old[c.element]);
    if (!want.length) return;
    const fire = () => {
      if (n !== cutAsked) return;
      // reading and cutting the still is work the UI's thread may share: not while the UI is worked
      if (working()) return void (cutWait = setTimeout(fire, 200));
      // perf: at rest (not while working())
      void rpc('cut_still', { file, of: f.w, cuts: want.map((c) => cutFor(c.box!, f)) }, w).then(
        (r) =>
          w.run(() => {
            if (n !== cutAsked || base() !== server) return;
            const got = want.flatMap((c, i) => (r[i] ? [[c.element, outUrl(r[i].file)] as const] : []));
            want.forEach((c, i) => r[i] && m.set(keyOf(c), outUrl(r[i].file)));
            cutFile = file;
            cuts.set({ ...had, ...old, ...Object.fromEntries(got) });
          }),
        () => {},
      );
    };
    cutWait = setTimeout(fire, 50);
  };
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  // the pick a card's own press made, at the time the row was asked about: that one grows the row instead of replacing it
  let kept = { key: '', when: '', source: '', version: -1 };
  let carding = false;
  const ask = (ls: string[], grow: boolean, at: { from: number; to: number }) => {
    const n = ++asked;
    clearTimeout(wait);
    // what is near at another time than the frame shown is a frame the stage draws to answer (and a second one with an
    // end): not at each step of a drag of the note's start or end, only once it is let go
    const fire = () => {
      if (n !== asked) return;
      if (pressing()) return void (wait = setTimeout(fire, 200));
      void Promise.all([near(ls, undefined, at), drawn(at)]).then(([r, all]) =>
        w.run(() => {
          if (n !== asked || !r || !all) return;
          found.set(grow ? merged(untracked(found), r) : r);
          seen.set(Object.fromEntries(all.map((d) => [d.element, d])));
          measured = true;
          recut();
        }),
      );
    };
    wait = setTimeout(fire, 120);
  };
  // asked again when the pick changes or the note's start or end moves, never as the playhead moves on its own (nor
  // while the stage plays); the still, of the note's start, only when the pick, the start or the theme changes: the
  // cards' pictures say which element each is, and a whole frame drawn again for every frame stepped held an iPad's UI
  // about 1.5 s each time
  effect(() => {
    const k = key();
    const { from, to } = span();
    const theme = mode();
    if (playing()) return;
    const when = `${from}|${to}`;
    const source = JSON.stringify([base(), shownComposition(), asset(), from, theme, lang()]);
    const version = drawnRevision();
    if (k === kept.key && when === kept.when && source === kept.source && version === kept.version) return;
    // Boxes and a still can arrive in either order. Retire the old crops as soon as their frame changes,
    // and wait for the measurements for this selection before using even a cached still.
    measured = false;
    if (source !== kept.source || version !== kept.version) {
      cutAsked++;
      clearTimeout(cutWait);
      // Keep the picture during a same-frame refresh. A content-addressed still keeps the existing crop
      // if the frame is unchanged and replaces it when the new picture is ready.
      if (source !== kept.source) {
        cutFile = '';
        cuts.set({});
      }
    }
    if (k) still.ask(from, version);
    const ls = untracked(layers);
    const grow = carding && when === kept.when && source === kept.source;
    kept = { key: k, when, source, version };
    if (!ls.length) return void (asked++, found.set([]));
    ask(ls, grow, { from, to });
  });
  const press = (n: Card) => {
    clearHover();
    // taken out of the pick, a card the row did not offer stays where it is: it joins the offered ones, first
    if (untracked(picked).has(n.element) && !untracked(found).some((x) => x.element === n.element))
      found.set([{ ...n, box: n.box ?? { x: 0, y: 0, w: 0, h: 0 }, gap: 0 }, ...untracked(found)]);
    carding = true;
    toggleNearby(n);
    carding = false;
  };
  // a card under the pointer outlines its element: let it go when the row goes (nothing is picked any more)
  cleanup(() => {
    asked++;
    clearTimeout(wait);
    cutAsked++;
    clearTimeout(cutWait);
    still.stop();
    clearHover();
  });
  // the row takes its own touches (no PASS, unlike the toolbar's other views): iPad Safari never scrolls an overflowing
  // view with pointer-events none, even when the finger lands on a card inside it (WebKit bug 183870), and turning it on
  // only once the cards overflow is not enough there either (bug 218533). Its empty end no longer moves the toolbar.
  return (
    <Scroll horizontal contentClass="gap-(--space-2) px-(--space-6)" testID="toolbar-cards">
      <Each of={dealt(cards(), cardW, props.rows ?? 1)} key={(_, i) => i}>
        {(row, i) => (
          <View class="flex-row gap-(--space-2)" style={PASS} onLayout={i() === 0 ? (e) => props.onRowH?.(e.bounds.size.height) : undefined}>
            <Each of={row()} key={(card) => card.element}>
              {(card) => (
                <PickCard
                  card={card}
                  on={picked().has(card().element)}
                  alone={picks().length < 2}
                  picture={cuts()[card().element] ?? ''}
                  onPress={() => press(card())}
                />
              )}
            </Each>
          </View>
        )}
      </Each>
    </Scroll>
  );
}

/** One element as a card: its picture at the note's start (its icon when it is drawn only later in the stretch), its
 * name and what it holds; picked, on the primary colour. */
function PickCard(props: { card: () => Card; on: boolean; alone: boolean; picture: string; onPress: () => void }) {
  const n = props.card;
  const id = n().element;
  const name = () => nameOf(id);
  const p = peek(() => {
    const box = n().box;
    return box ? { layer: id, box } : null;
  });
  const frame = () => ({ w: previewFormat()?.width ?? 1920, h: previewFormat()?.height ?? 1080 });
  const cut = () => cutOf(n().box ?? { x: 0, y: 0, w: frame().w, h: frame().h }, frame());
  const about = () => aboutOf(id, n());
  // the card in its kind's colour, as its box on the preview and its row in the element list; picked, on the primary
  const look = () => LOOK[elementLabel(id)];
  // the last one picked stays: its press would close the toolbar. No tooltip: the card says it all, and one open over
  // the row kept Escape from letting the pick go
  const fixed = () => props.on && props.alone;
  const hint = () => (fixed() ? name() : tr(props.on ? 'toolbar.nearby_remove' : 'toolbar.nearby_add', { name: name() }));
  return (
    <View {...p.hover}>
      <Button
        onPress={fixed() ? undefined : props.onPress}
        {...p.press}
        selected={props.on}
        accessibilityLabel={hint()}
        class={`gap-(--space-2) rounded-(--radius) p-(--space-2) ${props.on ? 'bg-primary' : `${look().fillSoft} hover:${look().fill}`}`}
        style={{ width: cut().w + 8, cursor: fixed() ? undefined : POINTER }}
        testID={`toolbar-${props.on ? 'selected' : 'nearby'}-${id}`}
      >
        <View class="items-center justify-center overflow-hidden rounded-(--radius-sm) bg-surface-container-highest" style={{ height: TALL, ...LABEL }}>
          <If when={!!props.picture && !!n().box} else={<Icon name={elementIcon(id)} size={20} tone={LOOK[elementLabel(id)].ink} />}>
            <Image src={viewable(props.picture)} style={{ width: cut().w, height: TALL }} testID={`toolbar-card-picture-${id}`} />
          </If>
        </View>
        <View class="min-w-0 px-(--space-1)" style={LABEL}>
          {/* its kind's icon by its name, as the element list, the preview's tabs and the path above draw it */}
          <View class="min-w-0 flex-row items-center gap-(--space-1)">
            <Icon name={elementIcon(id)} size={14} tone={props.on ? 'primary-foreground' : look().ink} />
            <Text
              class={`min-w-0 shrink truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${props.on ? 'text-primary-foreground' : look().on}`}
            >
              {name()}
            </Text>
          </View>
          <Text
            class={`truncate text-(length:--type-label-small) leading-(--type-label-small-line) ${props.on ? 'text-primary-foreground opacity-80' : `${look().on} opacity-80`}`}
            testID={`toolbar-card-about-${id}`}
          >
            {about() || ' '}
          </Text>
        </View>
      </Button>
    </View>
  );
}
