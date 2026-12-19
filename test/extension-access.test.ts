// #1407 (formal/extension/Grant.tla): a person enables, disables, updates and switches projects while an extension's
// writes are on their way. Whatever the order, a write lands only in its own project and under the grant its lease was
// opened with, and none lands once disabling has answered.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { errorCode } from '../core/error-code.ts';
import type { Context } from '../ops/context.ts';
import { openLease } from '../ops/extension-access.ts';
import type { Lease } from '../ops/extension-lease.ts';
import { runAsExtension, runOperation } from '../ops/operation.ts';
import { home } from '../ops/projects.ts';
import '../ops/registry.ts';
import { schedules } from './collaboration-seeds.ts';
import { asks, extension, move, project, source } from './extensions-fixture.ts';

const id = '@local/wind';
const operations = ['read_tsx', 'set_tsx_attrs'];
const turns = async (n: number) => {
  for (let k = 0; k < n; k++) await new Promise((ok) => setImmediate(ok));
};

schedules('an extension’s writes against the person ending its access', async (_seed, random) => {
  fs.rmSync(path.join(home(), 'extensions'), { recursive: true, force: true });
  const pick = (n: number) => Math.floor(random() * n);
  const places = [project(), project()].map((ctx) => ({ ctx, lease: undefined as Lease | undefined, writes: [] as Promise<unknown>[] }));
  const folder = extension(asks(...operations));
  let saves = 0;
  let written = 100;
  let [landed, refused] = [0, 0];
  await runOperation('install_extension', { path: folder }, places[0]!.ctx);

  const write = (place: (typeof places)[number], into: Context) => {
    const { lease } = place;
    if (!lease) return;
    const value = written++;
    const own = into === place.ctx;
    const late = runAsExtension(lease, 'set_tsx_attrs', move(value), into).then(
      () => {
        landed++;
        assert.ok(own, 'a write landed in another project');
      },
      (e) => {
        refused++;
        assert.equal(errorCode(e)?.code, 'extension/stale', String(e));
        assert.ok(!source(into).includes(`x={${value}}`), 'a refused write landed');
      },
    );
    place.writes.push(late);
  };

  const enable = async (place: (typeof places)[number]) => {
    await runOperation('enable_extension', { id, operations }, place.ctx);
    place.lease ??= openLease(id, place.ctx.project.dir);
  };
  for (const place of places) await enable(place);
  for (let step = 0; step < 40; step++) {
    const place = places[pick(2)]!;
    const other = places.find((p) => p !== place)!;
    const { ctx } = place;
    switch (pick(8)) {
      case 0:
      case 5:
        await enable(place);
        break;
      case 1: {
        write(place, ctx);
        await turns(pick(12));
        await runOperation('disable_extension', { id }, ctx);
        const then = source(ctx);
        await Promise.all(place.writes);
        assert.equal(source(ctx), then, 'a write landed after disabling answered');
        // an old lease is kept sometimes: enabling again must not revive it
        if (random() < 0.5) place.lease = undefined;
        break;
      }
      case 2:
        extension(asks(...operations), folder, `export default ${++saves};\n`);
        await runOperation('install_extension', { path: folder }, ctx);
        for (const p of places) if (random() < 0.5) p.lease = undefined;
        break;
      case 3:
        write(place, other.ctx);
        break;
      default:
        write(place, ctx);
        await turns(pick(4));
    }
  }
  await Promise.all(places.flatMap((p) => p.writes));
  for (const { ctx } of places) {
    await runOperation('enable_extension', { id, operations }, ctx);
    await runAsExtension(openLease(id, ctx.project.dir), 'set_tsx_attrs', move(1), ctx);
    assert.match(source(ctx), /x=\{1\}/);
  }
  await runOperation('uninstall_extension', { id }, places[0]!.ctx);
  assert.ok(landed && refused, `the schedule reached both answers (${landed} landed, ${refused} refused)`);
});
