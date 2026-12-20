// Keyboard shortcuts: one set for the window that has the focus, each one changeable in Settings. Each key applies
// everywhere, on a track composition, on a layer composition or over the graph view (key-presets.ts), and a scope's
// keys come from the preset chosen for it (MOGA's, DaVinci Resolve's, Premiere Pro's or After Effects',
// presets/keys/*.json) with the person's own on top. The preview here is
// for watching and commenting, not for moving things, so the keys play, step, jump, pick a stretch and comment on it
// (an editor's cut, trim and move keys have nothing to do here). Defaults follow common editors: Space plays, the
// arrows step a frame, Shift and an arrow a second, I and O set where a stretch starts and ends, C comments on the frame
// and Shift+C quotes it. The one edit is Delete (Backspace), which takes what is picked out, as its right-click menu
// does, undone by ⌘Z.
import { effect, keymap, signal, Storage } from 'nsh';
import { actionsIn, normal, slot, type Action, type Scope } from './key-presets';
import { custom, keysAt, PRESETS, presetKeysAt, same, scopesNow, scopesOfAction, shown } from './key-store';

export { choosePreset, chosen, custom, keysAt, PRESETS, presetNow, resetScope, shown } from './key-store';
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
import { cameraCuts } from './features/timeline-rows';
import { closePickedGap, toggleMagnetic } from './features/timeline-gaps';
import { moveLayer, moveToPlayhead, splitPicked, trimToPlayhead } from './features/timeline-split';
import { shuttleBack, shuttleForward, shuttleStop } from './features/shuttle';
import { TRACK_ACTIONS } from './track-actions';
import { copyPicked, duplicatePicked, pasteElements } from './features/timeline-paste';
import { groupPicked, ungroupPicked } from './features/timeline-group';
import { finishPen, undoPoint } from './features/pen-tool';
import { cancelGesture } from './features/frame-owner';
import { nextCameraTool, selectTool } from './features/camera-tool';
import { edgePreview, pressEdgeFollow } from './features/timeline-edge-follow';
import { setParamsView, snapping } from './features/params';
import { centrePicked, fitPicked } from './features/transform-box';
import { fitTime, zoomTimeIn, zoomTimeOut } from './features/timeline-view';
import { canvasZoom, spaceOverPreview } from './features/preview-zoom';
import { spaceOverGraph } from './features/graph-select';
import { spaceOverCurve } from './features/curve-tools';
import { columnTabs } from './features/pins';
import { graphHere, toggleCut } from './features/graph-tools';

