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
      fs.writeFileSync(file, JSON.stringify(known, null, 2) + '\n');
      return known;
    }
    if (d.id && d.name) return (known = d);
  } catch {}
  const d = { id: crypto.randomUUID(), name: nameHere() };
  try {
    fs.mkdirSync(home(), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
  } catch {}
  return (known = d);
}
