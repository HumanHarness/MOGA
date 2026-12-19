// Keyboard shortcuts: one set for the window that has the focus, each one changeable in Settings. The preview here is
// for watching and commenting, not for moving things, so the keys play, step, jump, pick a stretch and comment on it
// (an editor's cut, trim and move keys have nothing to do here). Defaults follow common editors: Space plays, the
// arrows step a frame, Shift and an arrow a second, I and O set where a stretch starts and ends, C comments on the frame
// and Shift+C quotes it. The one edit is Delete (Backspace), which takes what is picked out, as its right-click menu
// does, undone by ⌘Z.
import { effect, keymap, platform, signal, Storage } from 'nsh';
import { composition, loadProject, noteAt, noteComposition, openTab, paletteOpen, playhead, playing, selection, tell, timeline, tellError } from './store';
import { settingsOpen } from './features/settings-open';
import { rpc } from './api';
import { paramWrites } from './timeline-read';
import { here } from './scope';
import { newWindow } from './windows';
import { opName } from './features/history';
import { undoLook } from './features/visibility';
import {
  focusSay,
  commentOnPreviewed,
  quotePreviewed,
  sayAboutIt,
  subject,
  quoteSelection,
  rewind,
  seek,
  setEnd,
  toggleFocus,
  toggleHide,
  writing,
} from './features/feedback';
import { t as tr } from 'nsh/i18n';
import { resetZoom, zoomIn, zoomLabel, zoomOut, ZOOMS } from './ui/zoom';
import { heardKeyboard } from './ui/keyboard';
import { pressSwitch, railPanels } from './panels';
import { upOneLevel } from './features/used-in';
import { deletePicked } from './features/delete-elements';
import { deleteFocusedKey } from './features/key-edit';
import { deletePickedKeys, keyPicked, pasteKeys } from './features/held-picked';
import { cameraCuts, rows } from './features/timeline-rows';
import { closePickedGap, toggleMagnetic } from './features/timeline-gaps';
import { moveLayer, splitPicked, trimToPlayhead } from './features/timeline-split';
import { copyPicked, duplicatePicked, pasteElements } from './features/timeline-paste';
import { groupPicked, ungroupPicked } from './features/timeline-group';
import { finishPen, undoPoint } from './features/pen-tool';
import { cancelGesture } from './features/frame-owner';
import { nextCameraTool, selectTool } from './features/camera-tool';
import { setParamsView, snapping } from './features/params';
import { fitTime, zoomTimeIn, zoomTimeOut } from './features/timeline-view';
import { canvasZoom, spaceOverPreview } from './features/preview-zoom';
import { spaceOverGraph } from './features/graph-select';
import { spaceOverCurve } from './features/curve-tools';
import { columnTabs } from './features/pins';
import { graphHere, toggleCut } from './features/graph-tools';

/** `repeat`: a held key keeps doing it (stepping), else once per press. `always`: in a text field too (Escape).
 * `over`: before the focused control's own binding of the keys (a text field's Ctrl+= and Ctrl+−). `overClicked`:
 * before the press of a button a click focused (Space plays after a click on a menu button), not one Tab focused.
 * `passThrough`: the page still gets the keys (⌘C still copies text that is selected). */
export type Action = {
  id: string;
  label: string;
  keys: string;
  run: () => void;
  repeat?: boolean;
  always?: boolean;
  over?: boolean;
  overClicked?: boolean;
  passThrough?: boolean;
};

const fps = () => timeline()?.fps ?? 30;
const end = () => timeline()?.duration ?? 0;
/** Moves the playhead to a frame, kept inside the film. */
const toFrame = (f: number) => seek(Math.max(0, Math.min(Math.round(f), Math.max(0, Math.round(end() * fps()) - 1))) / fps());
const frameNow = () => Math.round(playhead() * fps());
/** Scene starts (and the end), for jumping cut to cut. */
const cuts = () => [...new Set([...(timeline()?.scenes ?? []).map((s) => s.start), ...cameraCuts(), end()])].sort((a, b) => a - b);

/** Undo or redo the last change to the project, a person's or an agent's, and say which (its keys, and the play
 * bar's buttons). */
