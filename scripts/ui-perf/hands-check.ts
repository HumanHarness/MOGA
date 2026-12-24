// What must be true once the hands have let go (scripts/ui-fuzz.ts --hands, #1804), read from the Studio and from MOGA:
//   at rest    no gesture has the frame, nothing is held or on its way in the held-value table (frame-gesture.ts,
//              held-value.ts), and no operation is unanswered
//   the page   is the one the walk began on: a gesture never loads it again
//   history    a step adds no more changes than it has reasons for (`allowed`), and what undo has to take back is what
//              the history says it is
//   there and back   undone to the bottom, one ⌘Z for each change, the project is what it started as, byte for byte;
//              redone to the top, it is what the hands left
import type { Page } from 'playwright';
import type { Step } from './model.ts';
import type { Studio } from './studio.ts';

type Commit = { id: string; op: string; message?: string; undoes?: string; redoes?: string; changes: { path: string }[] };
type Now = Record<string, string[]>;

/** Asks MOGA from the page, past the Studio: an operation's answer, or its error thrown. */
async function ask<T>(page: Page, op: string, input: object = {}): Promise<T> {
  const answer = await page.evaluate(
    async ([op, body]) => {
      const r = await fetch(`/api/ops/${op}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body! });
      return (await r.json()) as { ok: boolean; error?: string; result?: unknown };
    },
    [op, JSON.stringify(input)],
  );
  if (!answer.ok) throw new Error(`${op}: ${answer.error}`);
  return answer.result as T;
}

/** What the Studio holds now, by probe (studio/perf.ts `probe`): empty lists are hands that let go. */
const now = async (s: Studio) =>
  (await s.app()).evaluate(() => (globalThis as unknown as { __mogaPerf: { now(): Record<string, string[]> } }).__mogaPerf.now()) as Promise<Now>;
const busy = (n: Now) => Object.entries(n).filter(([, v]) => v.length);

/** Waits for the hands to be empty; what is still held after `ms`, or null. */
export async function stuck(s: Studio, ms = 10_000): Promise<string | null> {
  let left = busy(await now(s));
  for (const until = Date.now() + ms; left.length && Date.now() < until; left = busy(await now(s))) await s.page.waitForTimeout(50);
  return left.length ? left.map(([k, v]) => `${k}: ${v.join(', ')}`).join('; ') : null;
}

/** The changes undo would take back, oldest first, and those redo would put back, as the history's own rule has it. */
function stacks(commits: Commit[]) {
  let done: string[] = [];
  let undone: string[] = [];
  for (const c of commits) {
    if (c.undoes || c.redoes) {
      const [from, to] = c.undoes ? [done, undone] : [undone, done];
      const i = from.lastIndexOf((c.undoes ?? c.redoes)!);
      if (i < 0) continue;
      to.push(from[i]!);
      from.length = i;
    } else if (c.op !== 'start' && c.changes.length) {
      done.push(c.id);
      undone = [];
    }
  }
  return { done, undone };
}

/** How many changes one step may write: what it presses, and what it finishes on the way (a field, a gesture before). */
export function allowed(s: Step): number {
  const presses = s.action === 'hand-key' ? 1 : s.action === 'hand-panel' ? 0 : s.action === 'hand-words' ? 0 : 1;
  const more = (s.params.meanwhile || s.action === 'hand-twice' ? 1 : 0) + (s.action === 'hand-wheel' && s.params.press ? 1 : 0);
  // a field the step before left open is finished by this one's press
  return presses + more;
}

type Wrong = { check: string; detail: string };
export type Hands = {
  /** After a step: what is wrong, or null. */
  after(step: Step): Promise<{ check: string; detail: string } | null>;
  /** Undoes everything, checks, redoes everything, checks. */
  thereAndBack(): Promise<{ check: string; detail: string } | null>;
};

export async function hands(s: Studio): Promise<Hands> {
  const { page } = s;
  const all = async () => (await ask<Commit[]>(page, 'history', { limit: 5000 })).reverse();
  // what was there before the hands (a project opened writes its own first changes) is not theirs to undo
  const before = await all();
  const first = before.at(-1)?.id ?? null;
  let seen = before.length;
  const same = async (from: string, what: string) => {
    const { files } = await ask<{ files: unknown[] }>(page, 'diff', { from });
    return files.length ? { check: 'there-and-back', detail: `${what}: ${JSON.stringify(files).slice(0, 600)}` } : null;
  };
  const press = async (key: string, times: number) => {
    for (let i = 0; i < times; i++) {
      const had = (await all()).length;
      await page.keyboard.press(key);
      for (const until = Date.now() + 10_000; (await all()).length === had; await page.waitForTimeout(30))
        if (Date.now() > until) return { check: 'there-and-back', detail: `${key} ${i + 1} of ${times} changed nothing in 10 s` };
    }
    return null;
  };
  // a page that loads again lost what the hands were doing; it can go at any moment, so also under a check's own question
  let loads = 0;
  page.on('load', () => loads++);
  let seenLoads = 0;
  const onOnePage = async (saw: string, check: () => Promise<Wrong | null>): Promise<Wrong | null> => {
    const wrong = await check().catch(async (e: Error) => {
      if (!/context was destroyed|because of a navigation/i.test(e.message)) throw e;
      await page.waitForLoadState('load');
      return null;
    });
    if (loads === seenLoads) return wrong;
    await page.getByTestId('stage-ready').waitFor({ state: 'attached', timeout: 60_000 });
    seenLoads = loads;
    return { check: 'loaded-again', detail: `${saw} made the page load again` };
  };
  const after = async (step: Step, saw: string): Promise<Wrong | null> => {
    const held = await stuck(s);
    if (held) return { check: 'left-held', detail: `10 s after ${saw} the Studio still holds ${held}` };
    const commits = await all();
    const fresh = commits.slice(seen).filter((c) => c.op !== 'start' && !c.undoes && !c.redoes);
    seen = commits.length;
    if (fresh.length > allowed(step))
      return { check: 'writes', detail: `${saw} wrote ${fresh.length} changes: ${fresh.map((c) => `${c.op} ${c.message ?? ''}`).join('; ')}` };
    const { undo } = await ask<{ undo: { op: string } | null }>(page, 'undo_state');
    if (undo?.op === 'outside') return { check: 'outside', detail: `${saw} left files changed that no change in the history has` };
    return null;
  };
  const thereAndBack = async (): Promise<Wrong | null> => {
    // hands empty and keys free: no field, no menu, no tool
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
    // a message box left with the keys has an undo of its own, for its words
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await stuck(s);
    const commits = await all();
    const { done } = stacks(commits.slice(before.length));
    const top = commits.at(-1)?.id;
    if (!done.length || !top || !first) return null;
    const bad = (await press('Control+z', done.length)) ?? (await same(first, 'undone to the bottom, the project is not what it started as'));
    if (bad) return bad;
    const back = (await press('Control+Shift+z', done.length)) ?? (await same(top, 'redone to the top, the project is not what the hands left'));
    seen = (await all()).length;
    return back;
  };
  return {
    after: (step) => {
      const saw = `${step.action} ${JSON.stringify(step.params)}`;
      return onOnePage(saw, () => after(step, saw));
    },
    thereAndBack: () => onOnePage('undoing and redoing it all', thereAndBack),
  };
}
