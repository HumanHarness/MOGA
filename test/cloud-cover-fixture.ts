// A local Hub with one signed-in person for the fast cloud-save tests and the rendered project-cover tests.
import { seedPerson, seedSession } from '../hub/people.ts';
import { after } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { d1, r2, serve } from '../hub/local.ts';
import { type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

await seedPerson(env, 'user_ana', 'Ana', null);
await seedSession(env, 'user_ana', 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000');
process.env.MOGA_HUB_TOKEN = 'mh_user_ana.0000000000000000000000000000000000000000000000000000000000000000';

export const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));

/** A one-pixel PNG of one grey. */
export function png(grey: number) {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, grey]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
export const coverOf = async (dir: string, id: string) =>
  ((await run(dir, 'cloud_projects')).projects as { id: string; cover?: string }[]).find((p) => p.id === id)?.cover;
