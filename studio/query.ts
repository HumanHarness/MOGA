// What the Studio fetches from MOGA and MOGA Hub and shows again and again (the start screen's projects, the
// Marketplace's projects, the person's cloud projects and packages), kept in one cache: TanStack Query's core
// (docs/decisions/studio.md#query-cache). An answer is shown at once the next time it is asked for and asked again only
// once it is older than its staleTime; asks for the same key at the same time share one request; a list read page by
// page keeps its pages. NSH has no adapter, so an observer writes its result into a signal here: the UI reads
// `q.data()`, `q.pending()` (nothing to show yet: draw a skeleton) and `q.error()`, and never subscribes itself, so
// no effect is needed (the observers live as long as the app, one per list on screen).
import { InfiniteQueryObserver, QueryClient, QueryObserver, type InfiniteData, type QueryKey } from '@tanstack/query-core';
import { batch, signal, type Accessor } from 'nsh';

/** How long an answer counts as fresh: the start screen shown again within it asks for nothing. */
export const FRESH = 60_000;

export const queries = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: FRESH,
      // kept half an hour after the last list showing it went (one per app here, so in practice: kept)
      gcTime: 30 * 60_000,
      // once, and only when nothing answered (the network): an error MOGA answered with (it carries a ref) would only come again
      retry: (failures, e) => failures < 1 && !(e as { ref?: string }).ref,
      // the Studio asks when a screen shows (fresh()), not on focus: a window coming forward asks nothing
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});

export type Cached<T> = {
  /** The latest answer, undefined before the first. */
  data: Accessor<T | undefined>;
  /** Nothing to show yet: the first answer is on its way (a skeleton shows). */
  pending: Accessor<boolean>;
  /** Asking again with something already shown. */
  refreshing: Accessor<boolean>;
  error: Accessor<Error | null>;
  /** Asks if there is no answer yet or it is older than its staleTime (a screen showing again); `force`: whatever its
   * age. Nothing is asked before the first call: a list made as a module loads waits for the screen that shows it. */
  fresh(force?: boolean): void;
  /** Points it at another key (a filter, a space picked) read with fn; a key asked before shows its answer at once. */
  to(key: QueryKey, fn: () => Promise<T>): void;
  /** Writes an answer here (one the person's own act made), with no request. */
  put(value: T): void;
};

type Shown<T> = { data: T | undefined; pending: boolean; refreshing: boolean; error: Error | null; more: boolean; loadingMore: boolean };
const NOTHING: Shown<never> = { data: undefined, pending: true, refreshing: false, error: null, more: false, loadingMore: false };

/** An observer started on first use, its result mirrored into a signal. */
function watched<O extends QueryObserver<any, Error, any, any, any>>(make: (enabled: boolean) => O, read: (o: O) => Shown<any>) {
  const obs = make(false);
  const shown = signal<Shown<any>>(NOTHING, { equals: false });
  const write = () => batch(() => shown.set(read(obs)));
  let started = false;
  const start = () => {
    if (started) return false;
    started = true;
    obs.subscribe(write);
    return true;
  };
  return { obs, shown, write, start };
}

/** One list the Studio shows, read with fn under key. */
export function cached<T>(key: QueryKey, fn: () => Promise<T>, o: { staleTime?: number } = {}): Cached<T> {
  const stale = o.staleTime ?? FRESH;
  let current = { key, fn };
  const options = (enabled: boolean) => ({ queryKey: current.key, queryFn: () => current.fn(), staleTime: stale, enabled });
  const w = watched(
    () => new QueryObserver<T, Error>(queries, options(false)),
    (obs) => {
      const r = obs.getCurrentResult();
      return { ...NOTHING, data: r.data, pending: r.data === undefined && !r.error, refreshing: r.data !== undefined && r.isFetching, error: r.error };
    },
  );
  return {
    data: () => w.shown().data,
    pending: () => w.shown().pending,
    refreshing: () => w.shown().refreshing,
    error: () => w.shown().error,
    fresh(force) {
      // enabling it asks when there is no fresh answer (and only then: once it is in flight, nothing more is asked)
      if (w.start()) w.obs.setOptions(options(true));
      const q = w.obs.getCurrentQuery();
      if (force || (q.state.fetchStatus === 'idle' && (q.state.data === undefined || q.isStaleByTime(stale))))
        void w.obs.refetch({ cancelRefetch: false }).catch(() => {});
      w.write();
    },
    to(k, f) {
      current = { key: k, fn: f };
      w.start();
      w.obs.setOptions(options(true));
      w.write();
    },
    put(value) {
      queries.setQueryData(current.key, value);
      w.write();
    },
  };
}

