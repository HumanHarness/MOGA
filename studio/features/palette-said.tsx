// Moments found by what is said in them, in the palette (#2436): each line of a transcript, of a subtitle file and each
// caption on a timeline that has the words typed is a card of its own (search kind said, ops/search-said.ts), with the
// frame on screen then (said-cover.tsx), the file or composition and the seconds. Under the cards, the highlighted one
// shows the lines around it and where it is heard: each clip of a composition that plays it, with the seconds there (a
// press opens it there), "not used" when every composition was read and none plays it, and the compositions that could
// not be read to say. Enter opens it: a caption in its composition at that moment, a transcribed file in its own tab at
// that second. A subtitle file's line has no tab of its own (it is placed on a timeline with add_captions, where its
// captions are found again as moments of that composition).
import { signal, Text, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { SaidHit, SaidMoment } from '../../core/element-search.ts';
import { rpc } from '../api';
import { openTab } from '../store';
import { openSide, PREVIEW } from '../panels';
import { here, perScope, scoped, type Win } from '../scope';
import { Button as Press } from 'nsh/base';
import { Icon } from '../ui/icon';
import { seek } from './feedback';
import { openElement } from './open-element';
import { sayingAt } from './said-cover';
import type { Entry } from './palette-results';

/** "1:05.2": seconds as a clock, to the tenth. */
export const clockOf = (s: number) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
};

/** A moment as a palette entry: its line, and its file (or composition) and seconds. */
export const ofSaid = (h: SaidHit): Entry => ({
  key: `said:${h.ref}`,
  chip: 'said',
  title: h.title,
  detail: h.detail ?? '',
  // the server matched it (by synonyms and pinyin too): its line is what it is found by
  fields: [h.title],
  said: { ref: h.ref, moment: h.moment },
});

/** The moments the search found for the words typed, in the order it ranked them. */
const found = scoped<SaidHit[]>([]);
/** As palette entries. */
export const saidEntries = () => found().map(ofSaid);
/** As the palette opens: a search for no words finds nothing and has the index open for the ones to come (in the web
 * version SQLite is loaded and the project's index opened, which the first word typed after a reload waited for). */
export const readySaid = (w: Win) => void rpc('search', { kind: 'said', q: '' }, w).catch(() => undefined);
/** Asks the search for the moments that say `q`; its answer is kept while `current()` (no newer words asked since). */
export function askSaid(q: string, w: Win, current: () => boolean) {
  rpc('search', { kind: 'said', q, limit: 30 }, w).then(
    (r) => current() && found.of(w).set(r),
    () => current() && found.of(w).set([]),
  );
}
/** No words, or the chips leave moments out: none listed, and what was read around them is read again next time (a
 * transcript or a cut may have changed meanwhile). */
export function forgetSaid() {
  found.set([]);
  arounds().clear();
}

/** Whether Enter opens it somewhere: a subtitle file's line has no tab. */
const opensSaid = (m: SaidMoment) => m.from !== 'subtitle';
/** Whether Enter does anything to an entry: a subtitle file's line has nowhere to open. */
export const enters = (e: Entry | undefined) => !e?.said || opensSaid(e.said.moment);
/** Enter on a moment: `leave` (the palette closes) and it opens where it is seen; a subtitle file's line stays. */
export function chooseSaid(m: SaidMoment, leave: () => void) {
  if (!opensSaid(m)) return;
  leave();
  openSaid(m);
}

/** Opens a moment where it is seen: a caption's composition at that moment, a transcribed file in its tab then. */
function openSaid(m: SaidMoment) {
  const t = sayingAt(m);
  if (m.from === 'caption') return openElement({ composition: m.file, t });
  if (m.from !== 'transcript') return;
  openTab({ kind: /\.(mp4|mov|webm|m4v|mkv|mxf)$/i.test(m.file) ? 'reference' : 'media', name: m.file });
  openSide(PREVIEW);
  seek(t);
}

/** Where a transcript's line is heard (lookup): each clip that plays it and its seconds on its composition's clock. */
type Use = { composition: string; element: string; start: number; end: number };
type Around = {
  before?: string;
  after?: string;
  heard?: Use[];
  not_heard?: true;
  unchecked?: { composition: string; why: string }[];
};

/** What lookup said around each moment highlighted since the palette opened (undefined while it is asked). */
const arounds = perScope(() => new Map<string, Signal<Around | undefined>>());
/** A moment's lines around it and where it is heard: asked for the first time this is read, kept after. */
function aroundOf(ref: string, w: Win): Around | undefined {
  const cache = arounds();
  const got = cache.get(ref);
  if (got) return got();
  const at = signal<Around | undefined>(undefined);
  cache.set(ref, at);
  // perf: once per moment highlighted while the palette is open
  rpc('lookup', { ref }, w).then(
    (r) => at.set((r.detail ?? {}) as Around),
    () => at.set({}),
  );
  return at();
}

/** Under the cards: the highlighted moment's lines around it and where it is heard (nothing for any other entry). */
export function SaidAround(props: { entry: () => Entry | undefined; leave: () => void }) {
  const w = here();
  const said = () => props.entry()?.said;
  const at = () => (said() ? (aroundOf(said()!.ref, w) ?? null) : null);
  const m = () => said()?.moment;
  const line = (text: string | undefined, testID: string) =>
    text ? (
      <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID={testID}>
        {text}
      </Text>
    ) : null;
  // nothing to say until the answer is in, and nothing for a caption alone on its track
  const any = () => !!at() && (!!at()!.before || !!at()!.after || m()?.from === 'transcript' || m()?.from === 'subtitle');
  return (
    <If when={any()}>
      <View class="gap-(--space-1) rounded-(--radius-lg) bg-surface-container-highest px-(--space-4) py-(--space-2)" testID="palette-said-around">
        {/* the line itself between the lines around it, so it reads as said */}
        {at()?.before || at()?.after ? (
          <>
            {line(at()?.before, 'palette-said-before')}
            <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{props.entry()?.title}</Text>
            {line(at()?.after, 'palette-said-after')}
          </>
        ) : null}
        {/* where it is heard: a transcript's line only (a caption is on its timeline already, a subtitle file is not a sound) */}
        {m()?.from === 'transcript' && at() ? (
          <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="palette-said-heard">
            <Icon name="audio-lines" size={14} tone="muted-foreground" />
            {at()!.heard?.length ? (
              at()!.heard!.map((u) => (
                <Press
                  onPress={() => (props.leave(), openElement({ composition: u.composition, id: u.element, t: u.start }))}
                  class="h-6 flex-row items-center rounded-(--radius-full) bg-secondary-container px-(--space-2)"
                  accessibilityLabel={tr('palette.said_heard_in', { composition: u.composition, time: clockOf(u.start) })}
                  testID={`palette-said-heard-${u.composition}-${u.element}`}
                >
                  <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-on-secondary-container">
                    {`${u.composition} · ${clockOf(u.start)}`}
                  </Text>
                </Press>
              ))
            ) : at()!.not_heard ? (
              <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground" testID="palette-said-unused">
                {tr('palette.said_unused')}
              </Text>
            ) : null}
            {at()!.unchecked?.length ? (
              <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground" testID="palette-said-unchecked">
                {tr('palette.said_unchecked', {
                  names: at()!
                    .unchecked!.map((u) => u.composition)
                    .join(tr('common.list_sep')),
                })}
              </Text>
            ) : null}
          </View>
        ) : null}
        {m()?.from === 'subtitle' ? (
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground" testID="palette-said-subtitle">
            {tr('palette.said_subtitle')}
          </Text>
        ) : null}
      </View>
    </If>
  );
}
