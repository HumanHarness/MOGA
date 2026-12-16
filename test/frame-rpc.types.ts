// Compile-only tests run by pnpm typecheck: the frames batch's inputs and results (core/frame-rpc.ts), beside
// test/operation-rpc.types.ts, which holds the earlier batches.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// the largest card the feedback toolbar asks for, and what a ref opens as, stay what ops/ cuts and answers
const sameCut: Same<typeof import('../core/frame-rpc.ts').MAX_CUT, typeof import('../ops/still-cut.ts').MAX_CUT> = true;
const sameOpened: Same<import('../core/frame-rpc.ts').OpenedRef, ReturnType<typeof import('../ops/refs.ts').open>> = true;
// the widths a card asks a cover for stay the ones ops/covers.ts shrinks to
const sameWidths: Same<(typeof import('../core/frame-rpc.ts').COVER_WIDTH.enum)[number], import('../ops/covers.ts').CoverWidth> = true;
void [sameCut, sameOpened, sameWidths];

async function frames(base: string) {
  // @ts-expect-error a still needs its times
  void requestOperation(base, 'still', { composition: 'main' });
  // @ts-expect-error a cover is 320 or 640 pixels wide
  void requestOperation(base, 'still', { composition: 'main', t: [1], cover: true, width: 500 });
  // @ts-expect-error crop is a boolean
  void requestOperation(base, 'reference_frame', { reference: 'references/a.mp4', crop: 'yes' });
  // @ts-expect-error a component preview names its tag
  void requestOperation(base, 'preview_component', { frames: 2 });
  // @ts-expect-error a cut gives the size it is drawn at
  void requestOperation(base, 'cut_still', { file: 'out/a.png', cuts: [{ x: 0, y: 0, w: 1, h: 1 }] });
  // @ts-expect-error a ref is text
  void requestOperation(base, 'lookup', { ref: 7 });
  const drawn = await (await requestOperation(base, 'still', { composition: 'main', t: [1, '12f'] })).json();
  if (drawn.ok) drawn.result.map((s) => s.file.trim() + s.frame.toFixed());
  const cards = await (await requestOperation(base, 'cut_still', { file: 'out/a.png', cuts: [{ x: 0, y: 0, w: 1, h: 1, width: 8, height: 8 }] })).json();
  if (cards.ok) cards.result.map((c) => c.file.trim());
  const opened = await (await requestOperation(base, 'lookup', { ref: 'composition:main' })).json();
  if (opened.ok) void (Array.isArray(opened.result) ? opened.result.map((r) => r.kind) : opened.result.title.trim());
  const preview = await (await requestOperation(base, 'preview_component', { tag: 'price-ticker' })).json();
  // @ts-expect-error a preview answers its frames, not a file
  if (preview.ok) void preview.result.file;
}
void frames;
