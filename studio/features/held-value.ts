// A value held under the hand (a slider dragged, a colour picked, a field typed in): drawn at once in its row and on the
// stage, written once as the hand lets go, and drawn as written until the stage has loaded the write, so the old value
// never shows in between. Every value goes through one table (HELD), checked on each move, as live sync's link is
// (ops/live-link.ts). Kept free of the UI so the rules can be tested alone (test/held-value.test.ts) and replayed from the
// model (formal/held/Held.tla). Studio controls use held-stage.ts to bind their adapters to the window.
// Design: docs/decisions/studio.md#held-values.
import { machine } from '../../core/machine.ts';
import { sameValue } from './value-tune.ts';

export type HeldState = 'idle' | 'holding' | 'writing' | 'settling';

/** Where a held value may go from each state. */
export const HELD: Record<HeldState, HeldState[]> = {
  // hold
  idle: ['holding'],
  // a move; commit when it changed (writing) or not (idle); cancel (idle)
  holding: ['holding', 'writing', 'idle'],
  // written (settling); failed, or the stage already has it (idle); held again before the write came back (holding)
  writing: ['settling', 'idle', 'holding'],
  // the stage loaded what was written (idle); held again (holding)
  settling: ['idle', 'holding'],
};

/** What one kind of value does: the only place that knows how it is drawn and how it is written. */
export type Adapter = {
  /** Which value: two adapters with the same key hold the same value. */
  key: string;
  /** What holding it does to the picture: `tuned`, its draw tunes the stage (preview-stage.ts `tune`), which sets the
   * values in the composition drawn so the picture follows the hand on its next frame (docs/decisions/studio.md#held-values);
   * or why the picture does not change while it is held, said so every new kind of value decides it. */
  frame: 'tuned' | { not: string };
  /** What the document has now: letting go at it writes nothing. */
  doc(): unknown;
  /** The row and the stage show v (the stage once a display frame at most). */
  draw(v: unknown): void;
  /** The one write; true once written, false when it failed (said). */
  write(v: unknown): Promise<boolean>;
  /** Keeps what was drawn on the stage until it has loaded what `written` wrote (or it failed); resolves once the stage
   * draws the document's own value again. */
  settle(written: Promise<boolean>): Promise<void>;
  /** The row shows the document again, if it still shows v. */
  drop(v: unknown): void;
  /** The row and the stage show the document's value again, now. */
  undraw(): void;
};

export type Overrides = Record<string, Record<string, unknown>>;
// A single property merges with pending changes on the same element. A set replaces the previous preview.
type Change = [element: string, prop: string, value: unknown] | Overrides;
export type PictureEdit = Pick<Adapter, 'key' | 'doc' | 'write' | 'drop' | 'undraw'> & {
  draw(v: unknown): Change | null;
  /** A released draft now follows the pending write, including a write restored by cancelling a later drag. */
  onSubmit?(): void;
  refresh?(): Promise<unknown>;
};

/** Bind all of one window's picture edits to its stage. An older failed write must never clear a newer preview. */
export function pictures(stage: { run<T>(f: () => T): T; show(change: Change): void; release(written?: Promise<boolean>): Promise<void> }) {
  let owner: PictureEdit | undefined;
  function picture(edit: PictureEdit, recording = false): Adapter {
    return {
      key: edit.key,
      frame: 'tuned',
      doc: () => stage.run(edit.doc),
      draw: (v) =>
        stage.run(() => {
          const change = edit.draw(v);
          if (change === null) return;
          owner = edit;
          stage.show(change);
        }),
      write: async (v) => stage.run(() => edit.write(v)),
      settle: async (written) => {
        if (edit.onSubmit) stage.run(edit.onSubmit);
        // Apply rewinds a recording. Its last sample must not mask all the new keyframes.
        const drawn = owner === edit ? stage.run(() => stage.release(recording ? undefined : written)) : undefined;
        if (owner === edit) owner = undefined;
        try {
          if ((await written) && edit.refresh) await stage.run(edit.refresh);
        } finally {
          await drawn;
        }
      },
      drop: (v) => stage.run(() => edit.drop(v)),
      undraw: () =>
        stage.run(() => {
          edit.undraw();
          if (owner !== edit) return;
          owner = undefined;
          void stage.release();
        }),
    };
  }
  function remove(key: string, written: Promise<boolean>) {
    if (owner?.key !== key) return;
    owner = undefined;
    void stage.release(written);
  }
  return { picture, remove };
}

/** A value not idle: its state, adapter, the value drawn, which hold it is, and the write sent for it (kept until it is
 * idle again, so a hold started over it and cancelled goes back to it). */
type Entry = { st: HeldState; a: Adapter; v: unknown; seq: number; sent?: { v: unknown; written: Promise<boolean>; back: boolean } };

/** Every holder made, so a project turning read-only lets go of what each holds (cancelHeld). */
const holders = new Set<WeakRef<{ cancelAll(): void; busy(): string[] }>>();

/** The project may no longer change (a reader past its plan's limit, an unpaid organization's, a public link's view):
 * every value held is let go without writing, as Escape would. A write already on its way goes on: the server takes or
 * refuses it, and a refused one shows the document's value again. */