export async function step(name: 'undo' | 'redo') {
  // showing everything again (visibility.tsx) is the newest step until the project changes
  if (name === 'undo' && undoLook()) return;
  const w = here();
  try {
    const r = await (name === 'undo' ? rpc('undo', {}, w) : rpc('redo', {}, w));
    await w.run(() => {
      // An element tab can read from the parameter cache when the timeline
      // only includes its children. Invalidate that cache before the reload.
      paramWrites.update((n) => n + 1);
      return loadProject();
    });
    // the server says "撤回：set_format teaser"; in words, in the app's language: Undid: change format teaser
    const m = /^(撤回|重做)：([a-z_]+)(.*)$/s.exec(r.message);
    w.run(() => tell(m ? tr(m[1] === '撤回' ? 'shortcut.undid' : 'shortcut.redid', { what: opName(m[2]!) + m[3] }) : r.message));
  } catch (e) {
    w.run(() =>
      /nothing to/.test(String(e)) ? tell(name === 'undo' ? tr('shortcut.nothing_to_undo') : tr('shortcut.nothing_to_redo')) : tellError(String(e), e),
    );
  }
}

/** Zooms the interface and says to what, for a moment, as a browser shows its zoom. */
export function zoomAndSay(how: () => void) {
  how();
  tell(tr('shortcut.ui_zoom_now', { zoom: zoomLabel() }));
}

/** Actions the app menu carries with their keys (macOS's View menu): while it is set, the menu takes those keys. */
export const MENU_ACTIONS = ['ui-zoom-in', 'ui-zoom-out', 'ui-zoom-reset'];
export const menuTakesKeys = signal(false);

/** A letter key acts on the preview only while nothing else has the keys: not in a text field (keymap's notEditing),
 * and not under the palette or Settings. */
const free = () => !paletteOpen() && !settingsOpen();
/** An action's keys as this platform writes them (⇧C), for a tooltip or a sentence; '' when it has none. */
export const keyLabel = (id: string) => {
  const a = ACTIONS.find((x) => x.id === id);
  return (a && shown(keysOf(a))) ?? '';
};

/** The rail's first nine switches each have a number. */
const RAIL_KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** The action that presses the rail's switch at `index` (from 0), if it has one. */
export const railAction = (index: number) => ACTIONS.find((a) => a.id === `rail-${index + 1}`);

