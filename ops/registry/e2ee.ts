// End-to-end encryption of a project's files in the cloud (ops/seal.ts, docs/decisions/sync.md#e2ee). Part of the
// operation registry (DP6), listed with the cloud operations. The person's own key and recovery key: only they run these
// (agent/toolset.ts STUDIO_ONLY), never an agent, and the recovery key is named so the log hides it (core/log.ts).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Operation } from '../operation.ts';
import { exclusive } from '../history.ts';
import { writeFileAtomic } from '../write-atomic.ts';
import * as seal from '../seal.ts';

const setE2ee = (dir: string, e: seal.E2ee | null) => {
  const cfg = path.join(dir, 'moga.json');
  const { e2ee: _old, ...m } = fs.existsSync(cfg) ? JSON.parse(fs.readFileSync(cfg, 'utf8')) : ({} as Record<string, unknown>);
  writeFileAtomic(cfg, JSON.stringify(e ? { ...m, e2ee: e } : m, null, 2) + '\n');
};

/** Where this device and the open project (when there is one) stand. */
function status(dir: string | undefined) {
  const secret = seal.deviceKey();
  const key = secret ? seal.fingerprint(secret) : null;
  const e = dir ? seal.projectE2ee(dir) : undefined;
  return {
    device: key ? { key } : null,
    ...(dir ? { project: e ? { encrypted: true, key: e.key, unlocked: e.key === key } : { encrypted: false } } : {}),
  };
}

export const E2EE_OPERATIONS: Operation[] = [
  {
    name: 'e2ee_status',
    fr: 'FR1',
    description:
      "End-to-end encryption on this device and in this project: device.key names the account key this device holds (its fingerprint, not the key; null when it has none), and project says whether this project's files go to the cloud encrypted, under which key, and whether this device holds it (unlocked).",
    input: { type: 'object', properties: {} },
    run: (ctx) => status(ctx.project?.dir),
  },
  {
    name: 'e2ee_setup',
    writes: true,
    fr: 'FR1',
    description:
      "Make this device's end-to-end encryption key when it has none, and show its recovery key: the key itself, 55 letters and digits, the only way to open encrypted projects on another device (e2ee_unlock) or after this one is lost. MOGA never sees it and cannot recover it: write it down. Asking again shows the same recovery key.",
    input: { type: 'object', properties: {} },
    run: () => {
      let secret = seal.deviceKey();
      const made = !secret;
      if (!secret) {
        secret = seal.newAccountKey();
        seal.saveDeviceKey(secret);
      }
      return { key: seal.fingerprint(secret), made, recovery_key: seal.recoveryCode(secret) };
    },
  },
  {
    name: 'e2ee_unlock',
    writes: true,
    fr: 'FR1',
    description:
      "Put an end-to-end encryption key on this device from its recovery key (e2ee_setup showed it on the device that made it), so this device opens and saves that key's encrypted projects. A device holds one key: replacing another needs replace, and that one's projects then no longer open here.",
    input: {
      type: 'object',
      required: ['recovery_key'],
      properties: {
        recovery_key: { type: 'string', description: 'The recovery key, 11 groups of 5 letters and digits' },
        replace: { type: 'boolean', description: 'Replace the key this device holds now' },
      },
    },
    run: (_ctx, i) => {
      const secret = seal.fromRecoveryCode(String(i.recovery_key));
      const had = seal.deviceKey();
      if (had && Buffer.compare(Buffer.from(had), Buffer.from(secret)) !== 0 && !i.replace)
        throw new Error(`this device holds another key (${seal.fingerprint(had)}); pass replace to put this one (${seal.fingerprint(secret)}) in its place`);
      seal.saveDeviceKey(secret);
      return { key: seal.fingerprint(secret) };
    },
  },
  {
    name: 'e2ee_project',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      "Turn end-to-end encryption on or off for this project's files in the cloud. On, its media (live sync) and every file of a cloud save but moga.json go to MOGA Hub encrypted with this device's key (e2ee_setup first), so the Hub and anyone who runs it cannot read them; media already in the cloud is sent again encrypted. Only devices holding that key (e2ee_unlock) open or save it, and a public link cannot show its media. What the Hub can still read: compositions, chats and feedback, file names and paths, and each media file's size and fingerprint (sha256). Kept in moga.json (e2ee).",
    input: { type: 'object', required: ['on'], properties: { on: { type: 'boolean' } } },
    run: (ctx, i) =>
      exclusive(ctx.project, () => {
        const dir = ctx.project.dir;
        const was = seal.projectE2ee(dir);
        if (!i.on) {
          if (was) setE2ee(dir, null);
          return status(dir);
        }
        const secret = seal.deviceKey();
        if (!secret) throw new Error('this device has no end-to-end encryption key yet: make one with e2ee_setup');
        const key = seal.fingerprint(secret);
        if (was && was.key !== key) throw new Error(`this project is encrypted with another key (${was.key}): unlock it with e2ee_unlock first`);
        if (!was) setE2ee(dir, { key, salt: crypto.randomBytes(16).toString('hex') });
        return status(dir);
      }),
  },
];
