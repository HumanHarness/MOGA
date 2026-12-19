// The project's lock (ops/history.ts exclusiveDir): who holds it, and when a waiter takes one as left behind (#2046).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lastingId } from './device.ts';

/** How often a held lock says it is still held, and how long without that before a waiter takes it as left behind (its
 * process ended). A change may take longer than the second (a site opened, a package fetched): only a lock that stopped
 * beating is broken, never one whose change is still going; and one whose process is still running only after hardMs. */
export const lockTiming = { beatMs: 5_000, staleMs: 30_000, hardMs: 10 * 60_000 };
/** Who holds a lock: its process, the computer it runs on (a project in a shared folder is locked from several), and a
 * token of that one hold. The computer is its MOGA home's lasting random id (ops/device.ts): a host name is shared by
 * WSL and the Windows it runs in, by cloned machines and by two Macs both called "MacBook-Pro" on one shared folder,
 * whose pids mean nothing to each other. Its name is kept for an older MOGA, which wrote a host and no machine, or
 * neither. */
export type Owner = { pid: number; token: string; host?: string; machine?: string };
/** This MOGA home's id; empty where there is none, or where it could not be saved: a lock then names no machine, and
 * is judged by its host and pid (a process of its own id would read as another computer's). */
function machineId(): string {
  try {
    return lastingId();
  } catch {
    return '';
  }
}
/** This computer's name; empty where there is none (the browser). */
function hostName(): string {
  try {
    return os.hostname();
  } catch {
    return '';
  }
}
export function ownerOf(lock: string): Owner | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(lock, 'owner'), 'utf8')) as Owner;
  } catch {
    // none yet (made a moment ago, or by an older MOGA), or released
    return null;
  }
}
/** Whether a process on this computer is still running; unknown (the browser has no processes) counts as running. */
export function running(pid: number): boolean {
  if (typeof process.kill !== 'function' || !pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}
/** Breaks a lock left behind: at once when its process, on this computer, is not running; with no beat for staleMs
 * when its process is gone and it named no computer; or with no beat for hardMs whatever (a process that stopped
 * answering, or one of another computer's syncing the folder, whose pid means nothing here). A process that is still
 * running but whose beat stalled (a long synchronous step, a long GC pause) keeps its lock until hardMs. The lock is renamed aside before it
 * is removed, so of two waiters that both found it left only one breaks it, and one that lost the race finds a new
 * holder's lock and puts it back. */
export function breakIfLeft(lock: string) {
  try {
    const idle = Date.now() - fs.statSync(lock).mtimeMs;
    const owner = ownerOf(lock);
    // a process of this computer that is no longer running holds nothing: its lock is taken once it has missed two
    // beats, not after staleMs (#2046). Another computer's (a shared folder), or one that named no computer, is judged
    // by its beat alone. The missed beats guard a machine copied with its MOGA home (a cloned VM), whose id is this
    // one's: a lock still beating is never taken on its pid.
    const here = owner?.machine ? owner.machine === machineId() : !!owner?.host && owner.host === hostName();
    const gone = here && idle > 2 * lockTiming.beatMs && owner!.pid !== process.pid && !running(owner!.pid);
    if (!gone && idle <= lockTiming.staleMs) return;
    // another machine id is another computer whatever its host name (two Macs of one name on a shared folder): a MOGA
    // home that could not save its id names none (machineId), so its locks are judged by host and pid above. The id is
    // the MOGA home's, so a lock left by another MOGA home on this same computer (another OS user, MOGA_HOME set, a
    // home made anew) is judged as another computer's too: once its process is gone it waits hardMs after its last
    // beat, not staleMs. That is the price: by host name and pid it cannot be told from another computer of this name,
    // whose stalled change would lose its lock after staleMs
    const elsewhere = owner?.machine ? !here : !!owner?.host && owner.host !== hostName();
    if (!gone && idle <= lockTiming.hardMs && owner && (elsewhere || (owner.pid !== process.pid && running(owner.pid)))) return;
    const aside = `${lock}.left-${crypto.randomBytes(4).toString('hex')}`;
    fs.renameSync(lock, aside);
    if (ownerOf(aside)?.token !== owner?.token) {
      // taken anew between the look and the rename: give it back
      try {
        fs.renameSync(aside, lock);
        return;
      } catch {
        // a third has taken the place; that one's holder lost nothing it can still use
      }
    }
    fs.rmSync(aside, { recursive: true, force: true });
  } catch {
    // released meanwhile, or another waiter broke it first
  }
}
/** A new hold of the lock by this process. */
export const newOwner = (): Owner => ({ pid: process.pid, token: crypto.randomBytes(6).toString('hex'), host: hostName(), machine: machineId() });
