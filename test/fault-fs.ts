// Loaded with `node --import` into a child process that runs one MOGA operation: makes one chosen file system call fail
// the way a full disk or a dying disk does, or ends the process right there as a crash does (issue #2046). Which call
// is in MOGA_FAULT, JSON:
//   { call, match, nth?, when?, action, keep?, readOnly?, every? }
//   call:   writeFileSync | appendFileSync | renameSync | writeSync | fsyncSync | fdatasyncSync | rmSync
//   match:  a regular expression on the path, written with / on every system (for writeSync/fsyncSync/fdatasyncSync, the path the descriptor was opened on)
//   nth:    the nth matching call (1 first)
//   when:   'before' (default) or 'after' the real call
//   action: 'kill' (SIGKILL, nothing more runs) | 'ENOSPC' | 'EIO' | 'EPERM'
//   readOnly: for fsyncSync/fdatasyncSync: only on a descriptor opened for reading alone, as Windows refuses to
//           flush one (FlushFileBuffers needs write access)
//   every:  every matching call fails, not only the nth (a rule of the system, not one failing write)
//   keep:   for writeFileSync/appendFileSync/writeSync before the fault: the share of the bytes that reach the file
//           first (0..1), as a write cut short by a full disk or a kill leaves them
// Every call it sees is appended to MOGA_FAULT_TRACE when set, its path with / too, so a test can show the order of the writes.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';

type Fault = {
  call: string;
  match: string;
  nth?: number;
  when?: 'before' | 'after';
  action: 'kill' | 'ENOSPC' | 'EIO' | 'EPERM';
  keep?: number;
  readOnly?: boolean;
  every?: boolean;
};
const fault = process.env.MOGA_FAULT ? (JSON.parse(process.env.MOGA_FAULT) as Fault) : null;
const trace = process.env.MOGA_FAULT_TRACE;
const re = fault ? new RegExp(fault.match) : null;
let seen = 0;
const fds = new Map<number, string>();
/** The descriptors opened for reading alone ('r', the default). */
const readOnly = new Set<number>();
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
const ERRNO = { ENOSPC: [-28, 'no space left on device'], EIO: [-5, 'i/o error'], EPERM: [-1, 'operation not permitted'] } as const;
const errno = (code: keyof typeof ERRNO, call: string, p: string) =>
  Object.assign(new Error(`${code}: ${ERRNO[code][1]}, ${call} '${p}'`), {
    code,
    errno: ERRNO[code][0],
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
  throw errno(fault!.action as keyof typeof ERRNO, call, p);
}

function wrap(call: keyof typeof real, pathOf: (args: unknown[]) => string | undefined, cut?: (args: unknown[]) => void) {
  const f = real[call] as (...a: unknown[]) => unknown;
  (fs as unknown as Record<string, unknown>)[call] = function (this: unknown, ...args: unknown[]) {
    if (tracing) return f.apply(this, args);
    const p = (pathOf(args) ?? '').replaceAll(path.sep, '/');
    const hit =
      fault &&
      fault.call === call &&
      re!.test(p) &&
      (!fault.readOnly || (typeof args[0] === 'number' && readOnly.has(args[0]))) &&
      (++seen === (fault.nth ?? 1) || !!fault.every);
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
  if (args[1] === undefined || args[1] === 'r' || args[1] === fs.constants.O_RDONLY) readOnly.add(fd);
  return fd;
};
(fs as unknown as Record<string, unknown>).closeSync = function (this: unknown, fd: number) {
  fds.delete(fd);
  readOnly.delete(fd);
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
