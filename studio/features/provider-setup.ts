// What setting up a model service has come to, said under the form (providers.tsx: Settings' panel and the composer's
// setup card): nothing yet, asking the service (set_provider), ready, still missing one named piece, or refused. Every
// move goes through one table (SETUP), so a state the table does not have throws, and the same table is what
// formal/provider-setup/Setup.tla checks. Two rules it keeps:
//   - what it says is missing is what the service said is missing (`need`: key, url or model), never a guess: a custom
//     service with its key but no model said 还差一个 key while the key was kept;
//   - an answer counts only for the last ask, and only while the service it was asked for is still the one picked: a
//     late answer about the service before never lands on the one picked since.
// Kept free of the UI so it can be tested alone (test/provider-setup.test.ts).
import { machine, type Table } from '../../core/machine.ts';
import type { Need } from '../../core/model-rpc.ts';

/** What a service still lacks, as set_provider names it (agent/providers.ts Need). */
export type { Need };

export type Setup =
  | { s: 'editing' }
  | { s: 'checking'; ask: number }
  | { s: 'ready'; model: string }
  | { s: 'missing'; need: Need }
  | { s: 'refused'; error: string };

/** Where the setup may go from each state. */
export const SETUP: Table<Setup['s']> = {
  // connect pressed
  editing: ['checking'],
  // the service answered: ready, what it still needs, or it refused; pressed again (a newer ask); another service
  // picked before it answered (its answer is then dropped)
  checking: ['ready', 'missing', 'refused', 'checking', 'editing'],
  // another service picked, or connect pressed again
  ready: ['editing', 'checking'],
  missing: ['editing', 'checking'],
  refused: ['editing', 'checking'],
};

/** set_provider's answer, the part the setup reads. */
export type Answer = { ready: boolean; model: string | null; need?: Need };

/** One form's setup; `on` hears every state it moves to. */
export function providerSetup(on: (st: Setup) => void = () => {}) {
  const m = machine('provider setup', SETUP);
  let st: Setup = { s: 'editing' };
  let asks = 0;
  const to = (next: Setup) => {
    m.move(st.s, next.s);
    st = next;
    on(st);
  };
  /** Whether `ask` is the one still waited for. */
  const current = (ask: number) => st.s === 'checking' && st.ask === ask;
  return {
    get state() {
      return st;
    },
    /** Connect pressed: answers to every ask before this one are dropped. Answers this ask's number. */
    check() {
      const ask = ++asks;
      to({ s: 'checking', ask });
      return ask;
    },
    /** The service's answer to `ask`; false (and nothing said) when another ask or another service came since. A
     * service that is not ready says what it still needs, as the service named it (a model when it named nothing). */
    answer(ask: number, r: Answer) {
      if (!current(ask)) return false;
      to(r.ready && r.model ? { s: 'ready', model: r.model } : { s: 'missing', need: r.need ?? 'model' });
      return true;
    },
    /** The service refused `ask` (a key it does not take, an address it does not answer at). */
    refuse(ask: number, error: string) {
      if (!current(ask)) return false;
      to({ s: 'refused', error });
      return true;
    },
    /** Another service picked: what was said of the one before no longer holds, and its answer is dropped. */
    edit() {
      if (st.s !== 'editing') to({ s: 'editing' });
    },
  };
}
