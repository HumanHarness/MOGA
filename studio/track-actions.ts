// The key actions of quick track edits from the playhead (#1890; features/timeline-quick.ts), in shortcuts.ts's ACTIONS.
// Which scopes have them, and their keys, are the presets' (presets/keys/*.json).
import { t as tr, type Translations } from 'nsh/i18n';
import type { Action } from './key-presets';
import { insertGap, nudgePicked, pickForward, pickUnder, rippleTrimToPlayhead } from './features/timeline-quick';
import { pasteInsert } from './features/timeline-paste';

const action = (id: string, label: keyof Translations, run: () => void, more: Partial<Action> = {}): Action => ({
  id,
  get label() {
    return tr(label);
  },
  run,
  ...more,
});

export const TRACK_ACTIONS: Action[] = [
  action('pick-forward', 'shortcut.pick_forward', () => void pickForward()),
  action('pick-forward-track', 'shortcut.pick_forward_track', () => void pickForward(true)),
  action('pick-under', 'shortcut.pick_under', () => void pickUnder()),
  action('nudge-left', 'shortcut.nudge_left', () => void nudgePicked(-1), { repeat: true }),
  action('nudge-right', 'shortcut.nudge_right', () => void nudgePicked(1), { repeat: true }),
  action('nudge-left-10', 'shortcut.nudge_left_10', () => void nudgePicked(-10), { repeat: true }),
  action('nudge-right-10', 'shortcut.nudge_right_10', () => void nudgePicked(10), { repeat: true }),
  action('insert-gap', 'shortcut.insert_gap', () => void insertGap()),
  action('ripple-trim-head', 'shortcut.ripple_trim_head', () => void rippleTrimToPlayhead('head')),
  action('ripple-trim-tail', 'shortcut.ripple_trim_tail', () => void rippleTrimToPlayhead('tail')),
  action('paste-insert', 'shortcut.paste_insert', () => void pasteInsert()),
];
