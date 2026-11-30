// The app's state: signals read by the panes, and the functions that change them (through operations).
import { batch, setColorScheme, signal } from 'nsh';
import {
  op,
  type Chat,
  type ChatSummary,
  type Engine,
  type Example,
  type Info,
  type Lint,
  type Note,
  type Quote,
  type Ref,
  type Region,
  type Scope,
  type Skill,
  type Template,
  type Timeline,
} from './api';

export const fmt = (t: number, fps = 30) => `${t.toFixed(2)} s · f${Math.round(t * fps)}`;

// ---- the project and the composition on screen
export const info = signal<Info | null>(null);
export const composition = signal('');
export const timeline = signal<Timeline | null>(null);
export const examples = signal<Example[]>([]);
export const templates = signal<Template[]>([]);
export const lint = signal<Lint | null>(null);
export const error = signal('');
export const mode = signal<'light' | 'dark'>('light');

export function setMode(m: 'light' | 'dark') {
  mode.set(m);
  setColorScheme(m);
}

export async function loadProject() {
  try {
    const i = await op<Info>('info');
    batch(() => {
      info.set(i);
      error.set('');
      if (!composition() && i.compositions[0]) composition.set(i.compositions[0].name);
    });
    await refresh();
  } catch (e) {
    error.set((e as Error).message);
  }
}
export async function refresh() {
  const c = composition();
  if (!c) return;
  const [tl, ex, tp] = await Promise.all([op<Timeline>('timeline', { composition: c }), op<Example[]>('list_examples', {}), op<Template[]>('list_templates')]);
  batch(() => {
    timeline.set(tl);
    examples.set(ex);
    templates.set(tp);
  });
  op<Lint>('lint', { composition: c, render: false }).then(lint.set, () => lint.set(null));
}
export function openComposition(name: string) {
  composition.set(name);
  playhead.set(0);
  selection.set(null);
  void refresh();
}

// ---- time
export const playhead = signal(0);
export const playing = signal(false);

// ---- what a person points at: a selection on the timeline, or a circled region of a frame
export type Selection = {
  scope: Scope;
  label: string;
  scene?: string;
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: Region;
  layers?: string[];
  /** Where a picked component is drawn, in composition pixels: the outline on the preview. */
  box?: Region;
};
export const selection = signal<Selection | null>(null);
export const circling = signal(false);

export async function markExample(s: Selection, verdict: 'good' | 'bad', note: string) {
  const { label: _l, box: _b, ...where } = s;
  const e = await op<Example>('mark_example', { composition: composition(), ...where, verdict, note });
  await refresh();
  return e;
}

/** A comment on a moment, or on a stretch from t to `to`, optionally about one layer. */
export async function addNote(at: { t: number; to?: number; scene?: string; layer?: string }, text: string) {
  const n = await op<Note>('add_note', {
    composition: composition(),
    t: +at.t.toFixed(3),
    ...(at.to !== undefined ? { to: +at.to.toFixed(3) } : {}),
    ...(at.scene ? { scene: at.scene } : {}),
    ...(at.layer ? { layer: at.layer } : {}),
    text,
  });
  await refresh();
  return n;
}
export async function resolveNote(id: string) {
  await op('resolve_note', { composition: composition(), id });
  await refresh();
}

// ---- conversations
export const tab = signal<'chat' | 'assets'>('chat');
export const engines = signal<Engine[]>([]);
export const skills = signal<Skill[]>([]);
export const chats = signal<ChatSummary[]>([]);
export const chat = signal<Chat | null>(null);
export const draftQuotes = signal<Quote[]>([]);
export const draftRefs = signal<Ref[]>([]);

export async function loadChats() {
  const [e, s, c] = await Promise.all([op<Engine[]>('list_engines'), op<Skill[]>('list_skills'), op<ChatSummary[]>('list_chats')]);
  batch(() => {
    engines.set(e);
    skills.set(s);
    chats.set(c);
  });
  if (!chat() && c[0]) await openChat(c[0].id);
}
export async function openChat(id: string) {
  chat.set(await op<Chat>('get_chat', { id }));
}
export async function newChat(engine: Engine['id']) {
  const c = await op<Chat>('new_chat', { engine, composition: composition() });
  chat.set(c);
  chats.set(await op<ChatSummary[]>('list_chats'));
}
/** Quote something into the composer and bring the conversation forward. */
export function quote(q: Quote) {
  draftQuotes.update((all) => [...all.filter((x) => JSON.stringify(x) !== JSON.stringify(q)), q]);
  tab.set('chat');
}
export function mention(r: Ref) {
  draftRefs.update((all) => [...all.filter((x) => !(x.kind === r.kind && x.id === r.id && x.scene === r.scene)), r]);
}

export async function send(text: string, skill?: string) {
  let c = chat();
  if (!c) {
    const ready = engines().find((e) => e.ok);
    if (!ready) throw new Error('没有可用的 agent：登录 Claude Code 或 Codex，或者设置 OPENCODE_GO_API_KEY');
    await newChat(ready.id);
    c = chat()!;
  }
  const quotes = draftQuotes();
  const refs = draftRefs();
  batch(() => {
    draftQuotes.set([]);
    draftRefs.set([]);
  });
  await op('chat_send', {
    chat: c.id,
    text,
    ...(skill ? { skill } : {}),
    ...(quotes.length ? { quotes } : {}),
    ...(refs.length ? { refs } : {}),
    background: true,
  });
  await openChat(c.id);
  follow(c.id);
}
// the reply fills in on the server: read it until it is done
function follow(id: string) {
  const tick = async () => {
    if (chat()?.id !== id) return;
    const c = await op<Chat>('get_chat', { id });
    chat.set(c);
    if (c.messages.at(-1)?.status === 'running') setTimeout(tick, 700);
    else {
      chats.set(await op<ChatSummary[]>('list_chats'));
      await refresh();
    }
  };
  setTimeout(tick, 500);
}
export async function stop() {
  const c = chat();
  if (c) await op('stop_chat', { id: c.id });
}
