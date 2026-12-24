// The recognisers of one speech process: each a worker thread with the model loaded, as the WASM runtime runs one
// segment at a time per loaded model. The first stays for as long as the process does, so a file after another finds the
// model loaded; more join and leave as the Studio's queue allows (ops/speech-job.ts), each between two segments. The tab
// has a crew too, of the browser's workers (web/src/speech-job.ts).
import type { Recognised, Recogniser, SpeechLanguage } from './sense-voice.ts';

export type CrewAsk = { samples: Float32Array; lang: SpeechLanguage };
export type CrewSays = { ready: true } | { heard: Recognised } | { error: string };

/** What a crew asks of a worker: Node's (process.ts) has it as it is, a browser's through web/src/speech-job.ts. */
export type CrewWorker = {
  postMessage(ask: CrewAsk): void;
  on(event: 'message', heard: (say: CrewSays) => void): unknown;
  on(event: 'error', failed: (e: unknown) => void): unknown;
  on(event: 'exit', ended: (code: number) => void): unknown;
  terminate(): Promise<unknown>;
};

type Task = CrewAsk & { resolve: (r: Recognised) => void; reject: (e: Error) => void };
type Member = { worker: CrewWorker; ready: boolean; task?: Task; leaving?: boolean };

export class Crew implements Recogniser {
  private readonly members = new Set<Member>();
  private readonly tasks: Task[] = [];
  private want = 1;
  private readonly start: () => CrewWorker;
  private readonly left: () => void;

  /** `left` is told each time one beyond the first has gone, its memory with it. */
  constructor(start: () => CrewWorker, left: () => void = () => {}) {
    this.start = start;
    this.left = left;
    this.join();
  }

  get size() {
    return this.want;
  }

  /** How many may work: more start loading at once, fewer go as each ends the segment it has. */
  resize(n: number) {
    this.want = Math.max(1, n);
    while (this.staying().length < this.want) this.join();
    this.feed();
  }

  recognise(samples: Float32Array, { lang = 'auto' }: { lang?: SpeechLanguage } = {}): Promise<Recognised> {
    return new Promise((resolve, reject) => {
      this.tasks.push({ samples, lang, resolve, reject });
      // the first died while idle: another takes its place
      if (!this.staying().length) this.join();
      this.feed();
    });
  }

  private staying() {
    return [...this.members].filter((m) => !m.leaving);
  }

  private join() {
    const m: Member = { worker: this.start(), ready: false };
    this.members.add(m);
    m.worker.on('message', (say: CrewSays) => {
      if ('ready' in say) m.ready = true;
      else if ('heard' in say) {
        m.task?.resolve(say.heard);
        m.task = undefined;
      } else this.lost(m, new Error(say.error));
      this.feed();
    });
    m.worker.on('error', (e: unknown) => this.lost(m, e instanceof Error ? e : new Error(String(e))));
    m.worker.on('exit', (code) => this.lost(m, new Error(`a speech worker ended (${code})`)));
  }

  /** One that failed is let go. Its segment goes to another; with none left, the transcription fails with its reason. */
  private lost(m: Member, e: Error) {
    if (m.leaving || !this.members.has(m)) return;
    if (m.task) this.tasks.unshift(m.task);
    m.task = undefined;
    this.leave(m);
    if (this.staying().length) this.want = this.staying().length;
    else {
      this.want = 1;
      for (const t of this.tasks.splice(0)) t.reject(e);
    }
    this.feed();
  }

  private leave(m: Member) {
    m.leaving = true;
    const extra = this.members.size > 1;
    void m.worker.terminate().finally(() => {
      this.members.delete(m);
      if (extra) this.left();
    });
  }

  private feed() {
    const staying = this.staying();
    // the latest to join goes first: it may still be loading
    for (const m of staying.reverse()) if (this.staying().length > this.want && !m.task) this.leave(m);
    for (const m of this.staying()) {
      if (!m.ready || m.task) continue;
      const task = this.tasks.shift();
      if (!task) return;
      m.task = task;
      m.worker.postMessage({ samples: task.samples, lang: task.lang } satisfies CrewAsk);
    }
  }

  /** Lets every reader go, whatever it is on; what still waits fails with `why`. */
  end(why: Error) {
    for (const t of [...this.members].flatMap((m) => (m.task ? [m.task] : [])).concat(this.tasks.splice(0))) t.reject(why);
    for (const m of this.staying()) {
      m.task = undefined;
      this.leave(m);
    }
  }

  async release() {}
}
