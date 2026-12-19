// Loaded with `node --import` into a child process that runs one MOGA operation: makes one chosen file system call fail
// the way a full disk or a dying disk does, or ends the process right there as a crash does (issue #2046). Which call
// is in MOGA_FAULT, JSON:
//   { call, match, nth?, when?, action, keep? }
//   call:   writeFileSync | appendFileSync | renameSync | writeSync | fsyncSync | fdatasyncSync | rmSync
//   match:  a regular expression on the path (for writeSync/fsyncSync/fdatasyncSync, the path the descriptor was opened on)
//   nth:    the nth matching call (1 first)
//   when:   'before' (default) or 'after' the real call
//   action: 'kill' (SIGKILL, nothing more runs) | 'ENOSPC' | 'EIO'
//   keep:   for writeFileSync/appendFileSync/writeSync before the fault: the share of the bytes that reach the file
//           first (0..1), as a write cut short by a full disk or a kill leaves them
// Every call it sees is appended to MOGA_FAULT_TRACE when set, so a test can show the order of the writes.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

type Fault = {
  call: string;
  match: string;
  nth?: number;
  when?: 'before' | 'after';
  action: 'kill' | 'ENOSPC' | 'EIO';
  keep?: number;
};
const fault = process.env.MOGA_FAULT ? (JSON.parse(process.env.MOGA_FAULT) as Fault) : null;
const trace = process.env.MOGA_FAULT_TRACE;
const re = fault ? new RegExp(fault.match) : null;
let seen = 0;
const fds = new Map<number, string>();
const real = {
  openSync: fs.openSync,
  closeSync: fs.closeSync,
  writeFileSync: fs.writeFileSync,
  appendFileSync: fs.appendFileSync,
  renameSync: fs.renameSync,
  writeSync: fs.writeSync,
  fsyncSync: fs.fsyncSync,
  fdatasyncSync: fs.fdatasyncSync,
  rmSync: fs.rmSync,
};
// the trace is written with the real calls, which call the wrapped ones inside Node: not traced again
let tracing = false;
const note = (line: string) => {
  if (!trace || tracing) return;
  tracing = true;
  try {
    real.appendFileSync(trace, line + '\n');
  } finally {
    tracing = false;
  }
};
const errno = (code: 'ENOSPC' | 'EIO', call: string, p: string) =>
  Object.assign(new Error(`${code}: ${code === 'ENOSPC' ? 'no space left on device' : 'i/o error'}, ${call} '${p}'`), {
    code,
    errno: code === 'ENOSPC' ? -28 : -5,
    syscall: call.replace(/Sync$/, ''),
    path: p,
  });
const bytes = (d: unknown): Buffer => (typeof d === 'string' ? Buffer.from(d) : Buffer.from(d as Uint8Array));

function strike(call: string, p: string, partial?: () => void) {
  if (fault?.action === 'kill') {
    partial?.();
    note(`KILL ${call} ${p}`);
    process.kill(process.pid, 'SIGKILL');
    // SIGKILL is not delivered synchronously everywhere: never run on
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000);
  }
  partial?.();
  note(`${fault!.action} ${call} ${p}`);
  throw errno(fault!.action as 'ENOSPC' | 'EIO', call, p);
}

function wrap(call: keyof typeof real, pathOf: (args: unknown[]) => string | undefined, cut?: (args: unknown[]) => void) {
  const f = real[call] as (...a: unknown[]) => unknown;
  (fs as unknown as Record<string, unknown>)[call] = function (this: unknown, ...args: unknown[]) {
    if (tracing) return f.apply(this, args);
    const p = pathOf(args) ?? '';
    const hit = fault && fault.call === call && re!.test(p) && ++seen === (fault.nth ?? 1);
    note(`${call} ${p}`);
    if (hit && (fault.when ?? 'before') === 'before') strike(call, p, fault.keep !== undefined && cut ? () => cut(args) : undefined);
    const r = f.apply(this, args);
    if (hit && fault.when === 'after') strike(call, p);
    return r;
  };
}

const named = (a: unknown[]) => (typeof a[0] === 'string' ? a[0] : typeof a[0] === 'number' ? fds.get(a[0]) : undefined);
(fs as unknown as Record<string, unknown>).openSync = function (this: unknown, ...args: unknown[]) {
  const fd = (real.openSync as (...a: unknown[]) => number).apply(this, args);
  if (typeof args[0] === 'string') fds.set(fd, args[0]);
  return fd;
};
(fs as unknown as Record<string, unknown>).closeSync = function (this: unknown, fd: number) {
  fds.delete(fd);
  return real.closeSync(fd);
};
// the bytes that reach the file before the fault: writeFileSync truncates first ('w'), appendFileSync adds
wrap('writeFileSync', named, (a) => {
  const b = bytes(a[1]);
  real.writeFileSync(a[0] as string, b.subarray(0, Math.floor(b.length * fault!.keep!)));
});
wrap('appendFileSync', named, (a) => {
  const b = bytes(a[1]);
  real.appendFileSync(a[0] as string, b.subarray(0, Math.floor(b.length * fault!.keep!)));
});
wrap('writeSync', named, (a) => {
  const b = bytes(a[1]);
  real.writeSync(a[0] as number, b.subarray(0, Math.floor(b.length * fault!.keep!)));
});
wrap('renameSync', named);
wrap('fsyncSync', named);
wrap('fdatasyncSync', named);
wrap('rmSync', named);
syncBuiltinESMExports();
