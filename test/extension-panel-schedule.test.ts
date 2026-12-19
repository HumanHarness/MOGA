// #1408 (formal/extension/Panel.tla): gestures, cancels and selections race with someone else's edits, saves of the panel's code
// and its access being taken away and given back. Whatever the order, only a gesture that answered "wrote" changed the
// file, nobody's edit is lost, nothing is previewed but under the hand, and one guest is left.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { PanelEvent, PanelReply } from '../core/panel-rpc.ts';
import type { Context } from '../ops/context.ts';
import { runOperation, runRpcOperation } from '../ops/operation.ts';
import { guests } from '../ops/panel/guest.ts';
import { openPanels } from '../ops/panel/host.ts';
import { home } from '../ops/projects.ts';
import '../ops/registry.ts';
import { schedules } from './collaboration-seeds.ts';
import { extension, project } from './extensions-fixture.ts';
import { REPO } from './helpers.ts';

const id = '@local/wind';
const operations = ['performance_keys', 'read_tsx', 'set_tsx_attrs'] as const;
const GUST = 'compositions/gust.tsx';
const example = (f: string) => fs.readFileSync(path.join(REPO, 'examples/extensions/wind', f), 'utf8');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

schedules('an extension’s panel against edits, saves and the end of its access', async (_seed, random) => {
  for (const p of openPanels()) p.close();
  fs.rmSync(path.join(home(), 'extensions'), { recursive: true, force: true });
  const pick = (n: number) => Math.floor(random() * n);
  const ctx: Context = project();
  const file = path.join(ctx.project.dir, GUST);
  fs.writeFileSync(file, example('gust.tsx'));
  const code = example('panel.tsx');
  const folder = extension({ grants: { operations: [...operations] } }, undefined, code);
  await runRpcOperation('install_extension', { path: folder }, ctx);
  const enable = () => runRpcOperation('enable_extension', { id, operations: [...operations] }, ctx);
  await enable();
  let session = '';
  let wrote = 0;
  let theirs = 0;
  let gestures = 0;
  const event = async (e: PanelEvent): Promise<PanelReply> => {
    const r = await runRpcOperation('panel_event', { session, event: e as never }, ctx);
    if (r.wrote) wrote++;
    assert.ok(!r.preview || r.shown.state === 'holding', 'a preview with nothing held');
    return r;
  };
  const bind = () => event({ kind: 'bind', path: GUST, element: 'snowfall/snow/gust' });
  const open = async () => {
    session = (await runRpcOperation('open_panel', { extension: id, panel: 'wind' }, ctx)).session;
    await bind();
  };
  const commits = async () => ((await runOperation('history', { path: GUST, limit: 500 }, ctx)) as unknown[]).length;
  await open();
  const start = await commits();
  /** Someone else's edit, in a place no gesture writes: each one must still be there at the end. */
  const other = () => runOperation('set_tsx_attr', { path: GUST, element: 'drift', attr: 'gravity', value: `{${++theirs}}` }, ctx);

  for (let step = 0; step < 14; step++) {
    const control = '0.0';
    const sent: Promise<unknown>[] = [];
    if (pick(5)) {
      gestures++;
      const n = 2 + pick(8);
      for (let k = 0; k < n; k++)
        sent.push(
          event({ kind: 'input', control, first: k === 0, samples: [{ ms: k * 16, x: 0.5 + random() / 2, y: random() / 2, shift: !pick(4), alt: false }] }),
        );
      if (pick(2)) await wait(pick(6));
      if (!pick(3)) sent.push(other());
      if (!pick(4)) fs.writeFileSync(path.join(folder, 'panel.tsx'), pick(3) ? `${code}// ${step}\n` : 'export default <');
      sent.push(event(pick(4) ? { kind: 'end', control } : pick(2) ? { kind: 'cancel', control } : { kind: 'bind', path: null, element: null }));
    }
    if (!pick(6)) {
      sent.push(runRpcOperation('disable_extension', { id }, ctx));
      await Promise.all(sent);
      await event({ kind: 'cancel', control });
      assert.equal(openPanels()[0]!.shown().state, 'stopped');
      await enable();
      await open();
    } else {
      await Promise.all(sent);
      if (pick(2)) await wait(140);
      await bind();
    }
  }
  fs.writeFileSync(path.join(folder, 'panel.tsx'), code);
  await wait(400);
  await bind();
  if (process.env.SCHEDULE_COUNTS) console.log(JSON.stringify({ gestures, wrote, theirs }));
  assert.ok(wrote && wrote < gestures && theirs, `the schedule wrote some gestures and left some out: ${wrote} of ${gestures}`);
  assert.equal(await commits(), start + wrote + theirs, 'one edit in the history for each gesture written and each edit of theirs');
  assert.match(fs.readFileSync(file, 'utf8'), new RegExp(`gravity=\\{${theirs}\\}`), 'their last edit is still there');
  assert.equal(guests.size, 1);
  for (const p of openPanels()) p.close();
  assert.equal(guests.size, 0);
});
