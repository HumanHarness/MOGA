// Values tuned by hand that the stage draws in place of the document's own (the host's `tune`), until it draws them from
// the document. Each release keeps its own layer: the next element dragged while the first one's write is on its way adds
// to it, or the first would go back to its old place. preview-stage.ts binds this to the window's stage; kept free of the
// UI (test/stage-tune.test.ts).
import { frameGate } from './value-tune.ts';

export type Tuned = Record<string, Record<string, unknown>>;
/** One edit's values; `on`: what the stage showed when they were tuned (a copy of a composition has the same ids). */
type Layer = { over: Tuned; on: string; state: 'held' | 'writing' | 'written'; back: () => void };

export function stageTune(stage: {
  post(over: Tuned | null): void;
  frame(f: () => void): unknown;
  /** What the stage shows. */
  shows(): string;
  /** What the document's next load would be of. */
  revision(): string;
  /** Whether the newest load is with the stage. */
  sent(): boolean;
  /** Runs once the stage has drawn the load that has what was just written. */
  drawn(done: () => void): void;
}) {
  let layers: Layer[] = [];
  const here = () => layers.filter((l) => l.on === stage.shows());
  function values(): Tuned | null {
    const out: Tuned = {};
    for (const l of here()) for (const [id, props] of Object.entries(l.over)) out[id] = { ...out[id], ...props };
    return Object.keys(out).length ? out : null;
  }
  // read as it is sent: a layer that ended meanwhile is not drawn again
  const gate = frameGate<true>(() => stage.post(values()), stage.frame);
  const held = () => layers.find((l) => l.state === 'held');
  function remove(gone: Layer[]) {
    layers = layers.filter((l) => !gone.includes(l));
    for (const l of gone) l.back();
  }
  function end(l: Layer) {
    if (!layers.includes(l)) return;
    layers = layers.filter((x) => x !== l);
    gate.drop();
    stage.post(values());
    l.back();
  }
  /** What is written, once a load that has it is next or the page is gone: nothing to take off the stage. */
  const endWritten = () => remove(layers.filter((l) => l.state === 'written'));
  function tuneAll(over: Tuned) {
    const l = held();
    if (l) Object.assign(l, { over, on: stage.shows() });
    else layers.push({ over, on: stage.shows(), state: 'held', back: () => {} });
    gate.push(true);
  }
  return {
    /** The values of the edit under the hand, in place of what it tuned before: once a display frame at most. */
    tuneAll,
    /** One more value of the edit under the hand. */
    tuneProp: (element: string, prop: string, value: unknown) => tuneAll({ [element]: { ...held()?.over[element], [prop]: value } }),
    /** The edit under the hand is over: its values go at once, or, with `written` (its write; false when it failed), once
     * the stage draws what was written, so the old value never shows in between. */
    untune(written?: Promise<boolean>): Promise<void> {
      const l = held();
      if (!l) return Promise.resolve();
      if (!written) {
        end(l);
        return Promise.resolve();
      }
      l.state = 'writing';
      const before = stage.revision();
      return new Promise<void>((back) => {
        l.back = back;
        void written.then((ok) => {
          if (!ok) return end(l);
          l.state = 'written';
          // the write's reload is already with the stage and carried this value: until it is drawn, the stage still shows
          // the document from before the write
          if (stage.revision() !== before && stage.sent()) stage.drawn(() => end(l));
          // a write that reloads nothing here (another composition's file) still lets the stage go back to the document
          else setTimeout(() => end(l), 3000);
        });
      });
    },
    /** What a load carries: the values not yet written; none into another composition, where a value waiting for its
     * frame is not posted either (formal/frame-gesture DrawnOnFront). */
    forLoad(): Tuned | null {
      endWritten();
      if (here().length < layers.length) gate.drop();
      return values();
    },
    endWritten,
  };
}
