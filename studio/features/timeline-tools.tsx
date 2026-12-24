// The editing tools and actions of a track composition's timeline header (#2169, docs/decisions/timeline.md#tools): one
// tool is on and says what a press or a drag on a clip does; a held key switches it for that drag only (Alt slips, Ctrl/⌘
// inserts or ripples), as before. Select moves and trims; Blade splits the clip pressed where it is pressed; Ripple trim
// drags an edge with what comes after on the tracks that sync; Slip moves a clip's source under it; Pick forward picks
// everything from where it is pressed on (Shift: that track only). After the tools, the actions: split at the playhead,
// ripple delete, insert a gap at the playhead, and split a video's own sound off. Each tool and action is a key action
// (track-actions.ts) the presets bind; a layer composition keeps its own header.
import { untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { HeaderGroup } from '../panels';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { refresh, selection, tell, timelineComposition } from '../store';
import { IconButton } from '../ui/button';
import type { Cursor } from '../ui/cursors';
import type { IconName } from '../ui/icons';
import { keysHere as keyLabel } from '../key-store';
import { deletable, deletePicked } from './delete-elements';
import { errorWords } from './error-words';
import { writeOnRows } from './own-writes';
import { closePickedGap } from './timeline-gaps';
import { insertGap, pickForward } from './timeline-quick';
import { clipPlays, rows } from './timeline-rows';
import { splitPicked } from './timeline-split';

export type Tool = 'select' | 'blade' | 'ripple' | 'slip' | 'pick';
/** The tool that is on; a layer composition has only Select. */
export const timelineTool = scoped<Tool>('select');
/** The tool a gesture on a clip uses: the one on, on a track composition. */
export const toolNow = (): Tool => (rows()?.layout === 'tracks' ? timelineTool() : 'select');

/** `rare`: shown only while it is on (its key turned it on), so the header keeps to the common tools. */
const TOOLS: { id: Tool; icon: IconName; label: string; action: string; rare?: boolean }[] = [
  { id: 'select', icon: 'mouse-pointer-2', label: 'timeline.tool_select', action: 'tool-select' },
  { id: 'blade', icon: 'scissors', label: 'timeline.tool_blade', action: 'tool-blade' },
  { id: 'ripple', icon: 'unfold-horizontal', label: 'timeline.tool_ripple', action: 'tool-ripple' },
  { id: 'slip', icon: 'move-horizontal', label: 'timeline.tool_slip', action: 'tool-slip', rare: true },
  { id: 'pick', icon: 'chevrons-right', label: 'timeline.tool_pick', action: 'tool-pick', rare: true },
];

/** The pointer over a clip says the tool (ui/cursors.ts): Blade and Pick forward a press at a point, Slip a sideways
 * drag. Select and Ripple trim keep the clip's own (its edges show the trim arrows). */
const TOOL_CURSORS: Partial<Record<Tool, Cursor>> = { blade: 'crosshair', pick: 'crosshair', slip: 'ew-resize' };
export const toolCursor = (): Cursor | undefined => TOOL_CURSORS[toolNow()];

/** A press that did not move, with Blade or Pick forward on: split the clip there, or pick from there on. */
export function pressWithTool(tool: Tool, element: string, row: string, at: number, shift: boolean, w = here()): boolean {
  const r = untracked(rows);
  const name = untracked(timelineComposition);
  if (!r || !name) return false;
  const frame = `${Math.round(at * r.fps)}f`;
  if (tool === 'pick') return pickForward(shift, Math.round(at * r.fps) / r.fps, row);
  if (tool !== 'blade') return false;
  void writeOnRows('split_element', { composition: name, element, at: frame, ...(r.version ? { base: r.version } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** The picked videos' own sound split off onto audio clips under them (separate_audio), one change. */
export function separatePicked(w = here()): boolean {
  const name = untracked(timelineComposition);
  const r = untracked(rows);
  const videos = new Set(
    r?.rows
      .flatMap((x) => x.clips)
      .filter((c) => clipPlays(c) === 'video' && c.sound && !c.muted)
      .map((c) => c.element) ?? [],
  );
  const ids = deletable(untracked(selection)).filter((id) => videos.has(id));
  if (!name || !ids.length) return false;
  void rpc('separate_audio', { composition: name, elements: ids, ...(r?.version ? { base: r.version } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
  return true;
}

/** What it does, then its keys here (a tool's switch to it), or where to set some. */
const hinted = (label: string, action: string, tool: boolean) => {
  const keys = keyLabel(action) || tr('timeline.key_unset', { where: `${tr('rail.settings')} › ${tr('settings.section.keys')}` });
  return `${label}\n${tool ? tr('timeline.tool_key', { keys }) : tr('timeline.action_key', { keys })}`;
};

function Tools() {
  return (
    <View class="flex-row items-center gap-(--space-1)" testID="timeline-tools">
      {TOOLS.filter((t) => !t.rare || timelineTool() === t.id).map((t) => (
        <IconButton
          icon={t.icon}
          label={tr(t.label as 'timeline.tool_select')}
          hint={hinted(tr(t.label as 'timeline.tool_select'), t.action, true)}
          size="sm"
          selected={timelineTool() === t.id}
          onPress={() => timelineTool.set(t.id)}
          testID={`timeline-tool-${t.id}`}
        />
      ))}
    </View>
  );
}

const ACTIONS: { icon: IconName; label: string; action: string; run: () => unknown; id: string }[] = [
  { id: 'split', icon: 'square-split-horizontal', label: 'shortcut.split', action: 'split', run: () => splitPicked() },
  {
    id: 'ripple-delete',
    icon: 'fold-horizontal',
    label: 'shortcut.ripple_delete',
    action: 'ripple-delete',
    run: () => closePickedGap() || deletePicked({ ripple: true }),
  },
  { id: 'insert-gap', icon: 'between-horizontal-start', label: 'shortcut.insert_gap', action: 'insert-gap', run: () => insertGap() },
];

function Actions() {
  return (
    <View class="flex-row items-center gap-(--space-1)" testID="timeline-actions">
      {ACTIONS.map((a) => (
        <IconButton
          icon={a.icon}
          label={tr(a.label as 'shortcut.split')}
          hint={hinted(tr(a.label as 'shortcut.split'), a.action, false)}
          size="sm"
          onPress={() => void a.run()}
          testID={`timeline-action-${a.id}`}
        />
      ))}
    </View>
  );
}

/** The header's groups for a track composition: the tools, then the actions; each folds into More when the header is
 * narrow, the actions first. */
export const toolGroups: HeaderGroup[] = [
  { priority: 1.5, when: () => rows()?.layout === 'tracks', render: () => <Tools /> },
  { priority: 0.5, when: () => rows()?.layout === 'tracks', render: () => <Actions /> },
];
