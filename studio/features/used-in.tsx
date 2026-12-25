// Up a level from a nested composition (After Effects' composition navigator): the preview header names the compositions that
// use the one shown (used_in), and a press opens one in a preview tab with nothing picked (so the feedback panel stays
// shut) and the playhead where this one's time plays in it. One use goes up at once; several are a list to search and
// pick from.
import { signal, Text, View, untracked } from 'nsh';
import { Command, Popover, type CommandItem } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { CompositionUse } from '../../core/timeline-rpc.ts';
import { rpc } from '../api';
import { activeTab, info, playhead, revision, selection, shownComposition, stamp, timeline, tsxOpen } from '../store';
import { here, scoped, scopeEffect, type Win } from '../scope';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel } from './labels';
import { compositionOf, timelineName } from './history-list';
import { layerFocus, layerSpan } from './layer-focus';
import { openComposition } from './open-composition';
import { seek, subject } from './feedback';

/** The uses of the composition in the preview, asked again when it or the project changes. */
export const uses = scoped<CompositionUse[]>([]);
/** The list of uses is open (several to pick from). */
export const usesOpen = scoped(false);
/** A use gone up to: sought once its composition's timeline is in. */
const pending = scoped<{ composition: string; at: number } | null>(null);

const titleOf = (name: string) => info()?.compositions.find((c) => c.name === name)?.title || name;
/** The uses of composition `name`, each composition by its name (one in TSX is answered by its file). */
const usesOf = (name: string, w: Win, t?: number) =>
  rpc('used_in', { composition: name, ...(t === undefined ? {} : { t }) }, w).then(
    (all) => all.map((u) => ({ ...u, composition: compositionOf(u.composition) ?? u.composition })),
    () => [],
  );
const keyOf = (u: CompositionUse) => `${u.composition}#${u.element}`;

/** The composition the uses were last asked for: another one's uses go at once, never shown while its own load. */
const askedFor = scoped('');
scopeEffect(() => {
  const c = shownComposition();
  revision();
  // a layer's tab (a code layer, a nested composition, any element played alone) is inside the composition that holds
  // it: up is that composition, at the same time (the tab plays on its clock)
  const f = layerFocus();
  const key = f ? `layer:${f.composition}#${f.layer}` : c;
  if (untracked(askedFor) !== key) {
    askedFor.set(key);
    uses.set([]);
  }
  if (f) {
    const span = layerSpan();
    uses.set([{ composition: f.composition, element: f.layer, in: f.scene || f.composition, start: span?.from ?? 0, end: span?.to ?? 0 }]);
    return;
  }
  if (!c) return;
  const w = here();
  void usesOf(c, w).then((all) => w.run(() => untracked(askedFor) === c && uses.set(all)));
});

// once the composition gone up to is in the preview: the playhead where this one's time plays, and nothing picked or
// commented on (either opens the feedback toolbar; going up is only looking around, so nothing from below comes along)
scopeEffect(() => {
  const p = pending();
  const tl = timeline();
  // a composition in TSX is in once its file is read (its tab holds no timeline)
  if (!p || shownComposition() !== p.composition || (timelineName(tl) !== p.composition && tsxOpen()?.path !== activeTab()?.name)) return;
  untracked(() => {
    pending.set(null);
    seek(p.at);
    selection.set(null);
    subject.set(null);
  });
});

/** Goes up to a use: where the playhead's time plays there (used_in with t), then its composition in a tab, nothing picked. */
export async function goUp(u: CompositionUse) {
  const w = here();
  const from = shownComposition();
  const t = playhead();
  usesOpen.set(false);
  const f = layerFocus();
  const now = f ? [] : await usesOf(from, w, t);
  w.run(() => {
    const at = f ? t : (now.find((x) => keyOf(x) === keyOf(u))?.at ?? u.start);
    // the tab first: a layer's tab is on the same composition, so its timeline must not count as the one gone up to
    openComposition(u.composition);
    pending.set({ composition: u.composition, at });
  });
}