export type Paged<T> = {
  data: Accessor<T[] | undefined>;
  pending: Accessor<boolean>;
  refreshing: Accessor<boolean>;
  error: Accessor<Error | null>;
  /** Another page is there to ask for. */
  more: Accessor<boolean>;
  /** The next page on its way. */
  loadingMore: Accessor<boolean>;
  /** Asks for the next page. */
  next(): void;
  /** As Cached's: every page kept is asked again. */
  fresh(force?: boolean): void;
  /** Points it at another key, its pages read with page(offset). */
  to(key: QueryKey, page: (offset: number) => Promise<T[]>): void;
};

/** A list read a page at a time (offset, a page of `limit`): its pages kept together under key; a page shorter than
 * limit is the last. */
export function paged<T>(key: QueryKey, page: (offset: number) => Promise<T[]>, limit: number): Paged<T> {
  let current = { key, page };
  const options = (enabled: boolean) => ({
    queryKey: current.key,
    queryFn: ({ pageParam }: { pageParam: number }) => current.page(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last: T[], all: T[][]) => (last.length < limit ? undefined : all.reduce((n, p) => n + p.length, 0)),
    staleTime: FRESH,
    enabled,
  });
  const w = watched(
    () => new InfiniteQueryObserver<T[], Error, InfiniteData<T[]>, QueryKey, number>(queries, options(false)),
    (obs) => {
      const r = obs.getCurrentResult();
      return {
        data: r.data?.pages.flat(),
        pending: r.data === undefined && !r.error,
        refreshing: r.data !== undefined && r.isFetching && !r.isFetchingNextPage,
        error: r.error,
        more: r.hasNextPage,
        loadingMore: r.isFetchingNextPage,
      };
    },
  );
  return {
    data: () => w.shown().data,
    pending: () => w.shown().pending,
    refreshing: () => w.shown().refreshing,
    error: () => w.shown().error,
    more: () => w.shown().more,
    loadingMore: () => w.shown().loadingMore,
    next() {
      const r = w.obs.getCurrentResult();
      if (r.hasNextPage && !r.isFetching) void w.obs.fetchNextPage().catch(() => {});
    },
    fresh(force) {
      if (w.start()) w.obs.setOptions(options(true));
      const q = w.obs.getCurrentQuery();
      if (force || (q.state.fetchStatus === 'idle' && (q.state.data === undefined || q.isStaleByTime(FRESH))))
        void w.obs.refetch({ cancelRefetch: false }).catch(() => {});
      w.write();
    },
    to(k, f) {
      current = { key: k, page: f };
      w.start();
      w.obs.setOptions(options(true));
      w.write();
    },
  };
}

/** Reads key through the cache: an answer younger than staleTime comes from it, else fn is asked, once however many ask
 * at the same time. For a list kept in a component's own signals (the Marketplace's searches, a package's page). */
export const ask = <T>(key: QueryKey, fn: () => Promise<T>, staleTime = FRESH): Promise<T> => queries.fetchQuery({ queryKey: key, queryFn: fn, staleTime });

/** The answer kept for key, fresh or not: shown at once while ask() brings a fresh one. */
export const kept = <T>(key: QueryKey): T | undefined => queries.getQueryData<T>(key);

/** The hub_ and cloud_ operations that change none of the lists: the reads, an import (it only counts a download) and
 * the start of a sign-in (its check changes who is signed in). Any other one does. */
const READS = new Set([
  'hub_import',
  'hub_sign_in',
  'hub_search',
  'hub_info',
  'hub_items',
  'hub_mine',
  'hub_favorites',
  'hub_hot_tags',
  'hub_me',
  'hub_orgs',
  'hub_org',
  'hub_outdated',
  'cloud_projects',
  'cloud_sync_status',
]);

/** After an operation succeeded: one that changed the Hub or the cloud (publishing, a favorite, signing in or out, an
 * organization, a cloud save or move) makes everything read from them stale, so the lists on screen ask again now and
 * the others when they next show, instead of showing what one just changed for up to a minute. */
export function afterOp(name: string) {
  if (['tag_note', 'add_note', 'note', 'undo', 'redo', 'restore'].includes(name)) queries.removeQueries({ queryKey: ['feedback-tags'] });
  if (!/^(hub|cloud)_/.test(name) || READS.has(name)) return;
  void queries.invalidateQueries();
}
