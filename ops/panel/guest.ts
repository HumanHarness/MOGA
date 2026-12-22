// An extension panel's code at work, as the host holds it: a process of its own (process.ts), asked one thing at a time.
// A crash, a loop the limits inside did not stop, or a long silence ends that process and nothing else.
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readAnswer, type PanelAnswer } from '../../core/panel-view.ts';
import type { GuestAsk, GuestSays } from './process.ts';

/** The process's program: its source in a checkout, dist/panel-guest.js beside dist/moga.js in a package. */
export const guestProgram = () => {
  const source = path.resolve(import.meta.dirname, 'process.ts');
  return fs.existsSync(source) ? source : path.resolve(import.meta.dirname, 'panel-guest.js');
};
/** Wall-clock limits, far above the CPU ones inside: they only catch a process that no longer answers. */
const START_MS = 20_000;
const ANSWER_MS = 3_000;

export class GuestError extends Error {
  readonly code: 'failed' | 'slow' | 'stopped';
  constructor(code: 'failed' | 'slow' | 'stopped', message: string) {
    super(message);
    this.code = code;
  }
}

/** The guests running now (tests count them: a replaced one must be gone). */
export const guests = new Set<Guest>();

type Wait = { n: number; ok: (s: GuestSays) => void; no: (e: Error) => void; timer: NodeJS.Timeout };
// without the hello's number left out of the union, TypeScript would drop the fields each kind has
type Asked = GuestAsk extends infer A ? (A extends { n: number } ? Omit<A, 'n'> : never) : never;

export class Guest {
  readonly #p: ChildProcess;
  readonly #waits = new Map<number, Wait>();
  readonly #up: Promise<GuestSays>;
  #n = 0;
  #over = false;

  constructor() {
    this.#p = fork(guestProgram(), [], {
      // its files are read by Node alone: the code inside QuickJS has no way to name one
      execArgv: ['--permission', '--allow-fs-read=*', '--max-old-space-size=96', '--disable-warning=ExperimentalWarning'],
      // none of the person's environment (keys, tokens); Windows starts nothing without SystemRoot
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    guests.add(this);
    this.#up = this.#wait(0, START_MS);
    this.#up.catch(() => {});
    this.#p.on('message', (m: GuestSays) => {
      const w = this.#waits.get(m.n);
      if (!w) return;
      this.#waits.delete(m.n);
      clearTimeout(w.timer);
      w.ok(m);
    });
    this.#p.on('error', () => this.end());
    this.#p.on('exit', () => this.end());
  }

  #wait(n: number, ms: number) {
    return new Promise<GuestSays>((ok, no) => this.#waits.set(n, { n, ok, no, timer: setTimeout(() => this.end(), ms) }));
  }

  async #ask(m: Asked): Promise<string> {
    await this.#up;
    if (this.#over) throw new GuestError('stopped', 'the panel’s process ended');
    const n = ++this.#n;
    const answer = this.#wait(n, ANSWER_MS);
    this.#p.send({ ...m, n }, (e) => e && this.end());
    const r = await answer;
    if ('failed' in r) throw new GuestError(r.failed === 'slow' ? 'slow' : 'failed', r.text);
    return r.out;
  }
  async #answer(m: Asked): Promise<PanelAnswer> {
    const out = await this.#ask(m);
    try {
      return readAnswer(out);
    } catch (e) {
      throw new GuestError('failed', (e as Error).message);
    }
  }

  async load(code: string, snapshot: object): Promise<PanelAnswer> {
    await this.#ask({ load: code });
    return this.render(snapshot);
  }
  render = (snapshot: object) => this.#answer({ render: JSON.stringify(snapshot) });
  call = (snapshot: object, id: string, name: string, event: object | null) =>
    this.#answer({ call: [JSON.stringify(snapshot), id, name, JSON.stringify(event)] });

  /** Stops the process; whoever waits for it hears so. */
  end() {
    if (this.#over) return;
    this.#over = true;
    guests.delete(this);
    this.#p.kill('SIGKILL');
    for (const w of this.#waits.values()) {
      clearTimeout(w.timer);
      w.no(new GuestError('stopped', 'the panel’s process ended'));
    }
    this.#waits.clear();
  }
}
