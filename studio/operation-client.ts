import { hc } from 'hono/client';
import type { OperationsApp, Reply, RpcInput, RpcName, RpcResults } from '../core/operation-rpc.ts';

/** Each project window supplies its current base; fetch is the desktop, tab or in-app transport installed by api.ts. */
export function requestOperation<N extends RpcName>(base: string, name: N, input: RpcInput<N>, signal?: AbortSignal) {
  const routes: {
    [K in RpcName]: { $post(args: { json: RpcInput<K> }, options: { init: RequestInit }): Promise<{ json(): Promise<Reply<RpcResults[K]>> }> };
  } = hc<OperationsApp>(`${base}/api/ops`);
  return routes[name].$post({ json: input }, { init: { signal } });
}
