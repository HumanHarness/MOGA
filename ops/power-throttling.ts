// Windows 11 holds a process it judges to be in the background to the efficiency cores (EcoQoS). On a computer whose
// other programs keep those cores busy, lowered work there waits while the performance cores stand idle: on BEAR-PC
// (i5-12600KF) an ffprobe of the Idle class read nothing for a minute (#2396). A process keeps its lower priority and
// opts out of that throttling, as the engine's decoding threads do (engine/src/media/cpu.rs, #1822).
import type { WrappedFunctionsFromDefinitions } from 'node:ffi';

const CALLS = {
  GetCurrentProcess: { arguments: [], return: 'pointer' },
  OpenProcess: { arguments: ['u32', 'i32', 'u32'], return: 'pointer' },
  CloseHandle: { arguments: ['pointer'], return: 'i32' },
  SetProcessInformation: { arguments: ['pointer', 'i32', 'buffer', 'u32'], return: 'i32' },
} as const;
type Kernel = WrappedFunctionsFromDefinitions<typeof CALLS>;

/** Windows' PROCESS_INFORMATION_CLASS ProcessPowerThrottling, and its PROCESS_POWER_THROTTLING_STATE's values. */
const POWER_THROTTLING = 4;
const VERSION = 1;
const EXECUTION_SPEED = 1;
/** PROCESS_SET_INFORMATION: what setting a child's throttling takes. */
const SET_INFORMATION = 0x0200;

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
