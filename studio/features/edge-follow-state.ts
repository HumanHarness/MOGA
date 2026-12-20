// Pure state rules for playhead-follows-edge-trim on the timeline panel (studio/features/timeline-edge-follow.ts):
// default off in both layer and track compositions, single tap of its shortcut toggles the saved setting, and
// press-and-hold (longer than HOLD_MS, or held across any edge drag) temporarily flips the effective state until
// keyup, jumping the playhead to the dragged edge mid-drag and restoring it when released or when the drag ends.
// Kept free of NSH so it is tested directly in Node (test/edge-follow.test.ts).

/** Holding the shortcut at least this long (ms) counts as a temporary hold rather than a tap toggle. */
export const HOLD_MS = 250;

export type EdgeSide = 'head' | 'tail';

export type EdgeFollowDrag = {
  edge: EdgeSide;
  to: number;
  fps: number;
  restoreAt: number;
  previewed: boolean;
};

export type EdgeFollowIO = {
  getSaved: () => boolean;
  setSaved: (on: boolean) => void;
  onHeldChange?: (held: boolean) => void;
  onTapToggle?: (on: boolean) => void;
  readPlayhead: () => number;
  setPlayhead: (t: number) => void;
  now?: () => number;
};

/** The frame shown on the stage for a dragged clip or layer edge: its first frame for a head, its last for a tail. */
export function edgePreviewTime(edge: EdgeSide, to: number, fps: number): number {
  return Math.max(0, edge === 'head' ? to : to - 1 / fps);
}

const KEY_CODES: Record<string, string> = {
  space: 'Space',
  enter: 'Enter',
  escape: 'Escape',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  plus: 'Equal',
  '=': 'Equal',
  minus: 'Minus',
  '-': 'Minus',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  '`': 'Backquote',
};

const KEY_NAMES: Record<string, readonly string[]> = {
  space: [' ', 'space', 'spacebar'],
  enter: ['enter'],
  escape: ['escape', 'esc'],
  tab: ['tab'],
  backspace: ['backspace'],
  delete: ['delete'],
  up: ['arrowup', 'up'],
  down: ['arrowdown', 'down'],
  left: ['arrowleft', 'left'],
  right: ['arrowright', 'right'],
  home: ['home'],
  end: ['end'],
  pageup: ['pageup'],
  pagedown: ['pagedown'],
  plus: ['=', '+'],
  '=': ['=', '+'],
  minus: ['-', '_'],
  '-': ['-', '_'],
  '[': ['[', '{'],
  ']': [']', '}'],
  '\\': ['\\', '|'],
  ';': [';', ':'],
  "'": ["'", '"'],
  ',': [',', '<'],
  '.': ['.', '>'],
  '/': ['/', '?'],
  '`': ['`', '~'],
};

const MOD_KEYS: Record<string, readonly string[]> = {
  shift: ['shift'],
  alt: ['alt', 'option'],
  ctrl: ['control', 'ctrl'],
  cmd: ['meta', 'command', 'super'],
  mod: ['meta', 'command', 'super', 'control', 'ctrl'],
};

const MOD_CODE_PREFIX: Record<string, readonly string[]> = {
  shift: ['Shift'],
  alt: ['Alt'],
  ctrl: ['Control'],
  cmd: ['Meta'],
  mod: ['Meta', 'Control'],
};

/** Whether a keyup event releases the keystroke that began a hold (its base key or any required modifier). */
export function matchesKeystrokeUp(keystroke: string, e: { key?: string; code?: string }): boolean {
  const parts = keystroke.trim().toLowerCase().split('+').filter(Boolean);
  if (!parts.length) return false;
  const base = parts[parts.length - 1]!;
  const mods = parts.slice(0, -1);
  const key = (e.key ?? '').toLowerCase();
  const code = e.code ?? '';

  for (const m of mods) {
    if (MOD_KEYS[m]?.includes(key)) return true;
    if (code && MOD_CODE_PREFIX[m]?.some((p) => code.startsWith(p))) return true;
  }

  if (base.length === 1 && base >= 'a' && base <= 'z') {
    return code === `Key${base.toUpperCase()}` || key === base;
  }
  if (base.length === 1 && base >= '0' && base <= '9') {
    return code === `Digit${base}` || key === base;
  }
  if (/^f([1-9]|1\d|2[0-4])$/.test(base)) {
    return code.toLowerCase() === base || key === base;
  }
  if (code && KEY_CODES[base] && code === KEY_CODES[base]) return true;
  if (KEY_NAMES[base]?.includes(key)) return true;
  return key === base;
}

