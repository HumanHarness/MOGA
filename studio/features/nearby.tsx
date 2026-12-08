// What is picked and what sits next to it, at the note's own time (its start, or its start to its end; never the
// playhead, which may play on while the note stays where it was made): a row of cards in the selection toolbar that scrolls
// sideways (more rows when the toolbar is made taller by a corner, toolbar-size.tsx) (docs/decisions/studio.md#selection-model). First every picked element the row did not offer, then the
// elements drawn nearest the pick (the stage ranks them by the gap between boxes, core/near.ts). Each card shows its
// element as drawn on this frame (cut from one still of the frame, fitted into the card's height, so the card is as wide
// as the element's shape), its name and what it holds: a text's words, a clip's length, a picture's size, a
// component's tag. A picked card is told apart by its background alone. Pressed, a card's element joins the pick or
// leaves it and the card stays where it is (the last one picked stays: taking it out would close the toolbar and its
// words); what is near the grown pick comes after the rest, so the row only grows while a person picks from it. A pick
// made anywhere else (the frame, the element list) or its start or end dragged to another frame asks for the row again;
// the playhead moving alone does not. With an end, an element counts by its smallest gap on any frame of the stretch. Hovered, or held by a
// finger, a card outlines its element on the preview (peek.ts). With the toolbar's stretch this is how several elements
// and a time range are picked without a timeline.
import { cleanup, computed, effect, Image, Scroll, signal, Text, untracked, View } from 'nsh';
import { Button } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { asset, composition, mode, playing, selection, stamp, timeline } from '../store';
import { Icon } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { POINTER } from '../ui/cursors';
import { LABEL, PASS } from '../ui/floating';
import { here } from '../scope';
import { elementsOf, span, toggleLayer } from './feedback';
import { drawn, hovered, near, type Near } from './preview-stage';
import { peek } from './peek';
import { elementIcon, elementLabel } from './labels';
import { op, outUrl, viewable, type Region } from '../api';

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
 * fitted and centred (its surroundings showing around it). */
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

/** A card's width, as PickCard draws it. */
const cardW = (n: Card) => {
  const f = { w: timeline()?.width ?? 1920, h: timeline()?.height ?? 1080 };
  return cutOf(n.box ?? { x: 0, y: 0, w: f.w, h: f.h }, f).w + 8;
};

/** `t`: the frame its box is from, when that is not the note's start (an element drawn only later in its stretch). */
type Card = { scene: string; element: string; box?: Region; text?: string; size?: [number, number]; t?: number };

/** The cards in one order: what was offered stays where it was, picked or not, and what is new comes after it. */
export function merged(was: Near[], now: Near[]): Near[] {
  const have = new Set(was.map((n) => n.element));
  return [...was, ...now.filter((n) => !have.has(n.element))];
}

/** A frame of what is shown, as a still (its URL, '' until it is in): the cards' pictures are cut from it. Asked again
 * for another frame or theme; each answer gets its own URL, so a frame drawn again after an edit is not the old one. */
function frameStill() {
  const url = signal('');
  const w = here();
  let key = '';
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  const ask = (t: number) => {
    const target = untracked(composition) ? { composition: untracked(composition) } : untracked(asset) ? { asset: untracked(asset) } : null;
    const theme = untracked(mode);
    const k = target ? `${JSON.stringify(target)}@${t}:${theme}` : '';
    if (k === key) return;
    key = k;
    const n = ++asked;
    clearTimeout(wait);
    if (!target) return url.set('');
    wait = setTimeout(
      () =>
        void op<{ file: string }[]>('still', { ...target, theme, t: [t] }, w)
          .then((r) => w.run(() => n === asked && url.set(r[0] ? `${outUrl(r[0].file)}?v=${n}` : '')))
          .catch(() => w.run(() => n === asked && url.set(''))),
      200,
    );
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
  const still = frameStill();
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
        box: s?.boxes?.[k.layer] ?? (s?.layer === k.layer ? s.box : undefined) ?? seen()[k.layer]?.box,
      }));
    return [...own, ...found()];
  });
  const w = here();
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  // the pick a card's own press made, at the time the row was asked about: that one grows the row instead of replacing it
  let kept = { key: '', when: '', from: -1, theme: '' };
  let carding = false;
  const ask = (ls: string[], grow: boolean, at: { from: number; to: number }) => {
    const n = ++asked;
    clearTimeout(wait);
    wait = setTimeout(
      () =>
        void Promise.all([near(ls, undefined, at), drawn(at)]).then(([r, all]) =>
          w.run(() => {
            if (n !== asked) return;
            found.set(grow ? merged(untracked(found), r) : r);
            seen.set(Object.fromEntries(all.map((d) => [d.element, d])));
          }),
        ),
      120,
    );
  };
  // asked again when the pick changes or the note's start or end moves, never as the playhead moves on its own (nor
  // while the stage plays); the still, of the note's start, again on another start or theme
  effect(() => {
    const k = key();
    const { from, to } = span();
    const theme = mode();
    if (playing()) return;
    const when = `${from}|${to}`;
    if (k && (from !== kept.from || theme !== kept.theme)) still.ask(from);
    if (k === kept.key && when === kept.when) return void (kept.theme = theme);
    const ls = untracked(layers);
    const grow = carding && when === kept.when;
    kept = { key: k, when, from, theme };
    if (!ls.length) return void (asked++, found.set([]));
    ask(ls, grow, { from, to });
  });
  const press = (n: Card) => {
    hovered.set(null);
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
    still.stop();
    hovered.set(null);
  });
  // the row takes its own touches (no PASS, unlike the toolbar's other views): iPad Safari never scrolls an overflowing
  // view with pointer-events none, even when the finger lands on a card inside it (WebKit bug 183870), and turning it on
  // only once the cards overflow is not enough there either (bug 218533). Its empty end no longer moves the toolbar.
  return (
    <Scroll horizontal contentClass="gap-(--space-2) px-(--space-6)" testID="toolbar-cards">
      {dealt(cards(), cardW, props.rows ?? 1).map((row, i) => (
        <View class="flex-row gap-(--space-2)" style={PASS} onLayout={i === 0 ? (e) => props.onRowH?.(e.bounds.size.height) : undefined}>
          {row.map((n) => (
            <PickCard
              card={n}
              on={picked().has(n.element)}
              alone={picks().length < 2}
              still={n.t === undefined || Math.abs(n.t - span().from) < 1e-3 ? still.url() : ''}
              onPress={() => press(n)}
            />
          ))}
        </View>
      ))}
    </Scroll>
  );
}