export type { Action } from './key-presets';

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
    run: () => paletteOpen.set(!paletteOpen()),
  },
  {
    id: 'undo',
    get label() {
      return tr('shortcut.undo');
    },
    run: () => void step('undo'),
  },
  {
    id: 'redo',
    get label() {
      return tr('shortcut.redo');
    },
    run: () => void step('redo'),
  },
  {
    id: 'redo-2',
    get label() {
      return tr('shortcut.redo_2');
    },
    run: () => void step('redo'),
  },
  {
    id: 'play',
    get label() {
      return tr('shortcut.play');
    },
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
    run: () => toFrame(frameNow() - 1),
  },
  {
    id: 'next-frame',
    repeat: true,
    get label() {
      return tr('shortcut.next_frame');
    },
    run: () => toFrame(frameNow() + 1),
  },
  {
    id: 'prev-second',
    repeat: true,
    get label() {
      return tr('shortcut.prev_second');
    },
    run: () => toFrame(frameNow() - fps()),
  },
  {
    id: 'next-second',
    repeat: true,
    get label() {
      return tr('shortcut.next_second');
    },
    run: () => toFrame(frameNow() + fps()),
  },
  {
    id: 'prev-cut',
    get label() {
      return tr('shortcut.prev_cut');
    },
    run: () => seek([...cuts()].reverse().find((t) => t < playhead() - 1e-3) ?? 0),
  },
  {
    id: 'next-cut',
    get label() {
      return tr('shortcut.next_cut');
    },
    run: () => toFrame((cuts().find((t) => t > playhead() + 1e-3) ?? end()) * fps()),
  },
  {
    id: 'start',
    get label() {
      return tr('shortcut.start');
    },
    run: rewind,
  },
  {
    id: 'end',
    get label() {
      return tr('shortcut.end');
    },
    run: () => toFrame(end() * fps()),
  },
  {
    id: 'mark-in',
    get label() {
      return tr('shortcut.mark_in');
    },
    run: () => setEnd('from', playhead()),
  },
  {
    id: 'mark-out',
    get label() {
      return tr('shortcut.mark_out');
    },
    run: () => setEnd('to', playhead()),
  },
  {
    id: 'comment',
    get label() {
      return tr('shortcut.comment');
    },
    // the pick toolbar's 批注: the words on what is picked; nothing picked, what the preview shows, whole, at the playhead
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
    run: () => void (finishPen() || focusSay()),
  },
  {
    id: 'focus',
    get label() {
      return tr('shortcut.focus');
    },
    // over the graph view, F fits what is there into view (graph-tools.ts)
    run: () => (graphHere() ? graphHere()!.fit() : toggleFocus()),
  },
  {
    id: 'graph-layout',
    get label() {
      return tr('graph.layout');
    },
    run: () => graphHere()?.layout(),
  },
  {
    id: 'magnetic',
    get label() {
      return tr('shortcut.magnetic');
    },
    // the magnetic main track of a track composition's timeline (timeline-gaps.ts)
    run: () => toggleMagnetic((on) => setParamsView({ magnetic: on })),
  },
  {
    id: 'graph-note',
    get label() {
      return tr('graph.note_add');
    },
    run: () => graphHere()?.note(),
  },
  {
    id: 'graph-find',
    get label() {
      return tr('graph.find');
    },
    run: () => graphHere()?.find?.(),
  },
  {
    id: 'graph-cut',
    get label() {
      return tr('graph.cut_tool');
    },
    run: () => graphHere() && toggleCut(),
  },
  // J K L: back, stop, forward (shuttle.ts)
  {
    id: 'shuttle-back',
    get label() {
      return tr('shortcut.shuttle_back');
    },
    run: shuttleBack,
  },
  {
    id: 'shuttle-stop',
    get label() {
      return tr('shortcut.shuttle_stop');
    },
    run: shuttleStop,
  },
  {
    id: 'shuttle-forward',
    get label() {
      return tr('shortcut.shuttle_forward');
    },
    run: shuttleForward,
  },
  {
    id: 'hide',
    get label() {
      return tr('shortcut.hide');
    },
    run: toggleHide,
  },
  // the picked elements to the middle of the frame (transform-box.tsx): both ways as After Effects' Center In View, across
  // or down as Figma's align with one element picked
  {
    id: 'centre',
    get label() {
      return tr('shortcut.centre');
    },
    run: () => centrePicked('both'),
  },
  {
    id: 'centre-x',
    get label() {
      return tr('shortcut.centre_x');
    },
    run: () => centrePicked('x'),
  },
  {
    id: 'centre-y',
    get label() {
      return tr('shortcut.centre_y');
    },
    run: () => centrePicked('y'),
  },
  // each picked element sized to the frame and centred, as After Effects' Fit to Comp: stretched to fill it, or its
  // shape kept as wide or as tall as the frame
  {
    id: 'fit-fill',
    get label() {
      return tr('shortcut.fit_fill');
    },
    run: () => fitPicked('fill'),
  },
  {
    id: 'fit-width',
    get label() {
      return tr('shortcut.fit_width');
    },
    run: () => fitPicked('width'),
  },
  {
    id: 'fit-height',
    get label() {
      return tr('shortcut.fit_height');
    },
    run: () => fitPicked('height'),
  },
  {
    id: 'canvas-fit',
    get label() {
      return tr('shortcut.canvas_fit');
    },
    // the preview's canvas (preview-zoom.tsx), as in Figma
    run: () => canvasZoom()?.whole(),
  },
  {
    id: 'canvas-actual',
    get label() {
      return tr('shortcut.canvas_actual');
    },
    run: () => canvasZoom()?.to(1),
  },
  {
    id: 'snap',
    get label() {
      return tr('shortcut.snap');
    },
    // the magnet (the play bar's, the timeline's and the canvas's): drags stop at the playhead, edges, keyframes and whole
    // seconds, and an element moved on the frame at the frame's and the other elements' edges and centres
    run: () => setParamsView({ snap: !snapping() }),
  },
  {
    id: 'edge-follow',
    get label() {
      return tr('timeline.edge_follow');
    },
    run: () => {
      if (free()) pressEdgeFollow();
    },
  },
  // the timeline's time zoom (timeline-view.ts), as the keys of §7.6: = in, - out, \ the whole composition
  {
    id: 'time-zoom-in',
    get label() {
      return tr('shortcut.time_zoom_in');
    },
    run: zoomTimeIn,
  },
  {
    id: 'time-zoom-out',
    get label() {
      return tr('shortcut.time_zoom_out');
    },
    run: zoomTimeOut,
  },
  {
    id: 'time-zoom-fit',
    get label() {
      return tr('shortcut.time_zoom_fit');
    },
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
    run: () => void (undoPoint() || deleteFocusedKey() || deletePickedKeys() || closePickedGap() || deletePicked()),
  },
  {
    id: 'ripple-delete',
    get label() {
      return tr('shortcut.ripple_delete');
    },
    // what is picked leaves the composition and, in a track composition, what comes after closes the gap
    run: () => void (closePickedGap() || deletePicked({ ripple: true })),
  },
  {
    id: 'layer-up',
    get label() {
      return tr('rail.move_up');
    },
    run: () => moveLayer('forward'),
  },
  {
    id: 'layer-down',
    get label() {
      return tr('rail.move_down');
    },
    run: () => moveLayer('backward'),
  },
  {
    id: 'trim-head',
    get label() {
      return tr('shortcut.trim_head');
    },
    // the picked element starts at the playhead (timeline-split.ts), as Alt+[ does in Premiere
    run: () => void trimToPlayhead('head'),
  },
  {
    id: 'trim-tail',
    get label() {
      return tr('shortcut.trim_tail');
    },
    run: () => void trimToPlayhead('tail'),
  },
  {
    id: 'move-head',
    get label() {
      return tr('shortcut.move_head');
    },
    // the picked element moved so it starts at the playhead, its length kept (timeline-split.ts), as [ in After Effects
    run: () => void moveToPlayhead('head'),
  },
  {
    id: 'move-tail',
    get label() {
      return tr('shortcut.move_tail');
    },
    run: () => void moveToPlayhead('tail'),
  },
  ...TRACK_ACTIONS,
  {
    id: 'split',
    get label() {
      return tr('shortcut.split');
    },
    // the picked element cut in two at the playhead (timeline-split.ts), as B does in Premiere and DaVinci
    run: () => void splitPicked(),
  },
  {
    id: 'duplicate',
    get label() {
      return tr('shortcut.duplicate');
    },
    // what is picked, copied right after itself (timeline-paste.ts)
    run: () => void duplicatePicked(),
  },
  {
    id: 'group',
    get label() {
      return tr('shortcut.group');
    },
    // the picked layers in one group layer (timeline-group.tsx)
    run: () => void groupPicked(),
  },
  {
    id: 'ungroup',
    get label() {
      return tr('shortcut.ungroup');
    },
    // the picked layers' group layer taken away, the layers left where they are
    run: () => void ungroupPicked(),
  },
  {
    id: 'copy',
    get label() {
      return tr('shortcut.copy');
    },
    // the picked keyframes, else what is picked, kept for ⌘V (timeline-paste.ts); text selected on the page still copies
    passThrough: true,
    run: () => void copyPicked(),
  },
  {
    id: 'paste-keys',
    get label() {
      return tr('shortcut.paste_keys');
    },
    // the keyframes copied, else the elements copied, at the playhead (held-picked.ts, timeline-paste.ts)
    run: () => void (pasteKeys() || pasteElements()),
  },
  {
    id: 'shape-tool',
    get label() {
      return tr('preview.shape');
    },
    run: () => {
      if (free()) selectTool('shape');
    },
  },
  {
    id: 'pen',
    get label() {
      return tr('preview.pen');
    },
    run: () => {
      if (free()) selectTool('pen');
    },
  },
  {
    id: 'select-tool',
    get label() {
      return tr('preview.camera_select');
    },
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
    run: nextCameraTool,
  },
  {
    id: 'cite',
    get label() {
      return tr('shortcut.cite');
    },
    // the toolbar's 引用: what is picked, else what the preview shows (批注's subject); into the composer, not sent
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
    run: () => composition() && upOneLevel(),
  },
  {
    id: 'clear',
    always: true,
    get label() {
      return tr('shortcut.clear');
    },
    // 批注's toolbar closes first, leaving what is picked as it was
    run: () => {
      // a gesture on the frame (a camera drag or the wheel's dolly, the transform box's drag, a stroke, a marquee) is
      // let go first, writing nothing, then the pick (docs/decisions/timeline.md §7.6; features/frame-gesture.ts)
      if (edgePreview().blur() || cancelGesture()) return;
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
          run: () => zoomAndSay(zoomIn),
        },
        {
          id: 'ui-zoom-out',
          always: true,
          over: true,
          get label() {
            return tr('shortcut.ui_zoom_out');
          },
          run: () => zoomAndSay(zoomOut),
        },
        {
          id: 'ui-zoom-reset',
          always: true,
          over: true,
          get label() {
            return tr('shortcut.ui_zoom_reset');
          },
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
    run: () => settingsOpen.set(!settingsOpen()),
  },
];

