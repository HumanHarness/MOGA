// Under a tool call in the conversation, the elements it touched (call-touches.ts) as chips, each in its kind's colour
// and icon as the selection toolbar's nearby chips are. Pressed, a chip shows that element in the preview: its
// composition in a tab, the element picked and the playhead in its stretch (open-element.ts). An element the call
// removed, or one gone since with its composition or on its own, is a muted chip that cannot be pressed.
import { computed, effect, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op, type Message, type ToolCall } from '../api';
import { info, versions } from '../store';
import { here, scoped } from '../scope';
import { Chip } from '../ui/chip';
import { labelOf } from '../ui/labels';
import { iconOfTrack, trackLabel } from './labels';
import { touchesOf, type Touch } from './call-touches';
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
function ask(composition: string) {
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

/** A touched element as a chip shows it: its name, kind, and whether it is still there to show. */
function shown(t: Touch) {
  const there = isComposition(t.composition);
  const els = elementsIn(t.composition);
  const hit = els?.find((e) => e.id === t.id);
  // while its composition's elements are on their way, an element not removed is taken to be there
  const gone = t.kind === 'removed' || !there || (els !== null && !hit);
  const name = hit?.name ?? t.id;
  const track = { type: hit?.type ?? '' };
  return { name, gone, in: hit?.in, icon: iconOfTrack(track), look: trackLabel(track) ?? labelOf(undefined) };
}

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
  const chips = computed(() => touches().map((t) => ({ t, ...shown(t) })));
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
                hint={x.gone && x.t.kind !== 'removed' ? tr('call.element.gone', { name: x.name }) : tr(`call.element.${x.t.kind}`, { name: x.name })}
                onPress={() => openElement({ composition: x.t.composition, id: x.t.id, ...(x.in ? { in: x.in } : {}), seek: 'outside' })}
                testID={`tool-call-element-${x.t.kind}-${x.t.id}`}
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
