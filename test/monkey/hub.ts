// MOGA Hub for the monkey's hub_import: the Hub's Worker in this process (hub/local.ts), unless the test runs one of its
// own (monkey-cloud), with the chip published at two versions: one that draws otherwise than the project's chip, and
// one that draws as it does (importing it brings the project's files back to what they were).
import { seedComponent } from '../helpers.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../../hub/local.ts';
import { seedPerson, seedSession } from '../../hub/people.ts';
import { createContext } from '../../ops/context.ts';
import { registry } from '../../ops/registry.ts';
import { CHIPS, SCHEMAS } from './fixture.ts';

/** The name the chip is published under on the Hub. */
export const HUB_CHIP = 'mk-hub-chip';
let ready: Promise<string[]> | undefined;

/** The packages the monkey can hub_import (name@version), published once a process. */
export const monkeyHub = (): Promise<string[]> => (ready ??= publish());

async function publish(): Promise<string[]> {
  if (!process.env.MOGA_HUB_URL) {
    const env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
    const { server, url } = await serve(env);
    server.unref();
    const token = 'mh_user_mk.' + '0'.repeat(64);
    await seedPerson(env, 'user_mk', 'Monkey', null);
    await seedSession(env, 'user_mk', token);
    process.env.MOGA_HUB_URL = url;
    process.env.MOGA_HUB_TOKEN = token;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-author-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'author' }));
  const ctx = createContext(dir);
  const versions: [string, string][] = [
    ['1.0.0', CHIPS[1]!],
    ['1.1.0', CHIPS[0]!],
  ];
  for (const [version, code] of versions) {
    seedComponent(dir, { tag: 'mk-chip', code, schema: SCHEMAS[0] });
    await registry.run('hub_publish', { tag: 'mk-chip', version, name: HUB_CHIP, preview: false }, ctx);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return versions.map(([v]) => `${HUB_CHIP}@${v}`);
}
