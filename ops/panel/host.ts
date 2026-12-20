// A panel of an extension, open in the Studio (docs/decisions/tool-panels.md). The host holds everything that outlives the
// panel's code: what the person selected and bound, the take and its clock, the fingerprint of the file it started from,
// the lease, and which guest runs. The guest (guest.ts) is handed a small snapshot and answers with a description and
// what it asks to do; the host reads that (core/panel-view.ts), clamps it and does it.
//
// One event at a time: each waits for the one before. A gesture is ready → holding → writing → ready, and every way out but
// commit (cancel, another selection, the end of the lease, code that failed) leaves no edit (formal/extension/Panel.tla).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { errorCode } from '../../core/error-code.ts';
import { readManifest, MANIFEST_FILE } from '../../core/extension-manifest.ts';
import { log } from '../../core/log.ts';
import { machine } from '../../core/machine.ts';
import { bindPanel, within, type Bound, type Pick } from '../../core/panel-binding.ts';
import type { Snapshot } from '../../core/panel-guest.ts';
import type { PanelEvent, PanelNotice, PanelReply, PanelShown } from '../../core/panel-rpc.ts';
import { beginPanelTake, channelOf, literal, takeInput, takeValues, type InputSample, type PanelTake } from '../../core/panel-take.ts';
import { controlsOf, type PanelAnswer, type PanelNode } from '../../core/panel-view.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { openLease } from '../extension-access.ts';
import type { Lease } from '../extension-lease.ts';
import { filesHash, installedFiles, installExtension, projectKey, readFolder, standing } from '../extensions.ts';
import { runAsExtension } from '../operation.ts';
import { compileTsx } from '../tsx-compile.ts';
import { prepareTsxAttrs } from '../tsx-nodes.ts';
import { buildPanel } from './build.ts';
import { Guest, GuestError } from './guest.ts';
import { forgetTake, hasTake, keepTake, keptTake, type TakeAt } from './takes.ts';

type State = PanelShown['state'];
/** Where an open panel may go from each state. */
export const PANEL: Record<State, State[]> = {
  ready: ['holding', 'writing', 'stopped'],
  holding: ['ready', 'writing', 'stopped'],
  // a write let through is finished before anything else is done
  writing: ['ready', 'stopped'],
  stopped: [],
};
const table = machine('extension panel', PANEL);

/** Gestures in a row the code may fail before it is stopped. */
const STRIKES = 3;
/** A save is several writes: the folder is read once they are over. */
const SAVE_MS = 120;

/** Heard when a panel changed by itself (a saved file, access taken away), for the Studios on that project. */
export const onPanelChanged = new Set<(dir: string, shown: PanelShown) => void>();

const open = new Map<string, Panel>();
export const openPanels = () => [...open.values()];
export function panelOf(session: string, ctx: Context): Panel {
  const p = open.get(session);
  if (!p || p.dir !== ctx.project.dir) throw new Error('This panel is closed. Open it again.');
  return p;
}

export async function openPanel(ctx: Context, extension: string, panel: string, theme: Snapshot['theme']): Promise<PanelShown> {
  // one of each in a project: a window that reopens it takes over
  for (const p of open.values()) if (p.dir === ctx.project.dir && p.extension === extension && p.panel === panel) p.close();
  const p = new Panel(ctx, extension, panel, theme);
  open.set(p.session, p);
  try {
    await p.start();
  } catch (e) {
    p.close();
    throw e;
  }
  return p.shown();
}

class Panel {
  readonly session = crypto.randomUUID();
  readonly extension: string;
  readonly panel: string;
  readonly dir: string;
  readonly #project: string;
  #ctx: Context;
  #lease!: Lease;
  #guest!: Guest;
  #title = '';
  #version = '';
  #answer: PanelAnswer | null = null;
  #state: State = 'ready';
  #seq = 0;
  #notice: PanelNotice | null = null;
  #strikes = 0;
  /** What the person selected and picked, kept through every replacement of the code. */
  #ask: { path: string; element: string } | null = null;
  #picks: Record<string, Pick> = {};
  #read: { tree: TsxTree; fingerprint: string } | null = null;
  #bound: Bound | null = null;
  #theme: Snapshot['theme'];
  #t = 0;
  #take: PanelTake | null = null;
  #preview: Record<string, number> | null = null;
  #wrote = false;
  #turn: Promise<unknown> = Promise.resolve();
  #watch: fs.FSWatcher | undefined;
  #saving: NodeJS.Timeout | undefined;
  /** A version of the code that loaded, waiting for the gesture to end. */
  #next: { hash: string; guest: Guest; answer: PanelAnswer } | null = null;