/** One element as a card: its picture at the note's start (its icon when it is drawn only later in the stretch), its
 * name and what it holds; picked, on the primary colour. */
function PickCard(props: { card: Card; on: boolean; alone: boolean; still: string; onPress: () => void }) {
  const n = props.card;
  const name = nameOf(n.element);
  const p = peek(() => (n.box ? { layer: n.element, box: n.box } : null));
  const frame = () => ({ w: timeline()?.width ?? 1920, h: timeline()?.height ?? 1080 });
  const cut = () => cutOf(n.box ?? { x: 0, y: 0, w: frame().w, h: frame().h }, frame());
  const about = () => aboutOf(n.element, n);
  // the card in its kind's colour, as its box on the preview and its row in the element list; picked, on the primary
  const look = () => LOOK[elementLabel(n.element)];
  // the last one picked stays: its press would close the toolbar. No tooltip: the card says it all, and one open over
  // the row kept Escape from letting the pick go
  const fixed = () => props.on && props.alone;
  const hint = () => (fixed() ? name : tr(props.on ? 'toolbar.nearby_remove' : 'toolbar.nearby_add', { name }));
  return (
    <View {...p.hover}>
      <Button
        onPress={fixed() ? undefined : props.onPress}
        {...p.press}
        selected={props.on}
        accessibilityLabel={hint()}
        class={`gap-(--space-2) rounded-(--radius) p-(--space-2) ${props.on ? 'bg-primary' : `${look().fillSoft} hover:${look().fill}`}`}
        style={{ width: cut().w + 8, cursor: fixed() ? undefined : POINTER }}
        testID={`toolbar-${props.on ? 'selected' : 'nearby'}-${n.element}`}
      >
        <View class="items-center justify-center overflow-hidden rounded-(--radius-sm) bg-surface-container-highest" style={{ height: TALL, ...LABEL }}>
          <If when={props.still && n.box} else={<Icon name={elementIcon(n.element)} size={20} tone={LOOK[elementLabel(n.element)].ink} />}>
            <Image src={viewable(props.still)} style={cut().image} testID={`toolbar-card-picture-${n.element}`} />
          </If>
        </View>
        <View class="min-w-0 px-(--space-1)" style={LABEL}>
          {/* its kind's icon by its name, as the element list, the preview's tabs and the path above draw it */}
          <View class="min-w-0 flex-row items-center gap-(--space-1)">
            <Icon name={elementIcon(n.element)} size={14} tone={props.on ? 'primary-foreground' : look().ink} />
            <Text
              class={`min-w-0 shrink truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${props.on ? 'text-primary-foreground' : look().on}`}
            >
              {name}
            </Text>
          </View>
          <Text
            class={`truncate text-(length:--type-label-small) leading-(--type-label-small-line) ${props.on ? 'text-primary-foreground opacity-80' : `${look().on} opacity-80`}`}
            testID={`toolbar-card-about-${n.element}`}
          >
            {about() || ' '}
          </Text>
        </View>
      </Button>
    </View>
  );
}
