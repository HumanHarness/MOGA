// The speech process's place on the computer's cores, by the engine's rule for decoding (engine/src/media/cpu.rs,
// #1822): below the Studio in priority, never on slower cores. Windows 11 throttles (EcoQoS) a process with no window
// once the app that started it is behind another: on BEAR-PC (i5-12600KF) the same transcription then ran on the 4
// efficiency cores only, 2.5 times slower on a short clip and 4 to 5 times on a long one (#2011). So the process opts
// out of that throttling while its lower priority leaves the cores to whatever the person is doing.
import os from 'node:os';
import { placeChildren } from '../ffmpeg.ts';
import { neverThrottled } from '../power-throttling.ts';

/** The Node flags the process needs to opt out: Windows' call is reached through Node's own FFI, an experiment that
 * older versions lack (they would refuse the flag). */
export const priorityFlags = (): string[] =>
  process.platform === 'win32' && process.allowedNodeEnvironmentFlags.has('--experimental-ffi')
    ? ['--experimental-ffi', '--disable-warning=ExperimentalWarning']
    : [];

/** Lowers this process and keeps it off the efficiency cores. Returns why the latter failed, if it did: transcribing
 * goes on all the same, as slow as the system makes it. */
export async function belowTheStudio(): Promise<string | undefined> {
  try {
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // a system may refuse it
  }
  const refused = neverThrottled();
  // the ffmpeg decoding the sound is a process of its own, which Windows throttles on its own: on BEAR-PC one sat on
  // the efficiency cores and read nothing for a minute while an export ran (#2103). It gets the same opt-out.
  if (process.platform === 'win32' && !refused) placeChildren((pid) => void neverThrottled(pid));
  return refused;
}
