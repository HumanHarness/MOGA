// How a tab looks at its composition: elements hidden on the preview (H) and elements shown alone (F), a way of looking
// and never an edit (decision: docs/decisions/studio.md#view-only-visibility). Each tab keeps its own, so hiding in one
// composition leaves every other tab as it was. With no timeline panel to turn them off from, a chip over the play bar
// says what is in effect (`VisibilityBadge`) and one press shows everything again. Each of these is a step undo takes back.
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
/** One change of how a tab looks: the tab, its look before, and what it was. */
type Step = { key: string; look: Look; what: string };
/** The changes since the project's last one, oldest first: undo takes them back before it. */
const steps = scoped<Step[]>([]);
function put(key: string, next: Look) {
  const all = { ...looks() };
  if (next.hidden.length || next.alone.length || next.solo) all[key] = next;
  else delete all[key];
  looks.set(all);
}
/** The elements hidden on the preview, and those shown alone (several may be), by name. */
export const hiddenPicks = () => look().hidden;
export const alonePicks = () => look().alone;
/** The one component shown alone. */
export const solo = () => look().solo;

/** The elements the preview hides, and the ones it shows alone (none: all of them), for the stage's `solo`. */
export const hiddenLayers = scopedComputed(() => look().hidden);
export const soloLayers = scopedComputed(() => {
  const l = look();
  return [...new Set([...(l.solo ? [l.solo] : []), ...l.alone])];
});
const named = (layers: string[]) => [...new Set(layers.map((l) => clipOf(l)?.name ?? layerName(l)))];
/** What the tab in front hides and shows alone, by element name. */
export const inEffect = scopedComputed(() => ({ hidden: named(hiddenLayers()), focused: named(soloLayers()) }));

/** Changes how the tab in front looks, as one step undo takes back; `what` names it. */
export function changeLook(next: Partial<Look>, what: string): Step {
  const s = { key: tabKey(), look: look(), what };
  put(s.key, { ...look(), ...next });
  steps.set([...steps(), s]);
  return s;
}
/** Shows every element of the tab in front again, hidden or alone. */
export function showAll() {
  if (look() === NONE) return;
  const s = changeLook(NONE, tr('preview.show_all_step'));
  tell(tr('preview.shown_all'), { label: tr('shortcut.undo'), run: () => void (lastIn(s.key) === s && takeBack(s)) });
}
const lastIn = (key: string) => steps().findLast((s) => s.key === key);
function takeBack(s: Step) {
  steps.set(steps().filter((x) => x !== s));
  put(s.key, s.look);
  tell(tr('shortcut.undid', { what: s.what }));
}
/** Takes back the last change of how the tab in front looks; false when there is none since the project changed. */
export function undoLook() {
  const s = lastIn(tabKey());
  if (s) takeBack(s);
  return !!s;
}
// a change to the project is the newer step: undo takes that back first
const head = scopedComputed(() => versions()[0]?.id ?? '');
scopeEffect(() => {
  head();
  steps.set([]);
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
