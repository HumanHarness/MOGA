// How a thing said looks wherever its icon shows (the feedback bar, playbar-ticks.tsx; the frame, notes-on-stage.tsx),
// and what pointing at it lights (feedback-lit.tsx).
import type { IconName, Tone } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { lit, litOf } from './feedback-lit';
import { labelOf } from './presence';
import type { Item, Kind } from './said';

export const KIND: Record<Kind, { icon: IconName; box: string; ink: Tone; text: string }> = {
  comment: { icon: 'feedback-pin', box: 'bg-secondary-container', ink: 'on-secondary-container', text: 'text-on-secondary-container' },
  good: { icon: 'thumbs-up', box: 'bg-good', ink: 'good-foreground', text: 'text-good-foreground' },
  bad: { icon: 'thumbs-down', box: 'bg-bad', ink: 'bad-foreground', text: 'text-bad-foreground' },
};

/** How an icon looks: the one open in the panel inverted, what still waits (or has news the person has not read, which
 * its red dot says) in its colour (a comment its author's, a mark its verdict's), what is settled quiet. */
export function look(s: { picked: boolean; unread: boolean; open: boolean }, it: Item): { box: string; ink: Tone; text: string } {
  if (s.picked) return { box: 'bg-inverse-surface', ink: 'inverse-on-surface', text: 'text-inverse-on-surface' };
  if (!s.open && !s.unread) return { box: 'bg-muted', ink: 'muted-foreground', text: 'text-muted-foreground' };
  if (it.kind === 'comment' && it.who) {
    const l = LOOK[labelOf(it.who)];
    return { box: l.fill, ink: l.onTone, text: l.on };
  }
  return { box: KIND[it.kind].box, ink: KIND[it.kind].ink, text: KIND[it.kind].text };
}

/** The elements a thing said is about, by name. */
export function namesOf(it: Item): string[] {
  const x = it.note ?? it.example;
  if (!x) return [];
  return x.layers?.length ? x.layers : x.layer ? [x.layer] : x.track ? [x.track] : [];
}

/** What a thing said lights. */
export const litBy = (it: Item) => litOf({ t: it.t, to: it.to, targets: it.targets, names: namesOf(it) });

/** Pointing at a thing said lights what it is about; leaving it, nothing. */
export const pointing = (it: Item) => ({
  onMouseEnter: () => lit.set(litBy(it)),
  onMouseLeave: () => lit.set(null),
});
