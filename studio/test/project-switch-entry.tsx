import { mount, Storage, Text } from 'nsh';
import { clearProject } from '../store';
import { closeScope, focusScope, newScope } from '../scope';
import { watchCache } from '../features/cache-strip';
import { tsxEvent, tsxState, whenTsxReady } from '../features/tsx-open';
import { step } from '../features/tsx-phase';

const scope = newScope('switch');
focusScope(scope);
mount(() => <Text>switch</Text>);

async function probe() {
  const path = 'compositions/cut.tsx';
  const cache: string[] = [];
  let released = false;
  let revealed = 0;
  const late = Promise.withResolvers<string[]>();
  const old = watchCache(
    1,
    (_, signal) => {
      signal.addEventListener('abort', () => (released = true));
      return late.promise;
    },
    (value) => cache.push(value ? 'sample' : 'clear'),
    scope,
  );
  const batch = { seq: 1, fps: 30, from: 0, memory: [], names: ['a'] };
  const tree = { $tsx: 1 as const, tops: [], form: 'value' as const, root: [] };
  scope.run(() => {
    // The first project owns both requests. Supply the answers ourselves so they arrive after the switch.
    tsxState.set(step(tsxState(), { type: 'open', path, origin: 'same' })[0]);
    whenTsxReady(path, () => revealed++);
  });
  old.sample(batch);
  scope.run(() => {
    const first = tsxState().asked;
    clearProject('second');
    tsxState.set(step(tsxState(), { type: 'open', path, origin: 'same' })[0]);
    const current = tsxState().asked;
    tsxEvent({ type: 'read', n: first, text: 'old', tree });
    tsxEvent({ type: 'written', n: first, text: 'old write', tree });
    if (tsxState().text || current === first) throw new Error('late response reached the new project');
    tsxEvent({ type: 'read', n: current, text: 'new', tree });
  });
  late.resolve(['a']);
  await new Promise((resolve) => setTimeout(resolve, 0));
  old.sample(batch);
  old.close();
  return { cache, released, revealed, text: scope.run(() => tsxState().text) };
}
void probe()
  .then(
    (result) => Storage.setItem('switch', JSON.stringify(result)),
    (e) => Storage.setItem('switch', String(e)),
  )
  .finally(() => closeScope(scope));
