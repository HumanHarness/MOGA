// Windows 11 holds a process it judges to be in the background to the efficiency cores (EcoQoS). On a computer whose
// other programs keep those cores busy, lowered work there waits while the performance cores stand idle: on BEAR-PC
// (i5-12600KF) an ffprobe of the Idle class read nothing for a minute (#2396). A process keeps its lower priority and
// opts out of that throttling, as the engine's decoding threads do (engine/src/media/cpu.rs, #1822).
// For a process below normal priority that is not enough. Windows still queues it on the efficiency cores and leaves it
// there when they are full: one still took 5.5 s on BEAR-PC, 84 % of it ready and waiting for a core, against 0.6 s at
// normal priority. Told to use the performance cores only, it took 0.6 s below normal too.
import type { WrappedFunctionsFromDefinitions } from 'node:ffi';

const CALLS = {
  GetCurrentProcess: { arguments: [], return: 'pointer' },
  OpenProcess: { arguments: ['u32', 'i32', 'u32'], return: 'pointer' },
  CloseHandle: { arguments: ['pointer'], return: 'i32' },
  SetProcessInformation: { arguments: ['pointer', 'i32', 'buffer', 'u32'], return: 'i32' },
  GetSystemCpuSetInformation: { arguments: ['buffer', 'u32', 'buffer', 'pointer', 'u32'], return: 'i32' },
  SetProcessDefaultCpuSets: { arguments: ['pointer', 'buffer', 'u32'], return: 'i32' },
  GetConsoleCP: { arguments: [], return: 'u32' },
} as const;
type Kernel = WrappedFunctionsFromDefinitions<typeof CALLS>;

/** Windows' PROCESS_INFORMATION_CLASS ProcessPowerThrottling, and its PROCESS_POWER_THROTTLING_STATE's values. */
const POWER_THROTTLING = 4;
const VERSION = 1;
const EXECUTION_SPEED = 1;
/** PROCESS_SET_INFORMATION: what setting a child's throttling takes. */
const SET_INFORMATION = 0x0200;
/** PROCESS_SET_LIMITED_INFORMATION: what choosing its cores takes. */
const SET_LIMITED_INFORMATION = 0x2000;

let kernel: Kernel | undefined;
let state: Buffer;

/** Windows' calls, reached through Node's own FFI: an experiment, so a Node without it throws here. */
function windows(): Kernel {
  if (kernel) return kernel;
  const ffi = process.getBuiltinModule('node:ffi') as typeof import('node:ffi') | undefined;
  if (!ffi) throw new Error('this Node has no FFI');
  // the bit in the control mask and not in the state: the system never throttles the process's speed
  state = Buffer.alloc(12);
  state.writeUInt32LE(VERSION, 0);
  state.writeUInt32LE(EXECUTION_SPEED, 4);
  kernel = ffi.dlopen('kernel32.dll', CALLS).functions;
  return kernel;
}

/** Takes a process (`pid`, or this one) off power throttling, whatever its priority. Returns why not, if Windows or Node
 * refuses: its work goes on all the same, as slow as the system makes it. Nothing to do on another system. */
export function neverThrottled(pid?: number): string | undefined {
  if (process.platform !== 'win32') return;
  try {
    const k = windows();
    if (pid === undefined) return k.SetProcessInformation(k.GetCurrentProcess(), POWER_THROTTLING, state, state.length) ? undefined : 'Windows refused it';
    const child = k.OpenProcess(SET_INFORMATION, 0, pid);
    if (!child) return; // gone already
    try {
      return k.SetProcessInformation(child, POWER_THROTTLING, state, state.length) ? undefined : 'Windows refused it';
    } finally {
      k.CloseHandle(child);
    }
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export type Core = { id: number; speed: number };
/** The cores in what GetSystemCpuSetInformation filled in: each entry says its own length. `speed` is Windows'
 * EfficiencyClass, higher for a faster core. */
export function coresIn(sets: Buffer): Core[] {
  const cores: Core[] = [];
  for (let at = 0; at + 20 <= sets.length; at += sets.readUInt32LE(at)) {
    if (sets.readUInt32LE(at) < 20) break;
    cores.push({ id: sets.readUInt32LE(at + 8), speed: sets.readUInt8(at + 18) });
  }
  return cores;
}

/** The cores a lowered process is kept to, or none where it may use them all: on a computer whose cores are alike, and
 * where the fast ones are fewer than half, as in a thin laptop, since the drawing thread needs those. */
export function fastCores(cores: Core[]): number[] {
  const top = Math.max(...cores.map((c) => c.speed));
  const fast = cores.filter((c) => c.speed === top);
  return fast.length < cores.length && fast.length * 2 >= cores.length ? fast.map((c) => c.id) : [];
}

let fast: Buffer | undefined;
/** Keeps a child to the performance cores where the computer has enough of them. Returns why not, if refused. */
export function onFastCores(pid: number): string | undefined {
  if (process.platform !== 'win32') return;
  try {
    const k = windows();
    if (!fast) {
      const length = Buffer.alloc(4);
      const all = 0n; // of the whole computer, not of one process
      k.GetSystemCpuSetInformation(Buffer.alloc(0), 0, length, all, 0);
      const sets = Buffer.alloc(length.readUInt32LE());
      if (!k.GetSystemCpuSetInformation(sets, sets.length, length, all, 0)) return 'Windows did not say which cores are fast';
      const ids = fastCores(coresIn(sets));
      fast = Buffer.alloc(ids.length * 4);
      ids.forEach((id, i) => fast!.writeUInt32LE(id, i * 4));
    }
    if (!fast.length) return;
    const child = k.OpenProcess(SET_LIMITED_INFORMATION, 0, pid);
    if (!child) return; // gone already
    try {
      return k.SetProcessDefaultCpuSets(child, fast, fast.length / 4) ? undefined : 'Windows refused the cores';
    } finally {
      k.CloseHandle(child);
    }
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

let shared: boolean | undefined;
/** Whether this process has a console, seen or not, that a child can share. A child hidden with `windowsHide` gets one
 * of its own instead, run by a process Windows starts for it (conhost). That one takes over the child's lower priority
 * but not its cores, and the child waits for it before it does anything: with the efficiency cores full a still took
 * 2.3 s with a console of its own and 0.6 s with a shared one. The app's server has a hidden one (NSH starts it with
 * CREATE_NO_WINDOW), a server in a terminal has the terminal. Without any, a child not hidden would open a window. */
export function hasConsole(): boolean {
  if (process.platform !== 'win32') return false;
  try {
    return (shared ??= windows().GetConsoleCP() !== 0);
  } catch {
    return false;
  }
}
