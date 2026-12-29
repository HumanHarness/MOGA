// A scope is one project window's state. Every project window works on its own project, with its own tabs, playhead,
// conversation, layout and dialogs, while the app runs one engine: so the state a window owns is not one module-level
// signal but one per scope. `scoped(init)` reads and writes as a signal does (`tabs()`, `tabs.set(…)`), on the scope
// it is called in:
//
//   1. `s.run(fn)`: whatever `fn` does synchronously is in `s`;
//   2. inside a window's components (their render, effects and computeds): that window's, through ScopeContext;
//   3. otherwise (an event handler, a timer, after an await): the project window last focused.
//
// The third is right for what a person just pressed, and wrong for work that resumes later while another window may
// have the focus. So an async function takes its scope on its first line (`const s = here()`) and touches scoped state
// after an await only in `s.run(…)`. With one window open, all three are the same scope.
//
// State every window shares (settings, the theme, the server, updates) stays a plain signal.
import { computed, context, effect, linkedSignal, signal, untracked, type Accessor, type Signal, type SignalOptions } from 'nsh';
import { focusedWindow } from 'nsh/desktop';

export type Win = {
  /** Unique for the life of the app (s1, s2, …). */
  readonly key: string;
  /** The id of its window, which no other open one has: `main` for the first. */
  readonly win: string;
  /** Its window closed: its effects stop doing anything. */
  closed: boolean;
  /** Runs `fn` with this scope as the one scoped state reads and writes, for what `fn` does synchronously. */
  run<T>(fn: () => T): T;
};
type Slots = { scope: Win; values: unknown[]; saves: number; work: number; owner: Owner };

/** What the computeds and effects made in it go with. NSH keeps each for as long as what it was made in, and one made
 * outside a component for the life of the app, with the last value it had and all it reads: a window's have to go with
 * its scope. A computed owns what its function makes, and lets go of it when it runs again. */
type Owner = { make<T>(fn: () => T): T; end(): void };
function owner(): Owner {
  const open = signal(true);
  return {
    make<T>(fn: () => T) {
      // the computed itself stays, being made outside a component: it holds neither what it ran nor what that gave
      let run: (() => T) | null = fn;
      let made: { value: T } | null = null;
      const owning = computed(() => {
        const now = run;
        run = null;
        if (open() && now) made = { value: untracked(now) };
      });
      untracked(owning); // made by now, whenever a computed first runs
      const { value } = made!;
      made = null;
      return value;
    },
    end: () => open.set(false),
  };
}

/** The scope a window's components work in: given by its window (App.tsx). */
export const ScopeContext = context<Win | null>(null);
/** The open scopes, in the order they opened. */
export const scopes = signal<Win[]>([]);

// A new desktop window may already have focus before it gets a focus-change event. A floating panel acts on its owner.
const focusedProject = computed(() => {
  const focused = focusedWindow();
  const id = focused?.parent?.id ?? focused?.id;
  return scopes().find((s) => s.win === id);
});

const slots = new Map<string, Slots>();
const defs: ((s: Win) => unknown)[] = [];
const setups: ((s: Win) => void)[] = [];
let acting: Win | null = null;
let last: Win | null = null;
/** The last window closed: what late work finds itself in while the app has none (features/tray.tsx). */
let gone: Win | null = null;
let seq = 0;

/** The scope this code runs in (see the top of this file). */
export function here(): Win {
  if (acting) return acting;
  const c = ScopeContext();
  if (c) return c;
  const focused = untracked(focusedProject);
  if (focused) return focused;
  if (last && !last.closed) return last;
  return untracked(scopes)[0] ?? gone ?? boot();
}
// before the first window opens (a module's own start): the first scope, made then
const boot = () => newScope('main');

/** This scope's window took the focus: work begun outside any window's components is its from now on. */
export function focusScope(s: Win) {
  if (!s.closed) last = s;
}

/** A new scope for a window: every piece of scoped state made fresh in it, and every per-scope setup run in it. Call it
 * from an event handler or a module's top level, never while a component renders (what it makes would go with that
 * component). `name` is its window's id while no open window has it: the window of a project that was closed in it, or
 * that moved to another, keeps the id it opened with, and the system finds a window, its focus and its picture by it. */
export function newScope(name: string): Win {
  const taken = new Set(untracked(scopes).map((s) => s.win));
  let win = name;
  for (let n = 2; taken.has(win); n++) win = `${name}-${n}`;
  const s: Win = {
    key: `s${++seq}`,
    win,
    closed: false,
    run(fn) {
      const was = acting;
      acting = s;
      try {
        return fn();
      } finally {
        acting = was;
      }
    },
  };
  const own: Slots = { scope: s, values: [], saves: 0, work: 0, owner: owner() };
  slots.set(s.key, own);
  s.run(() => {
    fill(own);
    own.owner.make(() => {
      for (const f of setups) f(s);
    });
  });
  // listed (and so drawn) only once its state and setups are made: its window renders as this sets, in its own scope
  // (a window opened from another's s.run would otherwise draw the opener's state: its tabs, its stage)
  s.run(() => scopes.set([...untracked(scopes), s]));
  return s;
}
function fill(own: Slots) {
  own.owner.make(() => {
    for (let i = 0; i < defs.length; i++) if (!(i in own.values)) own.values[i] = defs[i]!(own.scope);
  });
}
/** Makes every piece of scoped state the modules declared in the scopes open now: the app calls it once its modules
 * are loaded and before anything renders, so no computed is first made inside a component. */
export function settle() {
  for (const own of slots.values()) own.scope.run(() => fill(own));
}

