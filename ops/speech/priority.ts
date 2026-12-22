// The speech process's place on the computer's cores, by the engine's rule for decoding (engine/src/media/cpu.rs,
// #1822): below the Studio in priority, never on slower cores. Windows 11 throttles (EcoQoS) a process with no window
// once the app that started it is behind another: on BEAR-PC (i5-12600KF) the same transcription then ran on the 4
// efficiency cores only, 2.5 times slower on a short clip and 4 to 5 times on a long one (#2011). So the process opts
// out of that throttling while its lower priority leaves the cores to whatever the person is doing.
import os from 'node:os';
import { placeChildren } from '../ffmpeg.ts';

type Ffi = {
  dlopen(library: string, functions: Record<string, { arguments: string[]; return: string }>): { functions: Record<string, (...args: unknown[]) => unknown> };
};

/** The Node flags the process needs to opt out: Windows' call is reached through Node's own FFI, an experiment that
 * older versions lack (they would refuse the flag). */
export const priorityFlags = (): string[] =>
  process.platform === 'win32' && process.allowedNodeEnvironmentFlags.has('--experimental-ffi')
    ? ['--experimental-ffi', '--disable-warning=ExperimentalWarning']
    : [];

/** Windows' PROCESS_INFORMATION_CLASS ProcessPowerThrottling, and its PROCESS_POWER_THROTTLING_STATE's values. */
const POWER_THROTTLING = 4;
const VERSION = 1;
const EXECUTION_SPEED = 1;
/** PROCESS_SET_INFORMATION: what setting a child's throttling takes. */
const SET_INFORMATION = 0x0200;

/** Lowers this process and keeps it off the efficiency cores. Returns why the latter failed, if it did: transcribing
 * goes on all the same, as slow as the system makes it. */
export async function belowTheStudio(): Promise<string | undefined> {
  try {
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // a system may refuse it
  }
  if (process.platform !== 'win32') return;
  try {
    const name = 'node:ffi';
    const ffi = (await import(name)) as Ffi;
    const { functions: kernel } = ffi.dlopen('kernel32.dll', {
      GetCurrentProcess: { arguments: [], return: 'pointer' },
      OpenProcess: { arguments: ['u32', 'i32', 'u32'], return: 'pointer' },
      CloseHandle: { arguments: ['pointer'], return: 'i32' },
      SetProcessInformation: { arguments: ['pointer', 'i32', 'buffer', 'u32'], return: 'i32' },
    });
    // the bit in the control mask and not in the state: the system never throttles this process's speed
    const state = Buffer.alloc(12);
    state.writeUInt32LE(VERSION, 0);
    state.writeUInt32LE(EXECUTION_SPEED, 4);
    if (!kernel.SetProcessInformation!(kernel.GetCurrentProcess!(), POWER_THROTTLING, state, state.length)) return 'Windows refused it';
    // the ffmpeg decoding the sound is a process of its own, which Windows throttles on its own: on BEAR-PC one sat on
    // the efficiency cores and read nothing for a minute while an export ran (#2103). It gets the same opt-out.
    placeChildren((pid) => {
      const child = kernel.OpenProcess!(SET_INFORMATION, 0, pid);
      if (!child) return; // gone already
      kernel.SetProcessInformation!(child, POWER_THROTTLING, state, state.length);
      kernel.CloseHandle!(child);
    });
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
