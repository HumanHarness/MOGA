// This device (docs/decisions/sync.md#devices): a lasting id and a name a person recognises ("MacBook-Pro", "Chrome ·
// macOS"), kept in the MOGA home. Every commit in the version history says which device made it, so a project synced
// across computers still tells whose change was whose, and from where.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Device = { id: string; name: string };

const home = () => process.env.MOGA_HOME || path.join(os.homedir(), '.moga');
let known: Device | null = null;
/** Whether known is kept in the MOGA home: false while it could not be saved (a full disk, a read-only home), when
 * each process makes its own. */
let lasting = false;

/** A browser tab, not Node: Node 21 and later have a navigator too, whose userAgent is "Node.js/22". */
const inBrowser = () => {
  const ua = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent;
  return !!ua && !ua.startsWith('Node.js');
};

/** The name this device goes by: the computer's own, or the browser and system a tab runs in. */
function nameHere(): string {
  if (inBrowser()) {
    const ua = (globalThis as { navigator?: { userAgent?: string } }).navigator!.userAgent!;
    const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const system = /iPad/.test(ua)
      ? 'iPad'
      : /iPhone/.test(ua)
        ? 'iPhone'
        : /Android/.test(ua)
          ? 'Android'
          : /Mac OS X/.test(ua)
            ? 'macOS'
            : /Windows/.test(ua)
              ? 'Windows'
              : 'Linux';
    return `${browser} · ${system}`;
  }
  try {
    return os.hostname().replace(/\.local$/, '');
  } catch {
    return 'MOGA';
  }
}

/** This device, made the first time it is asked for. */
export function thisDevice(): Device {
  if (known) return known;
  const file = path.join(home(), 'device.json');
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8')) as Device;
    // a computer named as a browser by Node's own navigator ("Browser · macOS") gets its own name, under the same id
    if (d.id && d.name && !inBrowser() && d.name.startsWith('Browser · ')) {
      known = { id: d.id, name: nameHere() };
      lasting = true;
      fs.writeFileSync(file, JSON.stringify(known, null, 2) + '\n');
      return known;
    }
    if (d.id && d.name) {
      lasting = true;
      return (known = d);
    }
  } catch {}
  const d = { id: crypto.randomUUID(), name: nameHere() };
  try {
    fs.mkdirSync(home(), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
    lasting = true;
  } catch {}
  return (known = d);
}
/** This device's id where the MOGA home keeps it, so every process here has the same; empty where it could not be
 * saved and this process made one of its own. */
export function lastingId(): string {
  const d = thisDevice();
  return lasting ? d.id : '';
}

/** A hash of what this machine or browser is (not secret, not stable across a new computer or browser): the computer's
 * name, processors, memory and network cards' addresses; in a browser, what the page can read of it. The room counts
 * devices by the sign-in, this and the address together (hub/room.ts seat), so one sign-in copied to another machine
 * counts as another device. A changed client may say anything here; the address it cannot (formal/access). */
export function fingerprint(): string {
  const n = ((globalThis as unknown as { navigator?: Record<string, unknown> }).navigator ?? {}) as Record<string, unknown>;
  let parts: unknown[];
  if (inBrowser()) {
    let zone = '';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {}
    parts = [n.userAgent, n.platform, n.hardwareConcurrency, n.deviceMemory, n.languages ?? n.language, zone];
  } else {
    let macs: string[] = [];
    try {
      macs = Object.values(os.networkInterfaces())
        .flat()
        .filter((i) => i && !i.internal && i.mac !== '00:00:00:00:00:00')
        .map((i) => i!.mac);
    } catch {}
    parts = [os.hostname(), os.platform(), os.arch(), os.cpus()[0]?.model, os.cpus().length, os.totalmem(), [...new Set(macs)].sort()];
  }
  return hash(JSON.stringify(parts));
}

/** Two 32-bit FNV-1a passes, as 16 hex digits: enough to tell machines apart, and the same in Node and a browser. */
function hash(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ s.charCodeAt(s.length - 1 - i), 0x01000193);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