  constructor(ctx: Context, extension: string, panel: string, theme: Snapshot['theme']) {
    // the request that opened it is over: its signal says nothing about the events to come
    const { signal: _, ...lasting } = ctx;
    this.#ctx = lasting;
    this.extension = extension;
    this.panel = panel;
    this.dir = ctx.project.dir;
    this.#project = projectKey(this.dir);
    this.#theme = theme;
  }

  // ---------------------------------------------------------------- what is shown

  shown(): PanelShown {
    const b = this.#bound;
    return {
      session: this.session,
      extension: this.extension,
      panel: this.panel,
      title: this.#title,
      version: this.#version,
      seq: this.#seq,
      state: this.#state,
      view: this.#answer?.view ?? null,
      bound: b && { element: b.element, params: b.params, attrs: b.attrs, ready: !!b.tracks },
      usesPlayhead: !!this.#answer?.uses.playhead,
      take: !!b?.tracks && hasTake(this.#takeAt(b)),
      notice: this.#notice,
    };
  }
  #tell() {
    this.#seq++;
    for (const f of onPanelChanged) f(this.dir, this.shown());
  }
  #go(to: State) {
    table.move(this.#state, to, this.extension);
    this.#state = to;
  }
  #takeAt = (b: Bound): TakeAt => ({ extension: this.extension, project: this.#project, panel: this.panel, path: b.path, element: b.element });

  #snapshot(): Snapshot {
    const b = this.#bound;
    const tracks = Object.entries(b?.tracks ?? {});
    return {
      target: {
        ready: tracks.length > 0,
        values: Object.fromEntries(tracks.map(([k, t]) => [k, t.base])),
        last: this.#preview ?? {},
        range: Object.fromEntries(Object.entries(b?.params ?? {}).map(([k, p]) => [k, { min: p.min, max: p.max }])),
      },
      selection: b && { element: b.element.split('/').at(-1)!, tag: b.tag, width: b.width, height: b.height, duration: b.duration },
      playhead: { composition: this.#t, element: this.#t - (b?.start ?? 0) },
      theme: this.#theme,
    };
  }

  // ---------------------------------------------------------------- opening, replacing, closing

