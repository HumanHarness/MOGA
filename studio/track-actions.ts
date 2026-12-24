// The key actions of quick track edits from the playhead (#1890; features/timeline-quick.ts) and the timeline's tools
// (#2169; features/timeline-tools.tsx), in shortcuts.ts's ACTIONS.
// Which scopes have them, and their keys, are the presets' (presets/keys/*.json).
import { t as tr, type Translations } from 'nsh/i18n';
import type { Action } from './key-presets';
import { pressEdgeFollow } from './features/timeline-edge-follow';
import { insertGap, nudgePicked, pickForward, pickUnder, rippleTrimToPlayhead } from './features/timeline-quick';
import { copyPicked, cutPicked, pastePicked, pasteInsert } from './features/timeline-paste';
import { separatePicked, timelineTool, type Tool } from './features/timeline-tools';
import { stepClip, stepRow } from './features/timeline-step';
import { sayTool } from './features/timeline-say';
import { nestClips, nestable } from './features/precompose';
import { picksOf } from './features/feedback';
import { selection } from './store';

const action = (id: string, label: keyof Translations, run: () => void, more: Partial<Action> = {}): Action => ({
  id,
  get label() {
    return tr(label);
  },
  run,
  ...more,
});

/** The tool a key chose, said for a screen reader. */
const useTool = (tool: Tool) => {
  timelineTool.set(tool);
  sayTool(tool);
};

export const TRACK_ACTIONS: Action[] = [
  // Shared by track and layer compositions.
  action('edge-follow', 'timeline.edge_follow', pressEdgeFollow),
  action('pick-forward', 'shortcut.pick_forward', () => void pickForward()),
  action('pick-forward-track', 'shortcut.pick_forward_track', () => void pickForward(true)),
  action('pick-under', 'shortcut.pick_under', () => void pickUnder()),
  // one clip at a time from the keyboard (timeline-step.ts, #2439)
  action('pick-prev-clip', 'shortcut.pick_prev_clip', () => void stepClip(-1), { repeat: true }),
  action('pick-next-clip', 'shortcut.pick_next_clip', () => void stepClip(1), { repeat: true }),
  action('pick-clip-up', 'shortcut.pick_clip_up', () => void stepRow(1), { repeat: true }),
  action('pick-clip-down', 'shortcut.pick_clip_down', () => void stepRow(-1), { repeat: true }),
  action('nudge-left', 'shortcut.nudge_left', () => void nudgePicked(-1), { repeat: true }),
  action('nudge-right', 'shortcut.nudge_right', () => void nudgePicked(1), { repeat: true }),
  action('nudge-left-10', 'shortcut.nudge_left_10', () => void nudgePicked(-10), { repeat: true }),
  action('nudge-right-10', 'shortcut.nudge_right_10', () => void nudgePicked(10), { repeat: true }),
  action('insert-gap', 'shortcut.insert_gap', () => void insertGap()),
  action('ripple-trim-head', 'shortcut.ripple_trim_head', () => void rippleTrimToPlayhead('head')),
  action('ripple-trim-tail', 'shortcut.ripple_trim_tail', () => void rippleTrimToPlayhead('tail')),
  action('cut', 'shortcut.cut', cutPicked),
  // Text selected on the page still copies. Picked keyframes take precedence over layers.
  action('copy', 'shortcut.copy', copyPicked, { passThrough: true }),
  action('paste-keys', 'shortcut.paste_keys', pastePicked),
  action('paste-insert', 'shortcut.paste_insert', () => void pasteInsert()),
  action('separate-audio', 'timeline.clip_separate_audio', () => void separatePicked()),
  // the timeline's tools (timeline-tools.tsx, #2169)
  action('tool-select', 'timeline.tool_select', () => useTool('select')),
  action('tool-blade', 'timeline.tool_blade', () => useTool('blade')),
  action('tool-ripple', 'timeline.tool_ripple', () => useTool('ripple')),
  action('tool-slip', 'timeline.tool_slip', () => useTool('slip')),
  action('tool-pick', 'timeline.tool_pick', () => useTool('pick')),
  // the picked clips nested as a track composition, as the clip menu's 嵌套为轨道合成 does
  action('nest-clips', 'shortcut.nest_clips', () => {
    const first = picksOf(selection())[0]?.layer;
    if (first) void nestClips(nestable(first));
  }),
];