export const ACTIONS: Action[] = [
  {
    id: 'palette',
    always: true,
    get label() {
      return tr('shortcut.palette');
    },
    keys: 'mod+k',
    run: () => paletteOpen.set(!paletteOpen()),
  },
  {
    id: 'undo',
    get label() {
      return tr('shortcut.undo');
    },
    keys: 'mod+z',
    run: () => void step('undo'),
  },
  {
    id: 'redo',
    get label() {
      return tr('shortcut.redo');
    },
    keys: 'mod+shift+z',
    run: () => void step('redo'),
  },
  {
    id: 'redo-2',
    get label() {
      return tr('shortcut.redo_2');
    },
    keys: 'mod+y',
    run: () => void step('redo'),
  },
  {
    id: 'play',
    get label() {
      return tr('shortcut.play');
    },
    keys: 'space',
    overClicked: true,
    // over the curve area, the graph or a zoomed-in preview, Space takes the hand there instead (curve-tools.tsx,
    // graph-select.ts, preview-zoom.tsx)
    run: () => spaceOverCurve() || spaceOverGraph(!!graphHere()) || spaceOverPreview() || playing.set(!playing()),
  },
  {
    id: 'prev-frame',
    repeat: true,
    get label() {
      return tr('shortcut.prev_frame');
    },
    keys: 'left',
    run: () => toFrame(frameNow() - 1),
  },
  {
    id: 'next-frame',
    repeat: true,
    get label() {
      return tr('shortcut.next_frame');
    },
    keys: 'right',
    run: () => toFrame(frameNow() + 1),
  },
  {
    id: 'prev-second',
    repeat: true,
    get label() {
      return tr('shortcut.prev_second');
    },
    keys: 'shift+left',
    run: () => toFrame(frameNow() - fps()),
  },
  {
    id: 'next-second',
    repeat: true,
    get label() {
      return tr('shortcut.next_second');
    },
    keys: 'shift+right',
    run: () => toFrame(frameNow() + fps()),
  },
  {
    id: 'prev-cut',
    get label() {
      return tr('shortcut.prev_cut');
    },
    keys: 'up',
    run: () => seek([...cuts()].reverse().find((t) => t < playhead() - 1e-3) ?? 0),
  },
  {
    id: 'next-cut',
    get label() {
      return tr('shortcut.next_cut');
    },
    keys: 'down',
    run: () => toFrame((cuts().find((t) => t > playhead() + 1e-3) ?? end()) * fps()),
  },
  {
    id: 'start',
    get label() {
      return tr('shortcut.start');
    },
    keys: 'home',
    run: rewind,
  },
  {
    id: 'end',
    get label() {
      return tr('shortcut.end');
    },
    keys: 'end',
    run: () => toFrame(end() * fps()),
  },
  {
    id: 'mark-in',
    get label() {
      return tr('shortcut.mark_in');
    },
    keys: 'i',
    run: () => setEnd('from', playhead()),
  },
  {
    id: 'mark-out',
    get label() {
      return tr('shortcut.mark_out');
    },
    keys: 'o',
    run: () => setEnd('to', playhead()),
  },
  {
    id: 'comment',
    get label() {
      return tr('shortcut.comment');
    },
    // the pick toolbar's 批注: the words on what is picked; nothing picked, what the preview shows, whole, at the playhead
    keys: 'c',
    run: () => {
      // a composition's tab, in JSON or in TSX, or a library item that takes notes
      if (!noteAt() || !free()) return;
      if ((selection() || keyPicked().size) && !subject()) sayAboutIt();
      else commentOnPreviewed();
    },
  },
  {
    id: 'say',
    get label() {
      return tr('shortcut.say');
    },
    keys: 'enter',
    run: () => void (finishPen() || focusSay()),
  },
  {
    id: 'focus',
    get label() {
      return tr('shortcut.focus');
    },
    keys: 'f',
    // over the graph view, F fits what is there into view (graph-tools.ts)
    run: () => (graphHere() ? graphHere()!.fit() : toggleFocus()),
  },
  {
    id: 'graph-layout',
    get label() {
      return tr('graph.layout');
    },
    keys: 'l',
    run: () => graphHere()?.layout(),
  },
  {
    id: 'magnetic',
    get label() {
      return tr('shortcut.magnetic');
    },
    // the magnetic main track of a track composition's timeline (timeline-gaps.ts); over the graph view N adds a note
    keys: 'n',
    run: () => {
      if (!graphHere() && rows()?.layout === 'tracks') toggleMagnetic((on) => setParamsView({ magnetic: on }));
    },
  },
  {
    id: 'graph-note',
    get label() {
      return tr('graph.note_add');
    },
    keys: 'n',
    run: () => graphHere()?.note(),
  },
  {
    id: 'graph-find',
    get label() {
      return tr('graph.find');
    },
    keys: 'shift+a',
    run: () => graphHere()?.find?.(),
  },
  {
    id: 'graph-cut',
    get label() {
      return tr('graph.cut_tool');
    },
    keys: 'k',
    run: () => graphHere() && toggleCut(),
  },
  {
    id: 'hide',
    get label() {
      return tr('shortcut.hide');
    },
    keys: 'h',
    run: toggleHide,
  },
  {
    id: 'canvas-fit',
    get label() {
      return tr('shortcut.canvas_fit');
    },
    // the preview's canvas (preview-zoom.tsx), as in Figma
    keys: 'shift+1',
    run: () => canvasZoom()?.whole(),
  },
  {
    id: 'canvas-actual',
    get label() {
      return tr('shortcut.canvas_actual');
    },
    keys: 'shift+0',
    run: () => canvasZoom()?.to(1),
  },
  {
    id: 'snap',
    get label() {
      return tr('shortcut.snap');
    },
    // the magnet (the play bar's and the timeline's): drags stop at the playhead, edges, keyframes and whole seconds
    keys: 's',
    run: () => setParamsView({ snap: !snapping() }),
  },
  // the timeline's time zoom (timeline-view.ts), as the keys of §7.6: = in, - out, \ the whole composition
  {
    id: 'time-zoom-in',
    get label() {
      return tr('shortcut.time_zoom_in');
    },
    keys: 'plus',
    run: zoomTimeIn,
  },
  {
    id: 'time-zoom-out',
    get label() {
      return tr('shortcut.time_zoom_out');
    },
    keys: 'minus',
    run: zoomTimeOut,
  },
  {
    id: 'time-zoom-fit',
    get label() {
      return tr('shortcut.time_zoom_fit');
    },
    keys: '\\',
    run: fitTime,
  },
  {
    id: 'delete',
    get label() {
      return tr('shortcut.delete');
    },
    // the Mac's delete key (Backspace elsewhere): the keyframe picked out on the play bar goes (key-edit.ts), else the
    // keyframes picked on the timeline (held-picked.ts), else what is picked leaves the composition; one undo brings it
    // back
    keys: 'backspace',
    run: () => void (undoPoint() || deleteFocusedKey() || deletePickedKeys() || closePickedGap() || deletePicked()),
  },
  {
    id: 'ripple-delete',
    get label() {
      return tr('shortcut.ripple_delete');
    },
    // what is picked leaves the composition and, in a track composition, what comes after closes the gap
    keys: 'shift+backspace',
    run: () => void (closePickedGap() || deletePicked({ ripple: true })),
  },
  {
    id: 'layer-up',
    get label() {
      return tr('rail.move_up');
    },
    keys: 'mod+]',
    run: () => moveLayer('forward'),
  },
  {
    id: 'layer-down',
    get label() {
      return tr('rail.move_down');
    },
    keys: 'mod+[',
    run: () => moveLayer('backward'),
  },
  {
    id: 'trim-head',
    get label() {
      return tr('shortcut.trim_head');
    },
    // the picked element starts at the playhead (timeline-split.ts), as Alt+[ does in Premiere
    keys: 'alt+[',
    run: () => void trimToPlayhead('head'),
  },
  {
    id: 'trim-tail',
    get label() {
      return tr('shortcut.trim_tail');
    },
    keys: 'alt+]',
    run: () => void trimToPlayhead('tail'),
  },
  {
    id: 'split',
    get label() {
      return tr('shortcut.split');
    },
    // the picked element cut in two at the playhead (timeline-split.ts), as B does in Premiere and DaVinci
    keys: 'b',
    run: () => void splitPicked(),
  },
  {
    id: 'duplicate',
    get label() {
      return tr('shortcut.duplicate');
    },
    // what is picked, copied right after itself (timeline-paste.ts)
    keys: 'mod+d',
    run: () => void duplicatePicked(),
  },
  {
    id: 'group',
    get label() {
      return tr('shortcut.group');
    },
    // the picked layers in one group layer (timeline-group.tsx)
    keys: 'mod+g',
    run: () => void groupPicked(),
  },
  {
    id: 'ungroup',
    get label() {
      return tr('shortcut.ungroup');
    },
    // the picked layers' group layer taken away, the layers left where they are
    keys: 'mod+shift+g',
    run: () => void ungroupPicked(),
  },
  {
    id: 'copy',
    get label() {
      return tr('shortcut.copy');
    },
    // the picked keyframes, else what is picked, kept for ⌘V (timeline-paste.ts); text selected on the page still copies
    keys: 'mod+c',
    passThrough: true,
    run: () => void copyPicked(),
  },
  {
    id: 'paste-keys',
    get label() {
      return tr('shortcut.paste_keys');
    },
    // the keyframes copied, else the elements copied, at the playhead (held-picked.ts, timeline-paste.ts)
    keys: 'mod+v',
    run: () => void (pasteKeys() || pasteElements()),
  },
  {
    id: 'shape-tool',
    get label() {
      return tr('preview.shape');
    },
    keys: 'q',
    run: () => {
      if (free()) selectTool('shape');
    },
  },
  {
    id: 'pen',
    get label() {
      return tr('preview.pen');
    },
    keys: 'g',
    run: () => {
      if (free()) selectTool('pen');
    },
  },
  {
    id: 'select-tool',
    get label() {
      return tr('preview.camera_select');
    },
    keys: 'v',
    run: () => {
      if (free()) selectTool('select');
    },
  },
  {
    id: 'camera-tool',
    get label() {
      return tr('shortcut.camera_tool');
    },
    // on a composition with a camera: 选择 → 环绕 → 平移 → 推拉 on the preview (camera-tool.tsx); C stays 评论
    keys: 'shift+v',
    run: nextCameraTool,
  },
  {
    id: 'cite',
    get label() {
      return tr('shortcut.cite');
    },
    // the toolbar's 引用: what is picked, else what the preview shows (批注's subject); into the composer, not sent
    keys: 'shift+c',
    run: () => {
      if (!noteComposition() || !free()) return;
      if ((selection() || keyPicked().size) && !subject()) quoteSelection(selection());
      else quotePreviewed();
    },
  },
  {
    // a nested composition's way back to the one that uses it, as a file browser's ⌘↑ goes to the enclosing folder
    id: 'up-level',
    get label() {
      return tr('shortcut.up_level');
    },
    keys: 'mod+up',
    run: () => composition() && upOneLevel(),
  },
  {
    id: 'clear',
    always: true,
    get label() {
      return tr('shortcut.clear');
    },
    keys: 'escape',
    // 批注's toolbar closes first, leaving what is picked as it was
    run: () => {
      // a gesture on the frame (a camera drag or the wheel's dolly, the transform box's drag, a stroke, a marquee) is
      // let go first, writing nothing, then the pick (docs/decisions/timeline.md §7.6; features/frame-gesture.ts)
      if (cancelGesture()) return;
      // the words opened on a pick close first, leaving the pick
      if (finishPen()) return;
      if (subject()) subject.set(null);
      else if (!writing() || !(selection() || keyPicked().size)) selection.set(null);
      writing.set(null);
    },
  },
  // the interface zoom, as a browser's: the desktop only (on the web the browser's own Ctrl/⌘ + and − do it), and
  // in the app menu's View menu on macOS, which then takes the keys (MENU_ACTIONS)
  ...(ZOOMS
    ? ([
        {
          id: 'ui-zoom-in',
          always: true,
          over: true,
          get label() {
            return tr('shortcut.ui_zoom_in');
          },
          keys: 'mod+plus',
          run: () => zoomAndSay(zoomIn),
        },
        {
          // Ctrl/⌘ and + with Shift, where + is Shift and = (the US layout)
          id: 'ui-zoom-in-2',
          always: true,
          over: true,
          get label() {
            return tr('shortcut.ui_zoom_in_2');
          },
          keys: 'mod+shift+plus',
          run: () => zoomAndSay(zoomIn),
        },
        {
          id: 'ui-zoom-out',
          always: true,
          over: true,
          get label() {
            return tr('shortcut.ui_zoom_out');
          },
          keys: 'mod+minus',
          run: () => zoomAndSay(zoomOut),
        },
        {
          id: 'ui-zoom-reset',
          always: true,
          over: true,
          get label() {
            return tr('shortcut.ui_zoom_reset');
          },
          keys: 'mod+0',
          run: () => zoomAndSay(resetZoom),
        },
      ] satisfies Action[])
    : []),
  {
    // a start screen in a window of its own: a project to open there, or a new one (not on the web: one window)
    id: 'new-window',
    always: true,
    get label() {
      return tr('shortcut.new_window');
    },
    keys: 'mod+shift+n',
    run: () => void newWindow(),
  },
  // Ctrl/⌘ and a number press the rail's switch at that spot, as a click does (a panel showing flashes). In a browser
  // those keys switch its tabs, so there it is Ctrl+Shift and a number, Ctrl on a Mac too (⌘⇧3, 4 and 5 are macOS's
  // screenshots)
  ...RAIL_KEYS.map((n): Action => ({
    id: `rail-${n}`,
    // in a text field too, before its own keys: a field has no use for them
    always: true,
    over: true,
    get label() {
      return tr('shortcut.rail', { n });
    },
    keys: platform.os === 'web' ? `ctrl+shift+${n}` : `mod+${n}`,
    run: () => {
      const p = railPanels()[n - 1];
      if (p) pressSwitch(p.id);
    },
  })),
  // Alt and a number goes to the preview tab at that spot down the tab column, the pinned ones counted first (as a
  // browser's pinned tabs are); not in a text field, where Alt and a number types a character on a Mac
  ...RAIL_KEYS.map((n): Action => ({
    id: `tab-${n}`,
    get label() {
      return tr('shortcut.tab', { n });
    },
    keys: `alt+${n}`,
    run: () => {
      const t = columnTabs()[n - 1];
      if (t && free()) openTab(t);
    },
  })),
  {
    // ⌘, on a Mac, Ctrl+, elsewhere, as in most apps; again (like the rail's button) goes back to the panels
    id: 'settings',
    always: true,
    get label() {
      return tr('shortcut.settings');
    },
    keys: 'mod+,',
    run: () => settingsOpen.set(!settingsOpen()),
  },
];

