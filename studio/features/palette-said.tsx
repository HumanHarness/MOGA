// Moments found by what is said in them, in the palette (#2436): each line of a transcript, of a subtitle file and each
// caption on a timeline that has the words typed is a card of its own (search kind said, ops/search-said.ts), with the
// frame on screen then (said-cover.tsx), the file or composition and the seconds. Under the cards, the highlighted one
// shows the lines around it and where it is heard: each clip of a composition that plays it, with the seconds there (a
// press opens it there), "not used" when every composition was read and none plays it, and the compositions that could
// not be read to say. Enter opens it: a caption in its composition at that moment, a transcribed file in its own tab at
// that second. A subtitle file's line has no tab of its own (it is placed on a timeline with add_captions, where its
// captions are found again as moments of that composition).
import { effect, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { SaidHit, SaidMoment } from '../../core/element-search.ts';
import { rpc } from '../api';
import { openTab } from '../store';
import { openSide, PREVIEW } from '../panels';
import { here } from '../scope';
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

/** Whether Enter opens it somewhere: a subtitle file's line has no tab. */
export const opensSaid = (m: SaidMoment) => m.from !== 'subtitle';

/** Opens a moment where it is seen: a caption's composition at that moment, a transcribed file in its tab then. */
export function openSaid(m: SaidMoment) {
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

/** The highlighted moment's lines around it and where it is heard, asked for once it has stayed highlighted a moment
 * (the arrows run over many); the last one asked for wins. */
export function SaidAround(props: { said: () => Entry['said']; title: () => string }) {
  const around = signal<{ ref: string; at: Around } | null>(null);
  let asked = '';
  effect(() => {
    const s = props.said();
    if (!s) return;
    const w = here();
    const wait = setTimeout(() => {
      asked = s.ref;
      rpc('lookup', { ref: s.ref }, w).then(
        (r) => asked === s.ref && around.set({ ref: s.ref, at: (r.detail ?? {}) as Around }),
        () => asked === s.ref && around.set({ ref: s.ref, at: {} }),
      );
    }, 120);
    return () => clearTimeout(wait);
  });
  const at = () => (around()?.ref === props.said()?.ref ? around()!.at : null);
  const m = () => props.said()?.moment;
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
            <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{props.title()}</Text>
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
                  onPress={() => openElement({ composition: u.composition, id: u.element, t: u.start })}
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
                    .join('、'),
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