type SaveResult = 'saved' | 'failed' | 'timeout';
const closing = new Map<Win | null, (owner: Win, written: boolean) => void>();

/** NSH decides whether to exit at native close time. Keep that decision pending
 * while accepted edits (including those still behind an acknowledgement) drain.
 * Quit and the last window also own saves retained by already closed scopes. */
export function finishSaves(window: Win | null, decide: (result: SaveResult) => void, limit = 8000) {
  if (closing.has(window)) return;
  const includes = (owner: Win) => !window || owner === window || untracked(scopes).length <= 1;
  const pending = () => [...slots.values()].some((slot) => slot.saves && includes(slot.scope));
  if (!pending()) return decide('saved');
  const finish = (result: SaveResult) => {
    clearTimeout(timer);
    closing.delete(window);
    decide(result);
  };
  const timer = setTimeout(() => finish('timeout'), limit);
  closing.set(window, (owner, written) => {
    if (!written && includes(owner)) finish('failed');
    else if (!pending()) finish('saved');
  });
}

// Accepted saves still need the original project address and queue after window close.
export function retainForSave(s: Win) {
  const own = slots.get(s.key);
  if (!own || s.closed) throw new Error('The window has closed');
  own.saves++;
  return (written: boolean) => {
    own.saves--;
    release(own);
    for (const check of closing.values()) check(s, written);
  };
}

/** Keeps a window's state past its close for work that goes on without it (its exports), until the work ends. */
export function retainForWork(s: Win) {
  const own = slots.get(s.key);
  if (!own) return () => {};
  own.work++;
  return () => {
    own.work--;
    release(own);
  };
}
const release = (own: Slots) => {
  if (!own.scope.closed || own.saves || own.work) return;
  slots.delete(own.scope.key);
  own.owner.end();
};

/** Stop effects and remove the window immediately. Release its state after its last save and its last work. */
export function closeScope(s: Win) {
  s.closed = true;
  const own = slots.get(s.key);
  if (own) release(own);
  gone = s;
  scopes.set(untracked(scopes).filter((x) => x !== s));
  if (last === s) last = null;
}

/** What `make` gives, holding the value it has now: nothing it reads keeps it. */
function throwaway<T>(make: () => T): T {
  const o = owner();
  const made = o.make(make);
  o.end();
  return made;
}

/** A value of each scope, made on first use in it (a Map of refs, a timer). */
export function perScope<T>(make: (s: Win) => T): (s?: Win) => T {
  const i = defs.push(make) - 1;
  // made now in the scopes already open, as the module declaring it loads: a value first made later, on first read,
  // would belong to whatever read it (an effect, a component) and a computed would stop with it
  for (const own of slots.values()) if (!(i in own.values)) own.values[i] = own.scope.run(() => own.owner.make(() => make(own.scope)));
  return (s = here()) => {
    const own = slots.get(s.key);
    if (!own) return throwaway(() => make(s)); // a closed scope's late work: kept nowhere
    if (!(i in own.values)) own.values[i] = s.run(() => own.owner.make(() => make(s)));
    return own.values[i] as T;
  };
}

export type Scoped<T> = Signal<T> & {
  /** The signal of scope `s`. */
  of(s: Win): Signal<T>;
};
/** A signal per scope: reads and writes go to the scope they are made in. `set` and `update` are taken in the scope
 * they are read in, so `rpc(…).then(x.set)` writes where it was asked from. */
export function scoped<T>(init: T, options?: SignalOptions<T>): Scoped<T> {
  const of = perScope(() => signal<T>(init, options));
  const f = (() => of()()) as Scoped<T>;
  Object.defineProperties(f, {
    set: { get: () => of().set },
    update: { get: () => of().update },
  });
  f.of = of;
  return f;
}

/** A linked signal per scope (`linkedSignal`): `fn`, worked out in its scope, until it is set; set, it holds until what
 * `fn` reads changes, and then `fn` is its value again. Made with the scope, as `scopedComputed`. */
export function scopedLinked<T>(fn: () => T, options?: SignalOptions<T>): Scoped<T> {
  const of = perScope((s) => linkedSignal<T>(() => s.run(fn), options));
  const f = (() => of()()) as Scoped<T>;
  Object.defineProperties(f, {
    set: { get: () => of().set },
    update: { get: () => of().update },
  });
  f.of = of;
  return f;
}

export type ScopedAccessor<T> = Accessor<T> & { of(s: Win): Accessor<T> };
/** A computed per scope, worked out in its scope. Made with the scope (never while a component renders, where it would
 * go with that component). */
export function scopedComputed<T>(fn: (previous: T | undefined) => T, options?: SignalOptions<T>): ScopedAccessor<T> {
  const of = perScope((s) => computed<T>((p) => s.run(() => fn(p)), options));
  const f = (() => of()()) as ScopedAccessor<T>;
  f.of = of;
  return f;
}

/** Runs `setup` in every scope: the ones open now and every one opened later. */
export function onScope(setup: (s: Win) => void) {
  setups.push(setup);
  for (const s of untracked(scopes)) s.run(() => slots.get(s.key)!.owner.make(() => setup(s)));
}
/** An effect per scope, each run in its scope; a closed scope's does nothing. */
export function scopeEffect(fn: () => void | (() => void)) {
  onScope((s) => effect(() => (s.closed ? undefined : s.run(fn))));
}

/** `fn` bound to the scope it is made in, as a component renders: for a callback that is not a person's press in the
 * focused window (a layout, a page's message, a ref, a measure, the wheel over a window in the back). */
export function bind<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const s = here();
  return (...a) => s.run(() => fn(...a));
}
