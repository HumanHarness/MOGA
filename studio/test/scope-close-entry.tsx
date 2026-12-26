// Opens and closes scopes in a random order, with saves and work that outlive a window, and counts what still runs when
// something every window reads changes.
import { cleanup, mount, signal, Text } from 'nsh';
import { closeScope, here, newScope, onScope, retainForSave, retainForWork, scopedComputed, type Win } from '../scope';

const tick = signal(0);
const runs = new Map<string, number>();
const alive = new Set<string>();

const doubled = scopedComputed(() => {
  const { key } = here();
  runs.set(key, (runs.get(key) ?? 0) + 1);
  return tick() * 2;
});
onScope(({ key }) => {
  alive.add(key);
  cleanup(() => void alive.delete(key));
});

function walk(seed: number) {
  let x = seed;
  const below = (n: number) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return (x >> 8) % n;
  };
  const all: { s: Win; holds: (() => void)[] }[] = [];
  const steps: string[] = [];
  const check = (what: string, ok: boolean) => {
    if (!ok) throw new Error(`seed ${seed}: ${what}, after ${steps.join(' ')}`);
  };
  for (let step = 0; step < 60; step++) {
    const w = all[below(Math.max(1, all.length))];
    const op = below(6);
    if (op === 0 || !w) {
      all.push({ s: newScope(`w${step}`), holds: [] });
      steps.push('open');
    } else if (op === 1 && !w.s.closed) {
      closeScope(w.s);
      steps.push(`close:${w.s.key}`);
    } else if (op === 2 && !w.s.closed) {
      const save = retainForSave(w.s);
      w.holds.push(() => save(true));
      steps.push(`save:${w.s.key}`);
    } else if (op === 3 && !w.s.closed) {
      w.holds.push(retainForWork(w.s));
      steps.push(`work:${w.s.key}`);
    } else if (op === 4) {
      w.holds.pop()?.();
      steps.push(`done:${w.s.key}`);
    } else {
      // late work reads its window's state, gone or not
      check('the value read is not the one now', doubled.of(w.s)() === tick() * 2);
      steps.push(`read:${w.s.key}`);
    }
    runs.clear();
    tick.set(tick() + 1);
    for (const { s, holds } of all) {
      const kept = !s.closed || holds.length > 0;
      const now = `${s.key} is ${kept ? 'kept' : 'gone'}`;
      check(`${now}: its computed ran ${runs.get(s.key) ?? 0} times`, runs.get(s.key) === (kept ? 1 : undefined));
      check(`${now}: what its setup made is ${alive.has(s.key) ? 'kept' : 'gone'}`, alive.has(s.key) === kept);
    }
  }
  for (const { s, holds } of all) {
    if (!s.closed) closeScope(s);
    for (const done of holds) done();
  }
  check('something is left', alive.size === 0);
}

let said = 'nothing of a closed window runs';
try {
  for (let seed = 1; seed <= 40; seed++) walk(seed);
} catch (e) {
  said = String(e);
}
mount(() => <Text testID="said">{said}</Text>);