/** The shortcut's way up: at once with one use, else the list. */
export function upOneLevel() {
  const all = uses();
  if (all.length === 1) void goUp(all[0]!);
  else if (all.length > 1) usesOpen.set(true);
}

/** The arrow up and a composition's icon in its colour, before the chip's label. */
const UpMark = (props: { composition?: string }) => (
  <View class="flex-row items-center gap-(--space-1)">
    <Icon name="arrow-up-left" size={16} tone="muted-foreground" />
    <If when={props.composition}>
      <Icon name={compositionIcon(props.composition)} size={16} tone={LOOK[compositionLabel(props.composition)].ink} />
    </If>
  </View>
);

/** The preview header's chip, after its title: nothing for a composition nothing uses; the one that uses it, pressed to go up; or how many
 * do, opening the list of every use. */
export function UsedIn() {
  const parents = () => [...new Set(uses().map((u) => u.composition))];
  const items = (): CommandItem[] => uses().map((u) => ({ id: keyOf(u), label: titleOf(u.composition), keywords: [u.composition, u.element, u.name ?? ''] }));
  const useOf = (id: string) => uses().find((u) => keyOf(u) === id);
  const one = () => uses()[0]?.composition ?? '';
  const query = signal('');
  return (
    <If when={uses().length}>
      <If
        when={uses().length === 1}
        else={
          <Popover
            open={usesOpen()}
            onOpenChange={({ open }) => {
              usesOpen.set(open);
              if (!open) query.set('');
            }}
            placement="bottom"
            align="start"
            offset={6}
            margin={8}
            popupClass="w-80 rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
            trigger={
              <Chip
                label={parents().length > 1 ? tr('preview.used_in', { n: parents().length }) : titleOf(parents()[0] ?? '')}
                mark={<UpMark composition={parents().length > 1 ? undefined : parents()[0]} />}
                hint={tr('preview.used_in_hint')}
                selected={usesOpen()}
                testID="used-in"
              />
            }
          >
            <Command
              items={items()}
              query={query()}
              onQueryChange={({ query: q }) => query.set(q)}
              onSelect={({ id }) => {
                const u = useOf(id);
                if (u) void goUp(u);
              }}
              onCancel={() => usesOpen.set(false)}
              autoFocus
              placeholder={tr('preview.used_in_search')}
              accessibilityLabel={tr('preview.used_in_hint')}
              searchAccessibilityLabel={tr('preview.used_in_search')}
              testID="used-in-list"
              searchBarClass="h-10 flex-row items-center gap-(--space-2) rounded-(--radius-sm) bg-muted px-(--space-3) mb-(--space-2)"
              searchPrefix={<Icon name="search" size={16} tone="muted-foreground" />}
              searchClass="flex-1 h-10 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground"
              listClass="max-h-96"
              separator={false}
              itemClass="group rounded-(--radius-sm) px-(--space-3) py-(--space-2) focus:bg-secondary-container"
              renderItem={(e) => {
                const u = useOf(e.id);
                if (!u) return null;
                // how many times that composition uses this one: each use is a row, with its stretch there
                const times = uses().filter((x) => x.composition === u.composition).length;
                return (
                  <View class="flex-row items-center gap-(--space-3)" testID={`used-in-${u.composition}-${u.element}`}>
                    <Icon name={compositionIcon(u.composition)} size={18} tone={LOOK[compositionLabel(u.composition)].ink} />
                    <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">
                      {times > 1 ? tr('preview.used_in_times', { name: e.label, n: times }) : e.label}
                    </Text>
                    <Text class="shrink-0 tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                      {`${stamp(u.start)}–${stamp(u.end)}`}
                    </Text>
                  </View>
                );
              }}
              empty={
                <Text class="px-(--space-3) py-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {tr('preview.used_in_none')}
                </Text>
              }
            />
          </Popover>
        }
      >
        <Chip
          label={titleOf(one())}
          mark={<UpMark composition={one()} />}
          hint={tr('preview.up_to', { name: titleOf(one()) })}
          onPress={() => upOneLevel()}
          testID="used-in"
        />
      </If>
    </If>
  );
}
