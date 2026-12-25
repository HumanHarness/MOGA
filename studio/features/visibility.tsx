// How a tab looks at its composition: elements hidden on the preview (H) and elements shown alone (F), a way of looking
// and never an edit (decision: docs/decisions/studio.md#view-only-visibility). Each tab keeps its own, so hiding in one
// composition leaves every other tab as it was. With no timeline panel to turn them off from, a chip over the play bar
// says what is in effect (`VisibilityBadge`) and one press shows everything again; the tab column's element list marks
// each element hidden or alone, and a press there shows that one again (`LookButton`). Both are steps undo takes back.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { scoped, scopedComputed, scopeEffect } from '../scope';
import { activeTab, shownComposition, tell, timeline, versions } from '../store';
import { layerFocus } from './layer-focus';
import { keyOf } from './tab-views';

/** hidden and soloTracks are tracks (H and F act on a pick's tracks); solo is one element; unhidden and unsoloed are
 * elements shown again one by one from the element list though their track is still hidden or alone. */
type Look = { hidden: string[]; soloTracks: string[]; solo: string | null; unhidden: string[]; unsoloed: string[] };
const NONE: Look = { hidden: [], soloTracks: [], solo: null, unhidden: [], unsoloed: [] };
/** Every tab's look, by the tab ("<kind>:<name>"); a tab that hides nothing and shows nothing alone has none. */
const looks = scoped<Record<string, Look>>({});
const tabKey = () => {
  const t = activeTab();
  return t ? keyOf(t) : '';
};
const look = () => looks()[tabKey()] ?? NONE;
/** The last step taken back from the tab column or the tool row (a tab's look before it, and what it was), until it is
 * undone or anything else changes how a tab looks. */
const cleared = scoped<{ key: string; look: Look; what: string } | null>(null);
const parts = () => (timeline()?.tracks ?? []).flatMap((t) => t.parts.map((p) => ({ ...p, track: t.track })));
const trackOf = (layer: string) => parts().find((p) => p.layer === layer)?.track;
/** A name hidden or alone that is no track of the timeline: an element picked on the frame that the timeline does not
 * list (one drawn by a composition it imports), hidden or shown alone by itself (feedback.ts `pickedTracks`). */
const untracked = (name: string) => !parts().some((p) => p.track === name);
function put(key: string, next: Look) {
  const all = { ...looks() };
  // an element shown again stays an exception only while its track is still hidden or alone
  const keep = (layers: string[], tracks: string[]) => layers.filter((l) => tracks.includes(trackOf(l) ?? ''));
  // and a track every element of which was shown again is no longer hidden or alone, so H and F see it as shown
  const whole = (tracks: string[], except: string[]) => tracks.filter((t) => untracked(t) || parts().some((p) => p.track === t && !except.includes(p.layer)));
  const hidden = whole(next.hidden, next.unhidden);
  const soloTracks = whole(next.soloTracks, next.unsoloed);
  // worked out against the timeline of the tab in front only: another tab's look (an undo there) is put back as it was
  const here = key === tabKey() && !!timeline();
  const n = here ? { ...next, hidden, soloTracks, unhidden: keep(next.unhidden, hidden), unsoloed: keep(next.unsoloed, soloTracks) } : next;
  if (n.hidden.length || n.soloTracks.length || n.solo) all[key] = n;
  else delete all[key];
  looks.set(all);
}
/** One field of the tab in front's look, read and written as a signal is. Hiding a track (or showing it alone) again
 * takes back the elements shown again on it. */
function field<K extends 'hidden' | 'soloTracks' | 'solo'>(k: K) {
  const f = () => look()[k];
  f.set = (v: Look[K]) => {
    cleared.set(null);
    const l = look();
    const added = (was: string[], now: string[]) => now.filter((t) => !was.includes(t));
    const fresh = (layers: string[], tracks: string[]) => layers.filter((x) => !tracks.includes(trackOf(x) ?? ''));
    const next = { ...l, [k]: v };
    if (k === 'hidden') next.unhidden = fresh(l.unhidden, added(l.hidden, v as string[]));
    if (k === 'soloTracks') next.unsoloed = fresh(l.unsoloed, added(l.soloTracks, v as string[]));
    if (k === 'solo') next.unsoloed = l.unsoloed.filter((x) => x !== v);
    put(tabKey(), next);
  };
  return f;
}
/** Tracks hidden on the preview, and tracks shown alone (several may be), by name. */
export const hiddenTracks = field('hidden');
export const soloTracks = field('soloTracks');
/** The one component shown alone. */
export const solo = field('solo');

/** The elements the preview hides, and the ones it shows alone (none: all of them), for the stage's `solo`. */
export const hiddenLayers = scopedComputed(() => {
  const l = look();
  return [
    ...new Set([
      ...parts()
        .filter((p) => l.hidden.includes(p.track) && !l.unhidden.includes(p.layer))
        .map((p) => p.layer),
      ...l.hidden.filter(untracked),
    ]),
  ];
});
export const soloLayers = scopedComputed(() => {
  const l = look();
  const tracks = parts()
    .filter((p) => l.soloTracks.includes(p.track) && !l.unsoloed.includes(p.layer))
    .map((p) => p.layer);
  return [...new Set([...(l.solo ? [l.solo] : []), ...tracks, ...l.soloTracks.filter(untracked)])];
});
/** How an element is looked at in the tab in front: hidden wins over alone, as on the stage. */
export const stateOf = (layer: string): 'hidden' | 'alone' | null =>
  hiddenLayers().includes(layer) ? 'hidden' : soloLayers().includes(layer) ? 'alone' : null;

