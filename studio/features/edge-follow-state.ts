// A quick press toggles the preference. Any overlap with a trim makes it a hold, even before key repeat.
// See formal/edge-follow/EdgeFollow.tla.
const TAP_MS = 250;
type Edge = { edge: 'head' | 'tail'; fps: number };
type Release = { key: string; code: string; cancelled?: boolean };

// The keymap reports the shortcut on press. A release carries a logical key and (usually) a physical code.
// A chord also ends when its modifier comes up, including Command on macOS where the letter's up can be lost.
function releases(keys: string, e: Release) {
  const parts = keys.toLowerCase().split('+');
  const base = parts.pop();
  const key = e.key.toLowerCase();
  const code = e.code.toLowerCase();
  const modifier = key === 'control' ? 'ctrl' : key === 'meta' ? 'cmd' : key;
  if (parts.includes(modifier) || (parts.includes('mod') && (modifier === 'cmd' || modifier === 'ctrl'))) return true;
  const names: Record<string, string> = {
    ' ': 'space',
    arrowup: 'up',
    arrowdown: 'down',
    arrowleft: 'left',
    arrowright: 'right',
    equal: '=',
    minus: '-',
    bracketleft: '[',
    bracketright: ']',
    backslash: '\\',
    semicolon: ';',
    quote: "'",
    comma: ',',
    period: '.',
    slash: '/',
    backquote: '`',
  };
  const wanted = base === 'plus' ? '=' : base === 'minus' ? '-' : base;
  return wanted === (names[key] ?? key) || wanted === (names[code] ?? code.replace(/^(key|digit)/, ''));
}

export function edgeFollowController(io: {
  saved(): boolean;
  save(value: boolean): void;
  held(value: 'key' | 'button' | null): void;
  read(): number;
  seek(time: number): void;
}) {
  let press: { keys: string | null; tapUntil: number } | null = null;
  let drag: { edge: Edge; time?: number; restore?: number; cancel?: () => void } | null = null;

  function sync() {
    if (drag?.time === undefined) return;
    if (io.saved() !== !!press) {
      drag.restore ??= io.read();
      io.seek(drag.time);
    } else if (drag.restore !== undefined) {
      io.seek(drag.restore);
      delete drag.restore;
    }
  }

  function finish(toggle: boolean) {
    press = null;
    io.held(null);
    if (toggle) io.save(!io.saved());
    sync();
  }

  function end(edge?: Edge) {
    if (!drag || (edge && drag.edge !== edge)) return;
    const { restore } = drag;
    drag = null;
    if (restore !== undefined) io.seek(restore);
  }

  function begin(edge: Edge, cancel?: () => void) {
    end();
    if (press) press.tapUntil = 0;
    drag = { edge, cancel };
    return drag;
  }

  function blur() {
    const active = !!drag || !!press;
    drag?.cancel?.();
    end();
    if (press) finish(false);
    return active;
  }

  return {
    begin,
    blur,
    toggle: () => finish(true),
    down(keys: string | null, now: number) {
      if (press) return;
      press = { keys, tapUntil: drag ? 0 : now + TAP_MS };
      io.held(keys ? 'key' : 'button');
      sync();
    },
    buttonUp(now: number) {
      if (press?.keys !== null) return false;
      const tap = now < press.tapUntil;
      finish(false);
      return tap;
    },
    up(e: Release, now: number) {
      if (!press?.keys || (!e.cancelled && !releases(press.keys, e))) return;
      finish(!e.cancelled && now < press.tapUntil);
    },
    draw(edge: Edge, to: number) {
      const current = drag?.edge === edge ? drag : begin(edge);
      current.time = Math.max(0, edge.edge === 'head' ? to : to - 1 / edge.fps);
      sync();
    },
    end,
  };
}
