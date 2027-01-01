// What a process on macOS holds, from the kernel. Loaded on macOS only.
import { dlopen } from 'node:ffi';

const { functions: sys } = dlopen('/usr/lib/libSystem.B.dylib', {
  proc_pid_rusage: { arguments: ['i32', 'i32', 'buffer'], return: 'i32' },
});
const usage = Buffer.alloc(512);

/** A process's physical footprint in bytes, as Activity Monitor and `footprint` give it: what it shares with the GPU and
 * what was compressed count, pages of a file it only maps do not. 0 once it has ended. The resident size `ps` gives
 * leaves the GPU's out: a play that held 1472 MiB showed 403 (#2381). */
export function footprint(pid: number): number {
  // rusage_info_v0: a UUID of 16 bytes, then 64-bit fields, the eighth ri_phys_footprint
  return sys.proc_pid_rusage(pid, 0, usage) === 0 ? Number(usage.readBigUInt64LE(72)) : 0;
}