  /** One thing at a time, in the order asked. */
  #inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.#turn.then(run);
    this.#turn = mine.catch(() => {});
    return mine;
  }

  start = () =>
    this.#inTurn(async () => {
      await this.#adopt();
      this.#follow();
    });

  /** Takes the version the person's grant covers now: a lease of its own, and its code running. */
  async #adopt() {
    const lease = openLease(this.extension, this.dir);
    const version = standing(this.extension, this.#project)?.runs;
    const entry = version?.manifest.contributes.panels.find((p) => p.id === this.panel);
    if (!version || version.hash !== lease.hash || !entry) {
      lease.end();
      throw new Error(`${this.extension} has no panel "${this.panel}"`);
    }
    let next = this.#next?.hash === lease.hash ? this.#next : null;
    if (!next) {
      this.#drop();
      const guest = new Guest();
      try {
        next = { hash: lease.hash, guest, answer: await guest.load(await buildPanel(installedFiles(lease.hash), entry.entry), this.#snapshot()) };
      } catch (e) {
        guest.end();
        lease.end();
        throw e;
      }
    }
    this.#next = null;
    // the old one is over before the new one hears anything
    this.#guest?.end();
    this.#lease?.end();
    this.#lease = lease;
    this.#guest = next.guest;
    this.#title = entry.title;
    this.#version = version.manifest.version;
    this.#answer = next.answer;
    this.#strikes = 0;
    this.#notice = standing(this.extension, this.#project)?.latest.hash === lease.hash ? null : { code: 'waiting' };
    lease.signal.addEventListener('abort', () => this.#ended(lease), { once: true });
    this.#bind();
    await this.#draw();
  }
  #drop() {
    this.#next?.guest.end();
    this.#next = null;
  }

  /** The lease ended: an update the grant covers goes on with the new version; anything else stops the panel. */
  #ended(lease: Lease) {
    if (lease !== this.#lease || this.#state === 'stopped' || !open.has(this.session)) return;
    const held = this.#take !== null;
    this.#release();
    void this.#inTurn(async () => {
      if (lease !== this.#lease || this.#state === 'stopped') return;
      if (held) await this.#tellCancelled();
      try {
        await this.#adopt();
      } catch (e) {
        this.#stop(e instanceof GuestError || !errorCode(e) ? { code: 'failed', detail: (e as Error).message } : { code: 'stopped' });
      }
      this.#tell();
    });
  }
  #stop(notice: PanelNotice) {
    this.#release();
    if (this.#state !== 'stopped') this.#go('stopped');
    this.#notice = notice;
    this.#answer = null;
    this.#drop();
    this.#guest?.end();
    this.#lease?.end();
    this.#unfollow();
  }
  close() {
    open.delete(this.session);
    if (this.#state !== 'stopped') this.#stop({ code: 'stopped' });
  }

  /** The folder it was installed from, while it is open: a file saved there is tried beside the running code, and takes
   * over once it loaded and described itself. Nothing is installed that did not. */
  #follow() {
    const source = standing(this.extension, this.#project)?.installed.source;
    if (!source || !fs.existsSync(source)) return;
    this.#watch = fs.watch(source, { recursive: true }, () => {
      clearTimeout(this.#saving);
      this.#saving = setTimeout(() => void this.#inTurn(() => this.#saved(source)), SAVE_MS);
    });
    this.#watch.on('error', () => this.#unfollow());
  }
  #unfollow() {
    clearTimeout(this.#saving);
    this.#watch?.close();
    this.#watch = undefined;
  }
  async #saved(source: string) {
    if (this.#state === 'stopped') return;
    const guest = { it: undefined as Guest | undefined };
    try {
      const files = readFolder(source);
      const hash = filesHash(files);
      if (hash === this.#lease.hash) {
        // back to what runs: what was said of the file in between is over
        this.#drop();
        if (this.#notice?.code === 'broken') {
          this.#notice = null;
          this.#tell();
        }
        return;
      }
      if (hash === this.#next?.hash) return;
      this.#drop();
      const manifest = readManifest(files.get(MANIFEST_FILE)?.toString('utf8') ?? '');
      const entry = manifest.contributes.panels.find((p) => p.id === this.panel);
      if (manifest.id !== this.extension || !entry) throw new Error(`${MANIFEST_FILE} no longer has the panel "${this.panel}" of ${this.extension}`);
      const code = await buildPanel(files, entry.entry);
      guest.it = new Guest();
      this.#next = { hash, guest: guest.it, answer: await guest.it.load(code, this.#snapshot()) };
    } catch (e) {
      guest.it?.end();
      this.#notice = { code: 'broken', detail: (e as Error).message.slice(0, 300) };
      this.#tell();
      return;
    }
    if (this.#state === 'ready') this.#install();
  }
  /** Between gestures only. Installing ends the lease, and #ended then adopts the version that loaded. */
  #install() {
    const source = standing(this.extension, this.#project)?.installed.source;
    if (!this.#next || !source) return;
    try {
      const before = this.#lease;
      installExtension(source, this.dir);
      // an update that asks for other operations: the accepted version goes on, and the person is told
      if (!before.signal.aborted) {
        this.#drop();
        this.#notice = { code: 'waiting' };
        this.#tell();
      }
    } catch (e) {
      this.#drop();
      this.#notice = { code: 'broken', detail: (e as Error).message.slice(0, 300) };
      this.#tell();
    }
  }

  // ---------------------------------------------------------------- the selection

  async #reread() {
    this.#read = null;
    if (this.#ask) {
      try {
        const r = (await runAsExtension(this.#lease, 'read_tsx', { path: this.#ask.path }, this.#ctx)) as { tree: TsxTree; fingerprint: string };
        this.#read = { tree: r.tree, fingerprint: r.fingerprint };
      } catch (e) {
        this.#refused(e);
      }
    }
    this.#bind();
  }
  /** A file of the project changed. Under the hand nothing moves: the edit it ends in is held to the file it began with. */
  heard(file: string) {
    if (file !== this.#ask?.path || this.#state !== 'ready') return;
    void this.#inTurn(async () => {
      const before = this.#read?.fingerprint;
      if (this.#state !== 'ready') return;
      await this.#fresh();
      if (this.#read?.fingerprint !== before) this.#tell();
    });
  }
  /** The file as it is when the hand goes down: what others changed since it was selected is not a conflict. */
  async #fresh() {
    const before = this.#read?.fingerprint;
    await this.#reread();
    if (this.#read?.fingerprint !== before) await this.#draw();
  }
  #bind() {
    const needs = this.#answer?.needs ?? {};
    this.#bound = this.#ask && this.#read ? bindPanel(this.#ask.path, this.#read.tree, this.#ask.element, needs, this.#picks) : null;
    const tracks = this.#bound?.tracks;
    this.#lease.reach = tracks ? { path: this.#bound!.path, element: this.#bound!.element, attrs: Object.values(tracks).map((t) => t.attr) } : null;
  }
  #refused(e: unknown) {
    const code = errorCode(e)?.code;
    // ended by another process, or between two calls: the lease itself says so, and #ended goes on from there
    if (code === 'extension/stale') return this.#lease.end();
    log('warn', 'extension.panel', { ok: false, data: { extension: this.extension, code: code ?? 'failed' } });
    this.#notice = { code: 'refused', detail: (e as Error).message.slice(0, 300) };
  }

  // ---------------------------------------------------------------- events

  event(ctx: Context, e: PanelEvent): Promise<PanelReply> {
    return this.#inTurn(async () => {
      const { signal: _, ...lasting } = ctx;
      this.#ctx = lasting;
      this.#wrote = false;
      if (this.#state !== 'stopped') {
        await this.#handle(e);
        if (this.#state === 'ready' && this.#next) this.#install();
      }
      this.#seq++;
      return { shown: this.shown(), preview: this.#tuned(), wrote: this.#wrote };
    });
  }
  #tuned() {
    const tracks = this.#bound?.tracks;
    if (!this.#preview || !tracks) return null;
    const entries = Object.entries(this.#preview).map(([k, v]) => [tracks[k]!.attr, v]);
    return { [Object.values(tracks)[0]!.tune]: Object.fromEntries(entries) };
  }

  async #handle(e: PanelEvent): Promise<void> {
    switch (e.kind) {
      case 'bind': {
        const same = e.path === (this.#ask?.path ?? null) && e.element === (this.#ask?.element ?? null);
        await this.#cancel();
        if (this.#notice?.code !== 'broken' && this.#notice?.code !== 'waiting') this.#notice = null;
        this.#ask = e.path !== null && e.element !== null ? { path: e.path, element: e.element } : null;
        if (e.picks || !same) this.#picks = e.picks ?? {};
        await this.#reread();
        return this.#draw();
      }
      case 'theme':
        this.#theme = e.theme;
        return this.#draw();
      case 'playhead':
        this.#t = e.t;
        return this.#answer?.uses.playhead ? this.#draw() : undefined;
      case 'forget':
        if (this.#bound) forgetTake(this.#takeAt(this.#bound));
        return;
      case 'remap':
        return this.#remap();
      case 'cancel':
        return this.#cancel();
      case 'press': {
        if (!this.#control(e.control, 'button')) return;
        await this.#fresh();
        const c = this.#control(e.control, 'button');
        return c ? this.#call(c.id, 'onPress', null) : undefined;
      }
      case 'input':
        return this.#input(e);
      case 'end':
        if (this.#state !== 'holding' || this.#take?.control !== e.control) return;
        await this.#call(e.control, 'onEnd', null);
        return;
    }
  }
  #control(id: string, ...types: PanelNode['type'][]) {
    const c = this.#answer && controlsOf(this.#answer.view).find((x) => 'id' in x && x.id === id);
    return c && 'id' in c && types.includes(c.type) && !c.disabled ? c : null;
  }

  async #input(e: Extract<PanelEvent, { kind: 'input' }>) {
    const c = this.#control(e.control, 'pad', 'slider');
    if (!c) return;
    if (e.first) {
      await this.#cancel();
      await this.#fresh();
      const b = this.#bound;
      if (!b?.tracks || this.#state !== 'ready') return;
      this.#notice = this.#notice?.code === 'broken' || this.#notice?.code === 'waiting' ? this.#notice : null;
      this.#take = beginPanelTake(c.id, Object.fromEntries(Object.entries(b.tracks).map(([k, t]) => [k, t.base])), b.recordMs);
      this.#go('holding');
    }
    const take = this.#take;
    if (!take || take.control !== c.id) return;
    const first = take.input.length === 0;
    const samples =
      c.type === 'slider' ? [{ ms: e.ms ?? 0, x: ((e.value ?? c.value) - c.min) / (c.max - c.min), y: 0.5, shift: false, alt: false }] : (e.samples ?? []);
    const s = takeInput(take, samples);
    if (s) await this.#feed(c, s, first);
  }
  #feed(c: Extract<PanelNode, { id: string }>, s: InputSample, first: boolean) {
    const event = c.type === 'slider' ? { value: Math.min(c.max, Math.max(c.min, c.min + s.x * (c.max - c.min))), ms: s.ms, first } : { ...s, first };
    return this.#call(c.id, 'onInput', event);
  }

  /** The take kept for this element, through the panel's code as it is now, in one edit. */
  async #remap() {
    await this.#cancel();
    await this.#fresh();
    const b = this.#bound;
    const kept = b?.tracks && keptTake(this.#takeAt(b));
    if (!b?.tracks || !kept || this.#state !== 'ready' || !this.#answer) return;
    const pads = controlsOf(this.#answer.view).filter((c): c is Extract<PanelNode, { id: string }> => c.type === 'pad' || c.type === 'slider');
    const c = pads.find((p) => p.id === kept.control) ?? pads[0];
    if (!c) return;
    const take = beginPanelTake(c.id, Object.fromEntries(Object.entries(b.tracks).map(([k, t]) => [k, t.base])), b.recordMs);
    this.#take = take;
    this.#go('holding');
    for (const s of kept.input) {
      const first = take.input.length === 0;
      if (takeInput(take, [s])) await this.#feed(c, s, first);
      if (this.#take !== take) return;
    }
    await this.#call(c.id, 'onEnd', null);
    if (this.#take === take) await this.#cancel();
  }

  // ---------------------------------------------------------------- what the code is asked and asks for

  async #draw() {
    if (this.#state === 'stopped') return;
    try {
      this.#took(await this.#guest.render(this.#snapshot()));
    } catch (e) {
      await this.#failed(e);
    }
  }
  /** A new description; the parameters it names may be others. */
  #took(a: PanelAnswer) {
    const other = JSON.stringify(a.needs) !== JSON.stringify(this.#answer?.needs);
    this.#answer = a;
    if (other) this.#bind();
  }
  async #call(id: string, name: string, event: object | null) {
    let a: PanelAnswer;
    const take = this.#take;
    try {
      a = await this.#guest.call(this.#snapshot(), id, name, event);
      // the lease ended while the code ran: what it asked for is nobody's
      if (take !== this.#take || this.#lease.signal.aborted) return;
      this.#took(a);
      if (name === 'onEnd' || name === 'onPress') this.#strikes = 0;
      for (const act of a.acts) {
        if (act.do === 'preview') this.#previewed(act.values);
        else if (act.do === 'cancel') await this.#cancel(false);
        else if (act.do === 'commit') await this.#commit();
        else await this.#set(act.values);
      }
    } catch (e) {
      return this.#failed(e);
    }
    // the dot and the figures follow what was just shown
    if (a.acts.length && name !== 'onCancel') await this.#draw();
  }
  #previewed(values: Record<string, number>) {
    const tracks = this.#bound?.tracks;
    if (!this.#take || !tracks) return;
    const v = Object.fromEntries(Object.entries(values).flatMap(([k, n]) => (tracks[k] ? [[k, within(tracks[k], n)]] : [])));
    this.#preview = { ...this.#preview, ...v };
    takeValues(this.#take, v);
  }

  /** The take and the preview are gone, and no edit was made. */
  #release() {
    this.#take = null;
    this.#preview = null;
    if (this.#state === 'holding') this.#go('ready');
  }
  async #cancel(tell = true) {
    if (!this.#take) return;
    const { control } = this.#take;
    this.#release();
    if (tell) await this.#tellCancelled(control);
  }
  async #tellCancelled(control?: string) {
    const c = control ?? (this.#answer && controlsOf(this.#answer.view).find((x) => x.type === 'pad' || x.type === 'slider'));
    const id = typeof c === 'string' ? c : c && 'id' in c ? c.id : undefined;
    if (id) await this.#call(id, 'onCancel', null);
  }
  async #failed(e: unknown) {
    this.#release();
    const g = e instanceof GuestError ? e : new GuestError('failed', (e as Error).message);
    log('warn', 'extension.panel', { ok: false, data: { extension: this.extension, code: g.code } });
    if (g.code === 'stopped' || ++this.#strikes >= STRIKES) return this.#stop({ code: 'stopped', detail: g.message });
    this.#notice = { code: g.code, detail: g.message };
  }

  // ---------------------------------------------------------------- writing

  async #commit() {
    const take = this.#take;
    const tracks = this.#bound?.tracks;
    if (!take || !tracks || !this.#preview) return this.#cancel(false);
    const sets = async () => {
      const out: { attr: string; value: string }[] = [];
      for (const [name, t] of Object.entries(tracks)) {
        const c = channelOf(take, name);
        out.push({
          attr: t.attr,
          value: 'still' in c ? literal(c.still) : ((await runAsExtension(this.#lease, 'performance_keys', c.keys, this.#ctx)) as { value: string }).value,
        });
      }
      return out;
    };
    const at = this.#takeAt(this.#bound!);
    if (await this.#write(sets)) keepTake(at, take.control, take.input);
  }
  async #set(values: Record<string, number>) {
    const tracks = this.#bound?.tracks;
    const names = Object.keys(values);
    if (!tracks || !names.length) return;
    // a number written over keyframes would throw an animation away without showing it
    if (names.some((k) => tracks[k]!.keyed)) return void (this.#notice = { code: 'keyed' });
    await this.#cancel(false);
    await this.#write(async () => names.map((k) => ({ attr: tracks[k]!.attr, value: literal(within(tracks[k]!, values[k]!)) })));
  }

  /** One set_tsx_attrs, against the file the gesture started from. True once written. */
  async #write(make: () => Promise<{ attr: string; value: string }[]>): Promise<boolean> {
    const b = this.#bound!;
    const read = this.#read!;
    const lease = this.#lease;
    this.#go('writing');
    let done = false;
    try {
      const sets = (await make()).map((s) => ({ element: b.element, ...s }));
      const edit = prepareTsxAttrs(this.dir, b.path, () => sets);
      const r = await compileTsx(this.dir, b.path, edit.text);
      const problem = r.diagnostics.find((d) => d.severity === 'error');
      if (problem || !r.composition) throw new Error(problem?.message ?? 'The composition does not compile');
      await runAsExtension(lease, 'set_tsx_attrs', { path: b.path, sets, expected: read.fingerprint }, this.#ctx);
      done = this.#wrote = true;
    } catch (e) {
      this.#refused(e);
    }
    this.#take = null;
    this.#preview = null;
    if ((this.#state as State) === 'writing') this.#go('ready');
    if (!lease.signal.aborted) await this.#reread();
    return done;
  }
}

/** Files of a project changed, as the server's stream hears it (server/http.ts). */
export function panelsHear(dir: string, files: Iterable<string>) {
  const named = [...files].map((f) => f.replace(/\\/g, '/'));
  for (const p of open.values()) if (p.dir === dir) for (const f of named) p.heard(f);
}

/** Every Studio on the project is gone: its panels' processes go too. */
export function closePanels(dir: string) {
  for (const p of open.values()) if (p.dir === dir) p.close();
}
