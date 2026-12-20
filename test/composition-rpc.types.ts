// Compile-only tests run by pnpm typecheck: the compositions batch's inputs and results (core/composition-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Exchange = typeof import('../ops/exchange.ts');

// the Studio's copies of what an import answers stay the ones ops/ answers with
const sameImported: Same<import('../core/composition-rpc.ts').ImportedItem, import('../ops/exchange.ts').ImportResult> = true;
const sameTasteMerge: Same<import('../core/composition-rpc.ts').ImportedTaste, ReturnType<Exchange['importTaste']>> = true;
void [sameImported, sameTasteMerge];

async function compositions(base: string) {
  // @ts-expect-error new_composition needs a name
  void requestOperation(base, 'new_composition', { width: 1920, height: 1080 });
  // @ts-expect-error put_composition takes the whole document, not its name
  void requestOperation(base, 'put_composition', { name: 'main', composition: 'main' });
  // @ts-expect-error separate_compositions takes nothing
  void requestOperation(base, 'separate_compositions', { all: true });
  // @ts-expect-error a frame rate is a number
  void requestOperation(base, 'set_format', { composition: 'main', fps: 'fast' });
  // @ts-expect-error delete_reference takes the reference's path
  void requestOperation(base, 'delete_reference', { name: 'media/ref.mov' });
  // @ts-expect-error marks are kept or deleted
  void requestOperation(base, 'delete_asset', { name: 'title', examples: 'some' });
  // @ts-expect-error timeline is layers or tracks
  void requestOperation(base, 'new_composition', { name: 'bad', timeline: 'edit' });
  const made = await (await requestOperation(base, 'new_composition', { name: 'fresh', fps: 24, timeline: 'tracks' })).json();
  void requestOperation(base, 'new_composition', { name: 'layered', timeline: 'layers' });
  if (made.ok) void made.result.meta?.fps?.toFixed();
  const gone = await (await requestOperation(base, 'delete_reference', { path: 'media/ref.mov' })).json();
  if (gone.ok) void ('unlinked' in gone.result ? gone.result.unlinked : gone.result.deleted).trim();
  const copied = await (await requestOperation(base, 'import_item', { project: 'p0123456789', kind: 'asset', name: 'title' })).json();
  if (copied.ok && 'assets' in copied.result) copied.result.assets.renamed.map(([a, b]) => a + b);
}
void compositions;
