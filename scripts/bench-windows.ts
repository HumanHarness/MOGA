// A single kernel snapshot instead of starting and measuring a PowerShell process every 250 ms.
// Loaded on Windows only. SYSTEM_PROCESS_INFORMATION has the same layout on x64 and ARM64.
import { dlopen } from 'node:ffi';

const { functions: nt } = dlopen('ntdll.dll', {
  NtQuerySystemInformation: { arguments: ['u32', 'buffer', 'u32', 'buffer'], return: 'u32' },
});
const length = Buffer.alloc(4);
let buffer = Buffer.alloc(1024 * 1024);
type Usage = { parent: number; created: bigint; bytes: number; cpu: number };

/** Every process there is, by its id. */
function windowsProcesses() {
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
  return rows;
}

/** `root` and all it started, without `skip` and what that started. */
export function windowsTree(root: number, skip?: number, rows = windowsProcesses()) {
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
// `elsewhere` is what the processes outside the tree used, added up the same way. What the whole computer did less
// `seconds` is no measure of it: the end of a child that exits between two looks would count as another program's.
export function windowsUsage(skip?: number) {
  let last = windowsProcesses();
  const start = performance.now();
  let seconds = 0;
  let elsewhere = 0;
  // a child of ours stays ours when the one that started it has ended
  const ours = new Map<number, bigint>();
  return () => {
    const rows = windowsProcesses();
    const tree = windowsTree(process.pid, skip, rows);
    let bytes = 0;
    for (const [pid, row] of rows) {
      // process 0 is the cores' idle time
      if (!pid || pid === skip) continue;
      const old = last.get(pid);
      const used = row.cpu - (old?.created === row.created ? old.cpu : 0);
      if (tree.has(pid) || ours.get(pid) === row.created) {
        ours.set(pid, row.created);
        bytes += row.bytes;
        seconds += used;
      } else elsewhere += used;
    }
    last = rows;
    return { rss: bytes / 1048576, seconds, elsewhere, cores: seconds / ((performance.now() - start) / 1000) };
  };
}
