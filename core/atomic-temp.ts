/** A body written beside its file before it is renamed over it, which a killed write leaves behind: ops/write-atomic.ts
 * `<file>.<pid>.<random>.tmp`, and history's store `<hash>.<pid>-<hex>.tmp` (ops/history.ts putObject). Never a
 * project's file: not synced (ops/sync-kinds.ts), not recorded, and swept once it is a minute old
 * (ops/history-files.ts sweepTemps). */
export const ATOMIC_TEMP = /\.\d+\.[a-z0-9]+\.tmp$|\.\d+-[0-9a-f]{6}\.tmp$/;
