import type { Dependency } from '../../core/tsx-dependencies.ts';

type End = Dependency['from'];
const keyOf = (end: End) => end.path + '/' + end.attr;

// Follow the chosen property, including all branches, without picking an arbitrary reader.
export function downstream(edges: readonly Dependency[], start: string) {
  const bySource = new Map<string, Dependency[]>();
  for (const e of edges) {
    const key = keyOf(e.from);
    if (!bySource.has(key)) bySource.set(key, []);
    bySource.get(key)!.push(e);
  }
  const queue = new Set([start]);
  const result: Dependency[] = [];
  for (const source of queue)
    for (const edge of bySource.get(source) ?? []) {
      result.push(edge);
      queue.add(keyOf(edge.to));
    }
  return result;
}

// Only a single, unambiguous chain fits on one line. Preserve file order in the list.
export function traceChain(edges: readonly Dependency[]) {
  const next = new Map<string, Dependency>();
  const targets = new Set<string>();
  for (const e of edges) {
    if (e.kind !== 'prop' || next.has(keyOf(e.from)) || targets.has(keyOf(e.to))) return null;
    next.set(keyOf(e.from), e);
    targets.add(keyOf(e.to));
  }
  const chain: Dependency[] = [];
  let current = edges.find((e) => !targets.has(keyOf(e.from)));
  while (current) {
    chain.push(current);
    current = next.get(keyOf(current.to));
  }
  return chain.length && chain.length === edges.length ? chain : null;
}