export function cancelHeld() {
  for (const r of holders) {
    const h = r.deref();
    if (h) h.cancelAll();
    else holders.delete(r);
  }
}

/** Every value not idle, in every holder, as `key: state`. */
export const heldNow = (): string[] => [...holders].flatMap((r) => r.deref()?.busy() ?? []);

/** One window's held values: at most one holding at a time (holding another commits it first). `log` hears a move the
 * table does not allow, which is a bug, before it throws. */
export function holder(log: (msg: string) => void = console.error) {
  const entries = new Map<string, Entry>();
  let seq = 0;
  const writes = new Set<Promise<unknown>>();
  const table = machine('held value', HELD, log);
  const go = (e: Entry, to: HeldState) => {
    table.move(e.st, to, e.a.key);
    e.st = to;
    if (to === 'idle') entries.delete(e.a.key);
  };

  /** The value under the hand moved (or was set in one step): shown at once, nothing written. */
  function hold(a: Adapter, v: unknown) {
    for (const o of entries.values()) if (o.st === 'holding' && o.a.key !== a.key) commit(o.a.key);
    let e = entries.get(a.key);
    if (!e) entries.set(a.key, (e = { st: 'idle', a, v, seq: ++seq }));
    // held again while its write was on its way: a new hold, which that write coming back leaves alone
    else if (e.st !== 'holding') Object.assign(e, { a, seq: ++seq });
    go(e, 'holding');
    e.v = v;
    e.a.draw(v);
  }

  /** `written` is on its way for what e draws: the stage keeps it until it has loaded the write, then e is idle. */
  function send(e: Entry, written: Promise<boolean>): Promise<void> {
    go(e, 'writing');
    const mine = e.seq;
    const { a, v } = e;
    const sent = e.sent?.written === written ? e.sent : (e.sent = { v, written, back: false });
    written.then(
      () => void (sent.back = true),
      () => void (sent.back = true),
    );
    const now = () => entries.get(a.key) === e && e.seq === mine;
    const back = a.settle(written).catch((error: unknown) => {
      log('held preview failed: ' + (error instanceof Error ? error.message : String(error)));
    });
    written.then(
      (ok) => {
        if (!now() || e.st !== 'writing') return;
        if (ok) go(e, 'settling');
        else {
          go(e, 'idle');
          a.undraw();
        }
      },
      () => undefined,
    );
    return back.then(() => {
      if (!now() || (e.st !== 'settling' && e.st !== 'writing')) return;
      go(e, 'idle');
      a.drop(v);
    });
  }

  /** The hand let go: written once when the document does not have it; the stage keeps drawing it until it has loaded
   * the write. */
  function commit(key: string): Promise<void> {
    const e = entries.get(key);
    if (!e || e.st !== 'holding') return Promise.resolve();
    if (sameValue(e.v, e.a.doc())) {
      go(e, 'idle');
      e.a.undraw();
      return Promise.resolve();
    }
    const written = e.a.write(e.v).catch((error: unknown) => {
      log('held write failed: ' + (error instanceof Error ? error.message : String(error)));
      return false;
    });
    writes.add(written);
    void written.then(() => writes.delete(written));
    return send(e, written);
  }

  /** Let go without writing (Escape, the control gone): what showed before the hold shows again, the document's value
   * or, held again over a write, what that write wrote while it is on its way (the document's once it came back),
   * settled as that write. Nothing once it is written. */
  function cancel(key: string) {
    const e = entries.get(key);
    if (!e || e.st !== 'holding') return;
    if (e.sent) {
      e.v = e.sent.back ? e.a.doc() : e.sent.v;
      e.a.draw(e.v);
      void send(e, e.sent.written);
      return;
    }
    go(e, 'idle');
    e.a.undraw();
  }

  /** The value goes away while held (its keyframe taken away): nothing written, and the caller draws what follows. */
  function forget(key: string) {
    const e = entries.get(key);
    if (e?.st === 'holding') go(e, 'idle');
  }

  const api = {
    hold,
    commit,
    cancel,
    /** Let go of every value held, without writing (cancelHeld). */
    cancelAll: () => {
      for (const k of entries.keys()) cancel(k);
    },
    forget,
    /** Every value not idle, as `key: state`. */
    busy: () => [...entries.values()].map((e) => `${e.a.key}: ${e.st}`),
    /** Every write sent so far was answered: a gesture that reads the document it starts from waits for it, or it would
     * start from before the last one. */
    landed: (): Promise<unknown> => Promise.all(writes),
    /** A value's state. */
    state: (key: string): HeldState => entries.get(key)?.st ?? 'idle',
    /** What a row shows: the value held (or being written), else the document's. */
    shown: (key: string, doc: unknown) => {
      const e = entries.get(key);
      return e ? e.v : doc;
    },
    /** The value holding now, if any. */
    holding: () => [...entries.values()].find((e) => e.st === 'holding')?.a.key,
  };
  holders.add(new WeakRef(api));
  return api;
}

export type Holder = ReturnType<typeof holder>;