/** The person's own keys, by action id; an action without one has its default. */
export const custom = signal<Record<string, string>>({});
void Storage.getItem('moga.keys').then((v) => {
  try {
    if (v) custom.set(JSON.parse(v));
  } catch {
    /* a broken entry: the defaults */
  }
});
export const keysOf = (a: Action) => custom()[a.id] ?? a.keys;
/** The keys action `id` is on now (a menu shows them beside what does the same). */
export const keysFor = (id: string) => {
  const a = ACTIONS.find((x) => x.id === id);
  return a ? keysOf(a) : undefined;
};

/** The keys as this platform writes them (⇧→ on a Mac), or null for one that is not a keystroke. */
export function shown(keys: string): string | null {
  try {
    return keymap.label(keys);
  } catch {
    return null;
  }
}

/** Sets an action's keys (empty: back to the default). Says why when they cannot be used. */
export function setKeys(id: string, keys: string): string | null {
  const k = keys.trim().toLowerCase().replace(/\s+/g, '');
  const next = { ...custom() };
  const a = ACTIONS.find((x) => x.id === id)!;
  if (!k || k === a.keys) delete next[id];
  else {
    if (!shown(k)) return tr('shortcut.not_keys', { keys });
    const other = ACTIONS.find((x) => x.id !== id && keysOf(x) === k);
    if (other) return tr('shortcut.taken', { keys: shown(k)!, action: other.label });
    next[id] = k;
  }
  custom.set(next);
  void Storage.setItem('moga.keys', JSON.stringify(next));
  return null;
}