const byId = (id: string) => ACTIONS.find((x) => x.id === id);
/** The actions of a scope that exist on this platform, in MOGA's order. */
export const actionsOf = (scope: Scope) => actionsIn(scope, PRESETS.moga!).flatMap((id) => byId(id) ?? []);

/** The keys action `a` is on here: in the first scope that applies here and has it, else its first scope. */
export const keysOf = (a: Action) => {
  const has = scopesOfAction(a.id);
  const s = scopesNow().find((x) => has.includes(x)) ?? has[0];
  return s ? keysAt(s, a.id) : '';
};
/** The keys action `id` is on now (a menu shows them beside what does the same). */
export const keysFor = (id: string) => {
  const a = byId(id);
  return a ? keysOf(a) || undefined : undefined;
};

/** The keys of every action of `scope` now. */
const keysOfScope = (scope: Scope) => actionsOf(scope).map((a): [string, string | null] => [a.id, keysAt(scope, a.id) || null]);

/** Sets action `id`'s keys in `scope` (empty: back to the preset's). Says why when they cannot be used: they are not a
 * keystroke, or another action has them in the same scope, or everywhere (or, for a key everywhere, in any scope). */
export function setKeys(scope: Scope, id: string, keys: string): string | null {
  const k = normal(keys);
  const next = { ...custom() };
  const key = slot(scope, id);
  if (!k || same(k, presetKeysAt(scope, id))) delete next[key];
  else {
    if (!shown(k)) return tr('shortcut.not_keys', { keys });
    const near: Scope[] = scope === 'all' ? ['all', 'tracks', 'layers', 'graph'] : [scope, 'all'];
    for (const s of near) {
      const other = keysOfScope(s).find(([a, j]) => !(s === scope && a === id) && j && same(j, k));
      if (other) return tr('shortcut.taken', { keys: shown(k)!, action: byId(other[0])!.label });
    }
    next[key] = k;
  }
  custom.set(next);
  void Storage.setItem('moga.keys', JSON.stringify(next));
  return null;
}

