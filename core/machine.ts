// A state machine as a table: where each state may go. Every state that a value moves through (live sync's link,
// ops/live-link.ts; the params panel's sync, studio/features/params-sync.ts; a held value, studio/features/held-value.ts)
// keeps its table next to its type and moves only through `move`, so a move the table does not have is a bug that
// throws, said in one way, and the same table is what its TLA+ model checks (formal/). The design lint
// keeps it so (state/table, scripts/state-tables.ts).

/** Where each state may go. */
export type Table<S extends string> = { readonly [K in S]: readonly S[] };

/** A machine named `name` (said in its errors) over `table`. `log` hears a move the table does not have before it
 * throws. */
export function machine<S extends string>(name: string, table: Table<S>, log?: (msg: string) => void) {
  const can = (from: S, to: S) => table[from].includes(to);
  return {
    table,
    can,
    /** Checks the move from `from` to `to` (of `what`, when the machine runs for several things), and throws when the
     * table does not have it. */
    move(from: S, to: S, what?: string) {
      if (can(from, to)) return;
      const msg = `${name}${what ? ` (${what})` : ''}: cannot go from ${from} to ${to}`;
      log?.(msg);
      throw new Error(msg);
    },
  };
}
