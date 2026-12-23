// A single kernel snapshot instead of starting and measuring a PowerShell process every 250 ms.
// Loaded on Windows only. SYSTEM_PROCESS_INFORMATION has the same layout on x64 and ARM64.
import { dlopen } from 'node:ffi';

const { functions: nt } = dlopen('ntdll.dll', {
  NtQuerySystemInformation: { arguments: ['u32', 'buffer', 'u32', 'buffer'], return: 'u32' },
});
const length = Buffer.alloc(4);
let buffer = Buffer.alloc(1024 * 1024);
type Usage = { parent: number; created: bigint; bytes: number; cpu: number };

/** `root` and all it started, without `skip` and what that started. */
export function windowsTree(root: number, skip?: number) {
  if (process.arch !== 'x64' && process.arch !== 'arm64') throw new Error('bench needs 64-bit Windows');
  for (;;) {
    const status = nt.NtQuerySystemInformation(5, buffer, buffer.length, length);
    if (!status) break;
    if (status !== 0xc0000004) throw new Error(`process snapshot failed: 0x${status.toString(16)}`);
    buffer = Buffer.alloc(Math.max(buffer.length * 2, length.readUInt32LE()));
  }
  const rows = new Map<number, Usage>();
  const data = buffer.subarray(0, length.readUInt32LE());
  for (let at = 0; ;) {
    const next = data.readUInt32LE(at);
    // UniqueProcessId, InheritedFromUniqueProcessId, CreateTime, WorkingSetSize and user + kernel time (100 ns).
    rows.set(data.readUInt32LE(at + 80), {
      parent: data.readUInt32LE(at + 88),
      created: data.readBigUInt64LE(at + 32),
      bytes: Number(data.readBigUInt64LE(at + 144)),
      cpu: Number(data.readBigUInt64LE(at + 40) + data.readBigUInt64LE(at + 48)) / 1e7,
    });
    if (!next) break;
    at += next;
  }
  const self = rows.get(root);
  if (!self?.bytes) throw new Error(`missing working set for PID ${root}`);
  const tree = new Map([[root, self]]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, row] of rows) {
      const parent = tree.get(row.parent);
      if (parent && pid !== skip && row.created >= parent.created && !tree.has(pid)) {
        tree.set(pid, row);
        grew = true;
      }
    }
  }
  return tree;
}

// Sum deltas while each child is alive. Subtracting two tree totals loses the CPU of children that exited.
export function windowsUsage(skip?: number) {
  let last = windowsTree(process.pid, skip);
  const start = performance.now();
  let seconds = 0;
  return () => {
    const tree = windowsTree(process.pid, skip);
    let bytes = 0;
    for (const [pid, row] of tree) {
      bytes += row.bytes;
      const old = last.get(pid);
      seconds += row.cpu - (old?.created === row.created ? old.cpu : 0);
    }
    last = tree;
    return { rss: bytes / 1048576, seconds, cores: seconds / ((performance.now() - start) / 1000) };
  };
}
