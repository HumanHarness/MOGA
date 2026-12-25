// How a tab looks at its composition: elements hidden on the preview (H) and elements shown alone (F), a way of looking
// and never an edit (decision: docs/decisions/studio.md#view-only-visibility). Each tab keeps its own, so hiding in one
// composition leaves every other tab as it was. With no timeline panel to turn them off from, a chip over the play bar
// says what is in effect (`VisibilityBadge`) and one press shows everything again; both are steps undo takes back.
import { layerName } from './labels';
import { clipOf } from './timeline-rows';
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { scoped, scopedComputed, scopeEffect } from '../scope';
import { activeTab, shownComposition, tell, versions } from '../store';
import { keyOf } from './tab-views';

/** The elements hidden (H), shown alone together (F), and the one shown alone by itself. */
type Look = { hidden: string[]; alone: string[]; solo: string | null };
const NONE: Look = { hidden: [], alone: [], solo: null };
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
function put(key: string, next: Look) {
  const all = { ...looks() };
  if (next.hidden.length || next.alone.length || next.solo) all[key] = next;
  else delete all[key];
  looks.set(all);
}
/** One field of the tab in front's look, read and written as a signal is. */
function field<K extends keyof Look>(k: K) {
  const f = () => look()[k];
  f.set = (v: Look[K]) => {
    cleared.set(null);
    put(tabKey(), { ...look(), [k]: v });
  };
  return f;
}
/** The elements hidden on the preview, and those shown alone (several may be), by name. */
export const hiddenPicks = field('hidden');
export const alonePicks = field('alone');
/** The one component shown alone. */
export const solo = field('solo');

/** The elements the preview hides, and the ones it shows alone (none: all of them), for the stage's `solo`. */
export const hiddenLayers = scopedComputed(() => look().hidden);
export const soloLayers = scopedComputed(() => {
  const l = look();
  return [...new Set([...(l.solo ? [l.solo] : []), ...l.alone])];
});
/** How an element is looked at in the tab in front: hidden wins over alone, as on the stage. */
export const stateOf = (layer: string): 'hidden' | 'alone' | null =>
  hiddenLayers().includes(layer) ? 'hidden' : soloLayers().includes(layer) ? 'alone' : null;

const named = (layers: string[]) => [...new Set(layers.map((l) => clipOf(l)?.name ?? layerName(l)))];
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
const shown = () => !!shownComposition() && (inEffect().hidden.length > 0 || inEffect().focused.length > 0);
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