const nameOf = (layer: string) => parts().find((p) => p.layer === layer)?.name ?? layer;
const named = (layers: string[]) => [...new Set(layers.map(nameOf))];
/** What the tab in front hides and shows alone, by element name. */
export const inEffect = scopedComputed(() => ({ hidden: named(hiddenLayers()), focused: named(soloLayers()) }));

/** Takes a step on the tab in front's look that the snack bar and undo can take back. */
function step(next: Look, what: string, said: string) {
  const key = tabKey();
  const was = look();
  put(key, next);
  cleared.set({ key, look: was, what });
  tell(said, { label: tr('shortcut.undo'), run: undoLook });
}
/** Shows every element of the tab in front again, hidden or alone. */
export function showAll() {
  if (look() === NONE) return;
  step(NONE, tr('preview.show_all_step'), tr('preview.shown_all'));
}
/** Shows one element again from the element list: hidden, or alone (then the rest shows with it when it was the only
 * thing alone). Hidden wins, as on the stage: an element both hidden and alone is shown first, alone after. */
export function showElement(layer: string) {
  const l = look();
  const name = nameOf(layer);
  const state = stateOf(layer);
  if (state === 'hidden')
    return step({ ...l, unhidden: [...l.unhidden, layer] }, tr('preview.show_element_step', { name }), tr('preview.shown_element', { name }));
  if (state === 'alone')
    step(
      { ...l, solo: l.solo === layer ? null : l.solo, unsoloed: l.soloTracks.includes(trackOf(layer) ?? '') ? [...l.unsoloed, layer] : l.unsoloed },
      tr('preview.unfocus_element_step', { name }),
      tr('preview.unfocused_element', { name }),
    );
}
/** Puts back the look the last step took back, in the tab it was in; false when there is none to put back. */
export function undoLook() {
  const c = cleared();
  if (!c) return false;
  cleared.set(null);
  put(c.key, c.look);
  tell(tr('shortcut.undid', { what: c.what }));
  return true;
}
// a change to the project since is the newer step: undo takes that back first
const head = scopedComputed(() => versions()[0]?.id ?? '');
scopeEffect(() => {
  head();
  cleared.set(null);
});

/** How far the chip floats above the play bar's track: clear of the ticks over it. */
const ABOVE = 4;
const shown = () => !!shownComposition() && !layerFocus() && (inEffect().hidden.length > 0 || inEffect().focused.length > 0);
const label = () =>
  [
    ...(inEffect().hidden.length ? [tr('preview.hidden_n', { n: inEffect().hidden.length })] : []),
    ...(inEffect().focused.length ? [tr('preview.focused_n', { n: inEffect().focused.length })] : []),
  ].join(' · ');
const hint = () => {
  const names = (list: string[]) => list.join(tr('common.list_sep'));
  return [
    ...(inEffect().hidden.length ? [tr('preview.hidden_names', { names: names(inEffect().hidden) })] : []),
    ...(inEffect().focused.length ? [tr('preview.focused_names', { names: names(inEffect().focused) })] : []),
    tr('preview.show_all_hint'),
  ].join('\n');
};
const icon = () => (inEffect().hidden.length ? 'eye-off' : 'scan');

/** While anything in this tab is hidden or shown alone: a chip floating just above the middle of the play bar, over
 * the space under the frame and beside the zoom controls at its right, that says what (the elements named on a pause); pressed (or its ✕), everything shows
 * again. It takes no room in the play row, so nothing there moves when it comes or goes. Laid in the play bar's own box
 * (`PlayBar`'s `badge`). */
export function VisibilityBadge(props: { height: number }) {
  return (
    <If when={shown()}>
      <View class="absolute inset-x-0 flex-row justify-center" style={{ bottom: props.height + ABOVE, pointerEvents: 'box-none' }} testID="visibility-badge">
        <Chip label={label()} icon={icon()} tone="primary" size="sm" hint={hint()} onPress={showAll} onRemove={showAll} testID="visibility" />
      </View>
    </If>
  );
}

/** At the end of an element's row in the tab column: hidden or alone, an icon that says which (hidden wins, as on the
 * stage); pressed, that element shows again. Nothing for an element shown as it is. */
export function LookButton(props: { layer: string; name: string }) {
  return (
    <If when={stateOf(props.layer)}>
      <IconButton
        icon={stateOf(props.layer) === 'hidden' ? 'eye-off' : 'scan'}
        size="sm"
        label={stateOf(props.layer) === 'hidden' ? tr('preview.element_unhide', { name: props.name }) : tr('preview.element_unfocus', { name: props.name })}
        onPress={() => showElement(props.layer)}
        testID={`element-look-${props.layer}`}
      />
    </If>
  );
}
