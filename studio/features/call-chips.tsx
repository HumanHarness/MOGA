// Under a tool call in the conversation, what it worked on (call-touches.ts) as chips, each in its kind's colour and
// icon as the selection toolbar's nearby chips are: the composition (one chip per moment a look asked for), an asset, a
// reference video, a skill or a rule, then the elements it read, added, changed or removed. Pressed, a chip opens it
// where the library does; an element is picked in its composition's tab with the playhead in its stretch, a moment is
// sought (open-element.ts). What the call removed, or what is gone since, is a muted chip that cannot be pressed.
import { computed, effect, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op, type Message, type ToolCall } from '../api';
import { info, openTab, references, versions, type Tab } from '../store';
import { openSide, PREVIEW } from '../panels';
import { seek } from './feedback';
import { KIND_ICON } from './assets-library';
import type { IconName } from '../ui/icon';
import { here, scoped } from '../scope';
import { Chip } from '../ui/chip';
import { labelOf, type Label } from '../ui/labels';
import { compositionIcon, compositionLabel, iconOfTrack, trackLabel } from './labels';
import { itemsOf, touchesOf, type Item, type Touch, type TouchKind } from './call-touches';
import { openElement } from './open-element';
import { unitsOf } from './review';

/** An element as search kind element finds it. */
type Hit = { id: string; name?: string; type?: string; in?: string };
/** Every element of a composition: every element has an id, so a pattern on it finds them all. */
const EVERY = '/^id: /';
const MOST = 500;
/** How many chips a call shows; the rest are one chip that counts them (a whole composition written touches many). */
const SHOWN = 12;

/** The elements of each composition asked for, by the project as it was when asked ("<project>@<version>|<name>"):
 * read again after each change to the history. */
const found = scoped<Record<string, Hit[] | null>>({});
/** What the project is now: its id and its latest version. */
const now = () => `${info()?.id ?? ''}@${versions()[0]?.id ?? ''}`;
const isComposition = (name: string) => !!info()?.compositions.some((c) => c.name === name);

/** A composition's elements as the project is now: none for one that is gone, null while they are on their way. */
function elementsIn(composition: string): Hit[] | null {
  if (!isComposition(composition)) return [];
  return found()[`${now()}|${composition}`] ?? null;
}
/** Reads a composition's elements, once per version of the project; what was read for an earlier version goes. */
export function ask(composition: string) {
  const key = `${now()}|${composition}`;
  if (!isComposition(composition) || key in found()) return;
  const s = here();
  const fresh = (all: Record<string, Hit[] | null>) => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(`${now()}|`)));
  found.set({ ...fresh(found()), [key]: null });
  void op<Hit[]>('search', { kind: 'element', q: EVERY, composition, limit: MOST }, s).then(
    (r) => s.run(() => key in found() && found.set({ ...found(), [key]: r.filter((x) => x.id !== 'meta') })),
    () => s.run(() => key in found() && found.set({ ...found(), [key]: [] })),
  );
}

/** A chip as it is drawn: what it says and shows, whether it is gone, and what a press opens. */
export type Shown = { key: string; name: string; icon: IconName; look?: Label; gone: boolean; change: TouchKind; testID: string; open: () => void };

/** A touched element: its name and kind as the composition has them, and whether it is still there. */
export function elementChip(t: Touch): Shown {
  const there = isComposition(t.composition);
  const els = elementsIn(t.composition);
  const hit = els?.find((e) => e.id === t.id);
  // while its composition's elements are on their way, an element not removed is taken to be there
  const gone = t.kind === 'removed' || !there || (els !== null && !hit);
  const track = { type: hit?.type ?? '' };
  return {
    key: `e:${t.composition}#${t.id}`,
    name: hit?.name ?? t.id,
    icon: iconOfTrack(track),
    look: trackLabel(track) ?? labelOf(undefined),
    gone,
    change: t.kind,
    testID: `tool-call-element-${t.kind}-${t.id}`,
    open: () => openElement({ composition: t.composition, id: t.id, ...(hit?.in ? { in: hit.in } : {}), seek: 'outside' }),
  };
}

