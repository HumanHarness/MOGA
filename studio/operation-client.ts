import type { Download, FetchedMedia, PendingMedia } from '../core/library.ts';
import type { DownloadResult } from '../core/download-rpc.ts';
import { hc } from 'hono/client';
import type { OperationsApp, Reply, RpcInput, RpcName, RpcResults } from '../core/operation-rpc.ts';

/** Each project window supplies its current base; fetch is the desktop, tab or in-app transport installed by api.ts. */
export function requestOperation(
  base: string,
  name: 'fetch_media',
  input: RpcInput<'fetch_media'> & { list: true },
  signal?: AbortSignal,
): Promise<{ json(): Promise<Reply<PendingMedia[]>> }>;
export function requestOperation(
  base: string,
  name: 'fetch_media',
  input: RpcInput<'fetch_media'> & { list?: false },
  signal?: AbortSignal,
): Promise<{ json(): Promise<Reply<FetchedMedia[]>> }>;
export function requestOperation(
  base: string,
  name: 'downloads',
  input: { cancel?: undefined },
  signal?: AbortSignal,
): Promise<{ json(): Promise<Reply<Download[]>> }>;
export function requestOperation<Id extends string>(
  base: string,
  name: 'downloads',
  input: { cancel: Id },
  signal?: AbortSignal,
): Promise<{ json(): Promise<Reply<DownloadResult<Id>>> }>;
export function requestOperation<N extends RpcName>(
  base: string,
  name: N,
  input: RpcInput<N>,
  signal?: AbortSignal,
): Promise<{ json(): Promise<Reply<RpcResults[N]>> }>;
export function requestOperation<N extends RpcName>(base: string, name: N, input: RpcInput<N>, signal?: AbortSignal) {
  const routes: {
    [K in RpcName]: { $post(args: { json: RpcInput<K> }, options: { init: RequestInit }): Promise<{ json(): Promise<Reply<RpcResults[K]>> }> };
  } = hc<OperationsApp>(`${base}/api/ops`);
  return routes[name].$post({ json: input }, { init: { signal } });
}
