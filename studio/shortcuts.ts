// Keyboard shortcuts: one set for the window that has the focus, each one changeable in Settings. The timeline here is
// for watching and commenting, not for moving things, so the keys play, step, jump, pick a stretch and comment on it
// (an editor's cut, trim and move keys have nothing to do here). Defaults follow common editors: Space plays, the
// arrows step a frame, Shift and an arrow a second, I and O set where a stretch starts and ends, M comments.
import { effect, keymap, signal, Storage } from 'nsh';
import { composition, loadProject, playhead, playing, selection, tell, timeline } from './store';
import { op } from './api';
import { OP } from './features/history';
import { pickFrame, seek, setEnd, writing } from './features/feedback';
import { zoom, zoomTo } from './features/timeline';

/** `repeat`: a held key keeps doing it (stepping), else once per press. `always`: in a text field too (Escape). */
export type Action = { id: string; label: string; keys: string; run: () => void; repeat?: boolean; always?: boolean };

const fps = () => timeline()?.fps ?? 30;
const end = () => timeline()?.duration ?? 0;
/** Moves the playhead to a frame, kept inside the film. */
const toFrame = (f: number) => seek(Math.max(0, Math.min(Math.round(f), Math.max(0, Math.round(end() * fps()) - 1))) / fps());
const frameNow = () => Math.round(playhead() * fps());
/** Scene starts (and the end), for jumping cut to cut. */
const cuts = () => [...new Set([...(timeline()?.scenes ?? []).map((s) => s.start), end()])].sort((a, b) => a - b);

/** Undo or redo the last change to the project, a person's or an agent's, and say which. */
async function step(name: 'undo' | 'redo') {
  try {
    const r = await op<{ message: string }>(name, {});
    await loadProject();
    // "撤回：set_format teaser" in words: 撤回：改画幅帧率 teaser
    tell(r.message.replace(/^(撤回|重做)：([a-z_]+)/, (_m, verb: string, o: string) => `${verb}：${OP[o] ?? o}`));
  } catch (e) {
    tell(/nothing to/.test(String(e)) ? (name === 'undo' ? '没有可以撤回的了' : '没有可以重做的了') : String(e));
  }
}

export const ACTIONS: Action[] = [
  { id: 'undo', label: '撤回', keys: 'mod+z', run: () => void step('undo') },
  { id: 'redo', label: '重做', keys: 'mod+shift+z', run: () => void step('redo') },
  { id: 'redo-2', label: '重做（另一个键）', keys: 'mod+y', run: () => void step('redo') },
  { id: 'play', label: '播放 / 暂停', keys: 'space', run: () => playing.set(!playing()) },
  { id: 'prev-frame', repeat: true, label: '上一帧', keys: 'left', run: () => toFrame(frameNow() - 1) },
  { id: 'next-frame', repeat: true, label: '下一帧', keys: 'right', run: () => toFrame(frameNow() + 1) },
  { id: 'prev-second', repeat: true, label: '后退一秒', keys: 'shift+left', run: () => toFrame(frameNow() - fps()) },
  { id: 'next-second', repeat: true, label: '前进一秒', keys: 'shift+right', run: () => toFrame(frameNow() + fps()) },
  { id: 'prev-cut', label: '上一个场景', keys: 'up', run: () => seek([...cuts()].reverse().find((t) => t < playhead() - 1e-3) ?? 0) },
  { id: 'next-cut', label: '下一个场景', keys: 'down', run: () => toFrame((cuts().find((t) => t > playhead() + 1e-3) ?? end()) * fps()) },
  { id: 'start', label: '回到开头', keys: 'home', run: () => seek(0) },
  { id: 'end', label: '跳到结尾', keys: 'end', run: () => toFrame(end() * fps()) },
  { id: 'mark-in', label: '这里作为起点', keys: 'i', run: () => setEnd('from', playhead()) },
  { id: 'mark-out', label: '这里作为终点', keys: 'o', run: () => setEnd('to', playhead()) },
  {
    id: 'comment',
    label: '批注这一帧（或选中的）',
    keys: 'm',
    run: () => {
      if (!composition()) return;
      if (!selection()) pickFrame();
      writing.set('note');
    },
  },
  {
    id: 'clear',
    always: true,
    label: '取消选中',
    keys: 'escape',
    run: () => {
      selection.set(null);
      writing.set(null);
    },
  },
  { id: 'zoom-in', label: '时间线放大', keys: 'mod+plus', run: () => zoomTo(zoom() * 1.5) },
  { id: 'zoom-out', label: '时间线缩小', keys: 'mod+minus', run: () => zoomTo(zoom() / 1.5) },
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
    if (!shown(k)) return `${keys} 不是一个按键组合，例如 space、shift+right、mod+k`;
    const other = ACTIONS.find((x) => x.id !== id && keysOf(x) === k);
    if (other) return `${shown(k)} 已经用于「${other.label}」`;
    next[id] = k;
  }
  custom.set(next);
  void Storage.setItem('moga.keys', JSON.stringify(next));
  return null;
}

/** Binds every action in the window; bound again when the person changes a key. Not while typing in a field. */
export function bindShortcuts() {
  effect(() => {
    const once: Record<string, () => void> = {};
    const held: Record<string, () => void> = {};
    const anywhere: Record<string, () => void> = {};
    for (const a of ACTIONS) {
      const k = keysOf(a);
      if (shown(k)) (a.always ? anywhere : a.repeat ? held : once)[k] = a.run;
    }
    const off = [keymap.bind(once, { when: 'notEditing' }), keymap.bind(held, { when: 'notEditing', repeat: true }), keymap.bind(anywhere, { when: 'always' })];
    return () => off.forEach((f) => f());
  });
}