/** Where a key action `id` has everywhere does something else instead (a preset took it there, Preset.over): the scope and
 * that action, for Settings to say so. */
export function takenFrom(id: string): { scope: Scope; action: Action } | null {
  const k = keysAt('all', id);
  if (!k) return null;
  for (const scope of ['tracks', 'layers', 'graph'] as const) {
    const hit = keysOfScope(scope).find(([, j]) => j && same(j, k));
    if (hit) return { scope, action: byId(hit[0])! };
  }
  return null;
}

/** Binds every action in the window; bound again when the person changes a key or a preset. Not while typing in a
 * field. One key may do one thing in each scope: when it is pressed, the first scope that applies here and binds it
 * decides (key-presets.ts scopesHere). Space plays as in an editor, also over a button a click focused (a header's menu
 * button, an icon button, the trigger a closed menu gives the focus back to) rather than pressing it again; a button
 * Tab or the arrows focused keeps Space, and every button keeps Return, as its own press
 * ([decision](../docs/decisions/studio.md#space-plays)). */
export function bindShortcuts() {
  effect(() => {
    const maps = { once: {}, held: {}, anywhere: {}, over: {}, clicked: {}, through: {} } as Record<string, Record<string, () => void>>;
    const menu = menuTakesKeys();
    /** Each keystroke's actions by scope, to pick the one that wins where the key is pressed. */
    const on = new Map<string, { keys: string; first: Action; by: Map<Scope, Action> }>();
    for (const scope of ['graph', 'tracks', 'layers', 'all'] as const)
      for (const a of actionsOf(scope)) {
        if (menu && MENU_ACTIONS.includes(a.id)) continue;
        const k = keysAt(scope, a.id);
        const label = shown(k);
        if (!label) continue;
        const e = on.get(label) ?? { keys: k, first: a, by: new Map<Scope, Action>() };
        on.set(label, e);
        if (!e.by.has(scope)) e.by.set(scope, a);
      }
    // one binding per keystroke, in the map of its first action (the graph's, then a composition's, then everywhere's)
    for (const { keys, first: f, by } of on.values()) {
      const map = maps[f.over ? 'over' : f.always ? 'anywhere' : f.repeat ? 'held' : f.overClicked ? 'clicked' : f.passThrough ? 'through' : 'once']!;
      map[keys] = () => {
        const s = scopesNow().find((x) => by.has(x));
        if (!s) return;
        // a shortcut the keymap runs was pressed on a keyboard of keys, which keyboard.ts tells the composers
        heardKeyboard();
        by.get(s)!.run();
      };
    }
    const off = [
      keymap.bind(maps.once!, { when: 'notEditing' }),
      keymap.bind(maps.clicked!, { when: 'notEditing', overFocused: 'pointer' }),
      keymap.bind(maps.through!, { when: 'notEditing', passThrough: true }),
      keymap.bind(maps.held!, { when: 'notEditing', repeat: true }),
      keymap.bind(maps.anywhere!, { when: 'always' }),
      keymap.bind(maps.over!, { when: 'always', overFocused: true }),
    ];
    return () => off.forEach((f) => f());
  });
}
