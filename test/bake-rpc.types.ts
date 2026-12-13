// Compile-only tests run by pnpm typecheck: the preview bake's inputs and results (core/bake-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

async function bakes(base: string) {
  // @ts-expect-error bake_status needs the composition
  void requestOperation(base, 'bake_status', { keys: true });
  // @ts-expect-error motion blur is full, fast or off
  void requestOperation(base, 'bake_status', { composition: 'main', motion: 'blurry' });
  // @ts-expect-error the seconds to bake are numbers
  void requestOperation(base, 'bake', { composition: 'main', seconds: ['0'] });
  const status = await (await requestOperation(base, 'bake_status', { composition: 'main', keys: true })).json();
  if (status.ok) void status.result.baked.map((s) => status.result.keys?.[s]);
  const baked = await (await requestOperation(base, 'bake', { composition: 'main', seconds: [0] })).json();
  if (baked.ok) void (baked.result.frameParts ? baked.result.frameParts.length : baked.result.ms.toFixed());
}
void bakes;