/** Binds every action in the window; bound again when the person changes a key. Not while typing in a field. Space
 * plays as in an editor, also over a button a click focused (a header's menu button, an icon button, the trigger a
 * closed menu gives the focus back to) rather than pressing it again; a button Tab or the arrows focused keeps Space,
 * and every button keeps Return, as its own press ([decision](../docs/decisions/studio.md#space-plays)). */
export function bindShortcuts() {
  effect(() => {
    const once: Record<string, () => void> = {};
    const held: Record<string, () => void> = {};
    const anywhere: Record<string, () => void> = {};
    const over: Record<string, () => void> = {};
    const clicked: Record<string, () => void> = {};
    const through: Record<string, () => void> = {};
    const menu = menuTakesKeys();
    for (const a of ACTIONS) {
      if (menu && MENU_ACTIONS.includes(a.id)) continue;
      const k = keysOf(a);
      // a shortcut the keymap runs was pressed on a keyboard of keys, which keyboard.ts tells the composers
      if (!shown(k)) continue;
      const map = a.over ? over : a.always ? anywhere : a.repeat ? held : a.overClicked ? clicked : a.passThrough ? through : once;
      // two actions on one key (N: the graph's note, the timeline's magnetic main track) each act only where they apply
      const before = map[k];
      map[k] = () => {
        before?.();
        heardKeyboard();
        a.run();
      };
    }
    const off = [
      keymap.bind(once, { when: 'notEditing' }),
      keymap.bind(clicked, { when: 'notEditing', overFocused: 'pointer' }),
      keymap.bind(through, { when: 'notEditing', passThrough: true }),
      keymap.bind(held, { when: 'notEditing', repeat: true }),
      keymap.bind(anywhere, { when: 'always' }),
      keymap.bind(over, { when: 'always', overFocused: true }),
    ];
    return () => off.forEach((f) => f());
  });
}
