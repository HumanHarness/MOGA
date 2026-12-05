// How a tab looks at its composition: elements hidden on the preview (H) and elements shown alone (F), a way of looking
// and never an edit (decision: docs/decisions/studio.md#view-only-visibility). Each tab keeps its own, so hiding in one
// composition leaves every other tab as it was. With no timeline panel to turn them off from, the play bar's tool row
// says what is in effect (`VisibilitySlot`) and one press shows everything again, a step that undo takes back.
import { signal, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Chip } from '../ui/chip';
import { scoped, scopedComputed, scopeEffect } from '../scope';
import { activeTab, composition, tell, timeline, versions } from '../store';
import { layerFocus } from './layer-focus';

type Look = { hidden: string[]; soloTracks: string[]; solo: string | null };
const NONE: Look = { hidden: [], soloTracks: [], solo: null };
/** Every tab's look, by the tab ("<kind>:<name>"); a tab that hides nothing and shows nothing alone has none. */
const looks = scoped<Record<string, Look>>({});
const tabKey = () => {
  const t = activeTab();
  return t ? `${t.kind}:${t.name}` : '';
};
const look = () => looks()[tabKey()] ?? NONE;
/** The last show-all, until it is undone or anything else changes how a tab looks. */
const cleared = scoped<{ key: string; look: Look } | null>(null);
function put(key: string, next: Look) {
  const all = { ...looks() };
  if (next.hidden.length || next.soloTracks.length || next.solo) all[key] = next;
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
/** Tracks hidden on the preview, and tracks shown alone (several may be), by name. */
export const hiddenTracks = field('hidden');
export const soloTracks = field('soloTracks');
/** The one component shown alone. */
export const solo = field('solo');

const parts = () => (timeline()?.tracks ?? []).flatMap((t) => t.parts.map((p) => ({ ...p, track: t.track })));
const named = (ps: { layer: string; name?: string }[]) => [...new Set(ps.map((p) => p.name ?? p.layer))];
/** What the tab in front hides and shows alone, by element name. */
export const inEffect = scopedComputed(() => {
  const l = look();
  const alone = parts().filter((p) => p.layer === l.solo || l.soloTracks.includes(p.track));
  return {
    hidden: named(parts().filter((p) => l.hidden.includes(p.track))),
    focused: named(l.solo && !alone.some((p) => p.layer === l.solo) ? [...alone, { layer: l.solo }] : alone),
  };
});

/** Shows every element of the tab in front again, hidden or alone; the snack bar and undo take it back. */
export function showAll() {
  const key = tabKey();
  const was = look();
  if (was === NONE) return;
  put(key, NONE);
  cleared.set({ key, look: was });
  tell(tr('preview.shown_all'), { label: tr('shortcut.undo'), run: undoShowAll });
}
/** Puts back the look the last `showAll` cleared, in the tab it was in; false when there is none to put back. */
export function undoShowAll() {
  const c = cleared();
  if (!c) return false;
  cleared.set(null);
  put(c.key, c.look);
  tell(tr('shortcut.undid', { what: tr('preview.show_all_step') }));
  return true;
}
// a change to the project since is the newer step: undo takes that back first
const head = scopedComputed(() => versions()[0]?.id ?? '');
scopeEffect(() => {
  head();
  cleared.set(null);
});

/** The room the slot keeps even when nothing is hidden: the short chip's (an icon and the counts), so a chip coming
 * or going never moves another control. */
const COMPACT = 76;
/** Far wider than any chip, for measuring the whole one on one line. */
const MEASURE = 4000;

/** The play bar's tool row's free space, before the frame's tools: while anything in this tab is hidden or shown alone,
 * a chip says what (the elements named on a pause), and pressed (or its ✕) everything shows again. The space keeps a
 * short chip's room at all times, so the chip coming or going moves nothing; where the whole wording does not fit, the
 * chip shows only the counts. */
export function VisibilitySlot() {
  const room = signal(0);
  const whole = signal(0);
  const counts = () => [inEffect().hidden.length, inEffect().focused.length].filter((n) => n > 0);
  const label = () =>
    [
      ...(inEffect().hidden.length ? [tr('preview.hidden_n', { n: inEffect().hidden.length })] : []),
      ...(inEffect().focused.length ? [tr('preview.focused_n', { n: inEffect().focused.length })] : []),
    ].join(' · ');
  const names = (list: string[]) => list.join(tr('common.list_sep'));
  const hint = () =>
    [
      ...(inEffect().hidden.length ? [tr('preview.hidden_names', { names: names(inEffect().hidden) })] : []),
      ...(inEffect().focused.length ? [tr('preview.focused_names', { names: names(inEffect().focused) })] : []),
      tr('preview.show_all_hint'),
    ].join('\n');
  const icon = () => (inEffect().hidden.length ? 'eye-off' : 'scan');
  const fits = () => whole() > 0 && whole() <= room();
  return (
    <If when={composition() && !layerFocus()}>
      <View class="min-w-0 flex-1 flex-row overflow-hidden" style={{ minWidth: COMPACT }} onLayout={(e) => room.set(e.bounds.size.width)}>
        <If when={label()}>
          {/* the whole chip on one line, unseen: how wide it would be */}
          <View class="absolute left-0 top-0 flex-row opacity-0" style={{ width: MEASURE, pointerEvents: 'none' }}>
            <View class="shrink-0" onLayout={(e) => whole.set(e.bounds.size.width)}>
              <Chip label={label()} icon={icon()} tone="primary" size="sm" onPress={showAll} onRemove={showAll} />
            </View>
          </View>
          <If when={fits()}>
            <Chip label={label()} icon={icon()} tone="primary" size="sm" hint={hint()} onPress={showAll} onRemove={showAll} testID="visibility" />
          </If>
          <If when={!fits()}>
            <Chip label={counts().join(' · ')} icon={icon()} tone="primary" size="sm" hint={`${label()}\n${hint()}`} onPress={showAll} testID="visibility" />
          </If>
        </If>
      </View>
    </If>
  );
}
