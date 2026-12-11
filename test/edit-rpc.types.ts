// Compile-only tests run by pnpm typecheck: the element editing batch's inputs and results (core/edit-rpc.ts), beside
// test/operation-rpc.types.ts, which holds the earlier batches.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// what a script run answers stays what ops/script.ts answers
const sameScript: Same<import('../core/edit-rpc.ts').ScriptRun, import('../ops/script.ts').ScriptResult> = true;
void sameScript;

async function edits(base: string) {
  // @ts-expect-error an element edit names its element
  void requestOperation(base, 'edit_elements', { composition: 'main', elements: [{ props: { x: 1 } }] });
  // @ts-expect-error a patch step is add, replace, remove or test
  void requestOperation(base, 'patch_composition', { name: 'main', patch: [{ op: 'move', path: '/elements/a' }] });
  // @ts-expect-error nest_elements names the new composition
  void requestOperation(base, 'nest_elements', { composition: 'main', elements: ['a'] });
  // @ts-expect-error rename takes a composition, an asset or a component
  void requestOperation(base, 'rename', { kind: 'media', from: 'a', to: 'b' });
  // @ts-expect-error read_item takes one of its kinds
  void requestOperation(base, 'read_item', { kind: 'thing', name: 'a' });
  const edited = await (await requestOperation(base, 'edit_elements', { composition: 'main', elements: [{ element: 'title', start: '12f' }] })).json();
  if (edited.ok) edited.result.elements.map((e) => e.element.trim());
  const nested = await (await requestOperation(base, 'nest_elements', { composition: 'main', elements: ['a'], name: 'part' })).json();
  if (nested.ok) void nested.result.moved.join();
  const read = await (await requestOperation(base, 'read_item', { kind: 'skill', name: 'look' })).json();
  if (read.ok) void (read.result.format satisfies 'markdown' | 'code');
}
void edits;
