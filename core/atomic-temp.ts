/** A body written beside its file before it is renamed over it, which a killed write leaves behind:
 * `<file>.moga-<pid>-<random>.tmp` (ops/write-atomic.ts tempBeside: writeFileAtomic's, history's store's, and a file an
 * operation replaced, kept aside until its commit lands). Never a project's file: not synced (ops/sync-kinds.ts), not
 * recorded, and swept once its process is gone (ops/history-files.ts sweepTemps). The marker is MOGA's own, so a
 * person's `take.2024.v1.tmp` is never taken for one. */
export const ATOMIC_TEMP = /\.moga-\d+-[0-9a-z]+\.tmp$/;
/** The process that wrote a temporary file, from its name. */
export const tempPid = (name: string): number => Number(/\.moga-(\d+)-[0-9a-z]+\.tmp$/.exec(name)?.[1] ?? 0);
/** History's store's temporary body before the marker, `<hash>.<pid>-<hex>.tmp`: recognised only in history/objects. */
export const OLD_STORE_TEMP = /^[0-9a-f]{64}\.\d+-[0-9a-f]{6}\.tmp$/;
/** Media still being copied in (<name>.part-<pid>) or an old folder a replace moved aside (<name>.old-<pid>), a file or a
 * folder with what is in it: ops/rel.ts halfCopy, as a project path. */
export const HALF_COPY = /^media\/(?:[^/]+\/)*[^/]*\.(?:part|old)-\d+(?:\/|$)/;
