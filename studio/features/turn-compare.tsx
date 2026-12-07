// A reply's change before and after, in the chat itself: with no preview on screen (the compact layout), the reply that
// changed the film carries its own frames, so the chat is the one panel needed to see what an agent did. One pair of
// frames for the whole turn however many elements it touched (an orchestrator's run of forty changes reads the same as
// one change): playing, they go through only the stretches the turn changed, one after another (turn-stretches.ts), and
// the parts of the film it changed are chips that jump there. The look is picked under the frames: the side before
// alone, a wipe, the old one over the new, side by side, or the side after alone; 全片 plays the whole film from the
// start, so the preview is not needed to watch it either. The wheel over the frames scrubs as it does on the preview.
// One reply's frames at a time: they are the tab in front's compare mode, opened from the reply (its 对比, or by themselves
// when a reply that changed the film has just finished).
import { computed, effect, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { type Message, type Unit } from '../api';
import { chat, chats, duration, playhead, playing, stamp, timeline, versions } from '../store';
import { isOpen, PREVIEW } from '../panels';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { Slider } from '../ui/scrub';
import { Segmented } from '../ui/tabs';
import { bind, perScope, scoped } from '../scope';
import { CompareStage, inChat, look, pickLook, target, type Look } from './compare';
import { changes, keyOf, lastOf, loadChanges, openCompare, unitIcon, unitName } from './review';
import { endDiff } from './history';
import { local, nextInReel, partsOf, reelOf, type Part } from './turn-stretches';

/** Playing the whole film from its start, rather than only what the turn changed. */
const film = scoped(false);
/** Replies seen still running here: when one finishes having changed the film, its frames come up by themselves. */
const ran = perScope(() => new Set<string>());

/** What the person asked for, one request at a time: the replies to a message of theirs (an orchestrator's reports
 * coming in between are part of it), up to their next. */
const said = (x: Message) => x.role === 'user' && !x.from;
/** The change a reply's frames show: from where the person's request started to the last change made for it, by its
 * replies and, in an orchestrator's chat, by its assignments (they change the film, it does not), up to the next
 * request. Shown under the request's last reply; none under the others. */
export function turnOf(m: Message): { from: string; to: string } | null {
  const c = chat();
  const all = c?.messages ?? [];
  const k = all.findIndex((x) => x.id === m.id);
  if (!c || k < 0) return null;
  let a = k,
    b = k;
  while (a > 0 && !said(all[a - 1]!)) a--;
  while (b + 1 < all.length && !said(all[b + 1]!)) b++;
  const replies = all.slice(a, b + 1).filter((x) => x.role === 'agent');
  const from = replies.find((x) => x.checkpoint)?.checkpoint;
  if (!from || replies[replies.length - 1]!.id !== m.id) return null;
  const ours = new Set(replies.map((x) => x.id));
  const helpers = new Set(chats().flatMap((x) => (x.parent === c.id ? [x.id] : [])));
  // the history newest first: the commits after the request started, and before the next one's replies started
  const vs = versions();
  const next = all.slice(b + 1).find((x) => x.role === 'agent' && x.checkpoint)?.checkpoint;
  const start = next
    ? Math.max(
        0,
        vs.findIndex((v) => v.id === next),
      )
    : 0;
  const stop = vs.findIndex((v) => v.id === from);
  const to = vs.slice(start, stop < 0 ? vs.length : stop).find((v) => {
    const by = v.author.by;
    return !!by && ((by.chat === c.id && ours.has(by.message)) || helpers.has(by.chat));
  })?.id;
  return to ? { from, to } : null;
}
const unitsOf = (m: Message) => {
  const t = turnOf(m);
  return t ? (changes()[keyOf(t.from, t.to)]?.units ?? []) : [];
};
const reelFor = (m: Message) => reelOf(partsOf(unitsOf(m)), duration());

/** Opens a reply's change in the chat: its frames under it, at the first stretch it changed (playing, when asked). */
export function showTurn(m: Message, play = true) {
  const t = turnOf(m);
  if (!t) return;
  const composition = unitsOf(m).find((u) => u.composition)?.composition;
  film.set(false);
  openCompare({ from: t.from, to: t.to, title: m.text.slice(0, 24), composition, chat: true });
  // after the compare has landed on its first change (openCompare stops there once the change list is in)
  setTimeout(
    bind(() => {
      const r = reelFor(m);
      if (r[0]) playhead.set(r[0].from);
      playing.set(play);
    }),
    0,
  );
}

/** Whether a reply's frames are the ones in the chat now. */
const showing = (m: Message) => {
  const t = turnOf(m);
  return !!t && inChat() && target()?.from === t.from && target()?.to === t.to;
};

/** The bar under the frames: play, the playhead over the whole film, and over it where the turn changed it. */
function Bar(props: { reel: { from: number; to: number }[] }) {
  const end = () => Math.max(duration() - 1 / 30, 0.01);
  const now = (s: { from: number; to: number }) => !film() && playhead() >= s.from && playhead() < s.to;
  return (
    <View class="flex-row items-center gap-(--space-3)">
      <IconButton
        icon={playing() ? 'pause' : 'play'}
        label={playing() ? tr('preview.pause') : tr('preview.play')}
        variant="tonal"
        size="sm"
        onPress={() => playing.set(!playing())}
        testID="turn-frames-play"
      />
      <View class="min-w-0 flex-1 gap-(--space-1)">
        <View class="relative h-1.5 overflow-hidden rounded-(--radius-full) bg-surface-container-highest" testID="turn-frames-reel">
          {props.reel.map((s) => (
            <View
              class={`absolute top-0 h-1.5 rounded-(--radius-full) ${now(s) ? 'bg-primary' : 'bg-tertiary'}`}
              style={{ left: `${(s.from / end()) * 100}%`, width: `${Math.max(1, ((Math.min(s.to, end()) - s.from) / end()) * 100)}%` }}
            />
          ))}
        </View>
        <Slider
          value={Math.min(playhead(), end())}
          min={0}
          max={end()}
          step={1 / 30}
          onStart={() => playing.set(false)}
          onChange={(t) => playhead.set(Math.round(t * 30) / 30)}
          label={tr('preview.time')}
          text={stamp(playhead())}
          time
          testID="turn-frames-bar"
        />
      </View>
    </View>
  );
}

/** A part of the film the turn changed, as a chip: pressed, the frames play from there. */
function PartChip(props: { p: Part<Unit> }) {
  const p = props.p;
  const label = p.units.length === 1 && p.key === p.units[0]!.id ? unitName(p.units[0]!) : p.key || tr('compare.turn_whole');
  const here = () => !film() && local(p, duration()) && playhead() >= p.stretch!.from && playhead() < p.stretch!.to;
  return (
    <Chip
      size="sm"
      label={label}
      icon={unitIcon(p.units.find((u) => u.kind === 'scene') ?? p.units[0]!)}
      count={p.units.length > 1 ? String(p.units.length) : undefined}
      selected={here()}
      onPress={
        p.stretch
          ? () => {
              film.set(false);
              playhead.set(p.stretch!.from);
              playing.set(true);
            }
          : undefined
      }
      testID={`turn-part-${p.key || 'whole'}`}
    />
  );
}

const LOOKS: Look[] = ['before', 'wipe', 'onion', 'side', 'after'];
const LOOK_WORDS = {
  before: 'compare.before',
  wipe: 'compare.wipe',
  onion: 'compare.onion',
  side: 'compare.side',
  after: 'compare.after',
} as const satisfies Record<Look, string>;

/** Under a reply that changed the film, with no preview on screen: its frames, once opened. */
export function TurnFrames(props: { m: Message }) {
  const m = props.m;
  if (m.status === 'running') ran().add(m.id);
  const turn = computed(() => turnOf(m));
  effect(() => {
    const t = turn();
    if (t && !changes()[keyOf(t.from, t.to)]) void loadChanges(t.from, t.to);
  });
  const units = computed(() => unitsOf(m));
  // the reply's own list (review.tsx TurnChanges) opens these frames; one whose request reached further (an
  // orchestrator's, through its assignments) gets its own button
  const further = () => !!turn() && turn()!.to !== lastOf(m) && !isOpen(PREVIEW) && !showing(m);
  const parts = computed(() => partsOf(units()));
  const reel = computed(() => reelOf(parts(), duration()));
  // a reply that has just finished here, having changed the film, shows what it did
  effect(() => {
    if (m.status !== 'done' || !units().length || !ran().has(m.id) || isOpen(PREVIEW)) return;
    ran().delete(m.id);
    showTurn(m, false);
  });
  // playing, the frames skip what the turn did not change (all of it, with 全片)
  effect(() => {
    const t = playhead();
    if (film() || !playing() || !showing(m)) return;
    const next = nextInReel(reel(), t);
    if (next === null) return;
    playing.set(false);
    playhead.set(next);
    queueMicrotask(bind(() => playing.set(true)));
  });
  const width = signal(0);
  const room = computed(() => {
    const aw = timeline()?.width ?? 16,
      ah = timeline()?.height ?? 9;
    // side by side: two frames across the width, a gap between; else one at the full width
    const h = look() === 'side' ? (((width() - 16) / 2) * ah) / aw : (width() * ah) / aw;
    return { width: width(), height: Math.round(h) + 24 };
  });
  return (
    <If
      when={showing(m)}
      else={
        <If when={further() && units().length}>
          <Button
            label={tr('compare.turn_open', { n: units().length })}
            icon="git-compare"
            variant="tonal"
            size="sm"
            onPress={() => showTurn(m)}
            testID={`turn-open-${m.id}`}
          />
        </If>
      }
    >
      <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-low p-(--space-3)" testID={`turn-frames-${m.id}`}>
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name="git-compare" size={16} tone="primary" />
          <Text class="min-w-0 flex-1 tabular-nums text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
            {tr('compare.turn_title', { n: units().length })}
          </Text>
          <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
            {film() ? tr('compare.film') : reel().length ? tr('compare.turn_reel', { n: reel().length }) : tr('compare.turn_all')}
          </Text>
          {/* the frames are the tab's compare mode: ✕ takes the tab back to itself, and keeps it open */}
          <IconButton icon="x" label={tr('compare.turn_close')} size="sm" onPress={endDiff} testID="turn-frames-close" />
        </View>
        <View class="self-stretch" onLayout={bind((e) => width.set(e.bounds.size.width))}>
          <If when={width() > 0}>
            <View class="items-center justify-center overflow-hidden rounded-(--radius-sm)" style={{ height: room().height - 24 }}>
              <CompareStage room={room()} />
            </View>
          </If>
        </View>
        <Bar reel={film() ? [] : reel()} />
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <Segmented value={look()} items={LOOKS.map((l) => ({ value: l, label: tr(LOOK_WORDS[l]) }))} onChange={pickLook} testID="turn-look" />
          <View class="flex-1" />
          <Chip
            label={tr('compare.film')}
            icon="film"
            selected={film()}
            onPress={() => {
              film.set(!film());
              playhead.set(film() ? 0 : (reel()[0]?.from ?? 0));
              playing.set(true);
            }}
            testID="turn-frames-film"
          />
        </View>
        <If when={parts().length > 1}>
          <View class="flex-row flex-wrap gap-(--space-2)">
            {parts().map((p) => (
              <PartChip p={p} />
            ))}
          </View>
        </If>
      </View>
    </If>
  );
}