/** Seconds as a call's row says them (2 → 2s). */
const secs = (t: number) => `${+t.toFixed(2)}s`;
/** A composition, a moment of it, an asset, a reference video, a skill or a rule a call named. */
export function itemChip(it: Item): Shown {
  const at = it.t === undefined ? '' : ` · ${secs(it.t)}`;
  const base = {
    key: `${it.kind}:${it.name}@${it.t ?? ''}`,
    change: it.change,
    testID: `tool-call-item-${it.kind}-${it.name}${it.t === undefined ? '' : `-${it.t}`}`,
  };
  if (it.kind === 'composition') {
    const c = info()?.compositions.find((x) => x.name === it.name);
    return {
      ...base,
      name: `${c?.title || it.name}${at}`,
      icon: compositionIcon(it.name),
      look: compositionLabel(it.name),
      gone: it.change === 'removed' || !c,
      open: () => openElement({ composition: it.name, ...(it.t === undefined ? {} : { t: it.t }) }),
    };
  }
  if (it.kind === 'asset')
    return {
      ...base,
      name: it.name,
      icon: KIND_ICON.asset,
      gone: it.change === 'removed' || !info()?.assets.includes(it.name),
      open: () => show({ kind: 'asset', name: it.name }),
    };
  if (it.kind === 'reference') {
    const r = references().find((x) => x.path === it.name || x.name === it.name);
    return {
      ...base,
      name: `${r?.name ?? it.name.replace(/^.*\//, '')}${at}`,
      icon: KIND_ICON.reference,
      look: 'clay',
      gone: !r,
      open: () => {
        show({ kind: 'reference', name: r?.path ?? it.name });
        if (it.t !== undefined) seek(it.t);
      },
    };
  }
  // a skill or a rule opens to be read
  return { ...base, name: it.name, icon: KIND_ICON[it.kind], gone: false, open: () => show({ kind: 'doc', name: `${it.kind}:${it.name}` }) };
}
export const show = (t: Tab) => {
  openTab(t);
  openSide(PREVIEW);
};

const namesOf = (xs: { name: string }[]) => xs.map((x) => x.name).join(tr('common.list_sep'));

/** The chips under one call of a reply. */
export function CallChips(props: { c: ToolCall; m: Message; inset: string }) {
  const touches = computed(() => {
    const tools = props.m.tools ?? [];
    const k = tools.findIndex((x) => x === props.c || (x.name === props.c.name && x.input === props.c.input));
    if (k < 0) return [];
    // an element named by its name (as edit_elements takes it) is the element of that name
    const nameOf = (composition: string, id: string) => {
      const els = elementsIn(composition);
      return els?.find((e) => e.id === id)?.id ?? els?.find((e) => e.name === id)?.id ?? id;
    };
    return touchesOf(tools, unitsOf(props.m), nameOf)[k] ?? [];
  });
  // the compositions of what it touched, read as the project is now
  effect(() => {
    for (const c of new Set(touches().map((t) => t.composition))) untracked(() => ask(c));
  });
  const items = computed(() => {
    const tools = props.m.tools ?? [];
    const k = tools.findIndex((x) => x === props.c || (x.name === props.c.name && x.input === props.c.input));
    return k < 0 ? [] : (itemsOf(tools)[k] ?? []);
  });
  // what it worked on first (a composition, a moment of it), then the elements in it
  const chips = computed(() => [...items().map(itemChip), ...touches().map(elementChip)]);
  return (
    <If when={chips().length}>
      <View
        class={`${props.inset} flex-row flex-wrap items-center gap-(--space-2)`}
        accessibilityLabel={tr('call.elements', { names: namesOf(chips()) })}
        testID="tool-call-elements"
      >
        {chips()
          .slice(0, SHOWN)
          .map((x) => (
            // a long name wraps inside its chip, which keeps to a width a short name never needs
            <View class="min-w-0 max-w-56">
              <Chip
                label={x.name}
                icon={x.icon}
                look={x.look}
                gone={x.gone}
                hint={x.gone && x.change !== 'removed' ? tr('call.element.gone', { name: x.name }) : tr(`call.element.${x.change}`, { name: x.name })}
                onPress={x.open}
                testID={x.testID}
              />
            </View>
          ))}
        <If when={chips().length > SHOWN}>
          <Chip label={`+${chips().length - SHOWN}`} hint={tr('call.elements', { names: namesOf(chips().slice(SHOWN)) })} testID="tool-call-elements-more" />
        </If>
      </View>
    </If>
  );
}