/** Coordinates saved preference, temporary key hold, tap-vs-hold resolution, and mid-drag playhead preview/restore. */
export function createEdgeFollowController(io: EdgeFollowIO) {
  let held = false;
  let downAt = 0;
  let keystroke = '';
  let draggedWhileHeld = false;
  let drag: EdgeFollowDrag | null = null;
  const clock = () => (io.now ? io.now() : Date.now());

  const effective = () => (held ? !io.getSaved() : io.getSaved());

  const syncDragPlayhead = () => {
    if (!drag) return;
    if (effective()) {
      if (!drag.previewed) {
        drag.restoreAt = io.readPlayhead();
        drag.previewed = true;
      }
      io.setPlayhead(edgePreviewTime(drag.edge, drag.to, drag.fps));
    } else if (drag.previewed) {
      drag.previewed = false;
      io.setPlayhead(drag.restoreAt);
    }
  };

  return {
    held: () => held,
    effective,

    /** Clicking the header button toggles the saved preference directly and clears any stale hold. */
    toggle() {
      const next = !io.getSaved();
      if (held) {
        held = false;
        keystroke = '';
        draggedWhileHeld = false;
        io.onHeldChange?.(false);
      }
      io.setSaved(next);
      syncDragPlayhead();
      return next;
    },

    /** Shortcut key pressed down: immediately flips effective state while held. */
    keyDown(ks: string, now = clock()) {
      // A second non-repeat press while already held means a previous keyup was missed: release cleanly.
      if (held) {
        held = false;
        keystroke = '';
        draggedWhileHeld = false;
        io.onHeldChange?.(false);
        syncDragPlayhead();
        return;
      }
      held = true;
      downAt = now;
      keystroke = ks;
      draggedWhileHeld = drag !== null;
      io.onHeldChange?.(true);
      syncDragPlayhead();
    },

    /** Key released: short tap without dragging toggles saved state; hold or drag reverts to saved state. */
    keyUp(e: { key?: string; code?: string; cancelled?: boolean }, now = clock()): boolean {
      if (!held) return false;
      if (!e.cancelled && keystroke && !matchesKeystrokeUp(keystroke, e)) return false;
      const isTap = !e.cancelled && !draggedWhileHeld && now - downAt < HOLD_MS;
      held = false;
      keystroke = '';
      draggedWhileHeld = false;
      if (isTap) {
        const next = !io.getSaved();
        io.setSaved(next);
        io.onTapToggle?.(next);
      }
      io.onHeldChange?.(false);
      syncDragPlayhead();
      return true;
    },

    /** Window blur / focus loss: release any temporary hold without toggling the saved setting. */
    cancelHold() {
      if (!held) return;
      held = false;
      keystroke = '';
      draggedWhileHeld = false;
      io.onHeldChange?.(false);
      syncDragPlayhead();
    },

    /** An edge trim drag started on a clip or layer grip. */
    startDrag(info: { edge: EdgeSide; to: number; fps: number; restoreAt: number }) {
      drag = { ...info, previewed: false };
      if (held) draggedWhileHeld = true;
    },

    /** The dragged edge moved to `to` seconds on the composition's clock. */
    moveDrag(edge: EdgeSide, to: number, fps: number) {
      if (held) draggedWhileHeld = true;
      if (drag) {
        drag.edge = edge;
        drag.to = to;
        drag.fps = fps;
        if (effective()) {
          if (!drag.previewed) {
            drag.restoreAt = io.readPlayhead();
            drag.previewed = true;
          }
          io.setPlayhead(edgePreviewTime(edge, to, fps));
        }
      } else if (effective()) {
        io.setPlayhead(edgePreviewTime(edge, to, fps));
      }
    },

    /** The edge trim drag finished or was cancelled: restore the playhead only if we moved it to preview the edge. */
    endDrag() {
      if (drag?.previewed) io.setPlayhead(drag.restoreAt);
      drag = null;
    },
  };
}
