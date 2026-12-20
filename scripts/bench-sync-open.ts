// Cold opens and resumed transfers of a large project (#2049), against the Hub's Worker in this process
// (test/sync-scale.ts), on a project made from a seed (test/large-project.ts). For each scale it measures:
//   save        the first cloud save of the whole project
//   open        a fresh device opens it from the cloud (cloud_open)
//   reopen      the same device opens its folder again: a pull that finds nothing new, and the look at the folder
//               auto sync makes (changesHere) — what a cache hit costs
//   cut         a save of a second project cut when half its bytes are up, then saved again (resumed)
//   join        a second device joins the live room on an empty folder; the network drops its connection when half the
//               media bytes are down, and it connects again
//   restart     the same, but its process is killed half way and started again from its kept record (its downloads
//               on their way are cancelled, as a kill ends them)
//   redownload  a lazy device (the web version) brings every media file, lets them all go, and brings them again; the
//               second round is measured
// Each step records ms, peak rss / heap / buffers (MB, sampled every 10 ms), bytes up and down, and chunk requests made
// more than once for the same chunk (repeatGets, repeatPuts). Results go to bench/sync-open.json under the machine's
// key, one entry per scale, with what the project held.
//   node scripts/bench-sync-open.ts [small|medium|large ...] [--seed N] [--no-write]
//   pnpm bench:sync-open medium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-home-'));
process.env.MOGA_FILE_MANAGER = 'off';

const { largeProject, SCALES } = await import('../test/large-project.ts');
const { repeats, sampler, scaleCopy, scaleHub, scaleRoom, synced, until } = await import('../test/sync-scale.ts');
const { changesHere, cloudOpen, cloudPull, cloudSave } = await import('../ops/cloud.ts');
const { home } = await import('../ops/projects.ts');

const args = process.argv.slice(2);
const seedAt = args.indexOf('--seed');
const seed = seedAt >= 0 ? Number(args[seedAt + 1]) : 1;
const write = !args.includes('--no-write');
const scales = args.filter((a, i) => !a.startsWith('--') && (seedAt < 0 || i !== seedAt + 1)) as (keyof typeof SCALES)[];
for (const s of scales) if (!(s in SCALES)) throw new Error(`unknown scale ${s}: ${Object.keys(SCALES).join(', ')}`);
if (!scales.length) scales.push('small');

type Step = {
  ms: number;
  rssMB: number;
  heapMB: number;
  buffersMB: number;
  upMB: number;
  downMB: number;
  requests: number;
  repeatGets: number;
  repeatPuts: number;
  mostGets: number;
  [k: string]: number | string;
};
const mb = (n: number) => Math.round((n / 1024 / 1024) * 10) / 10;

async function bench(scale: keyof typeof SCALES) {
  const hub = await scaleHub();
  const steps: Record<string, Step> = {};
  const measure = async <T>(name: string, run: () => Promise<T>, extra: (r: T) => Record<string, number | string> = () => ({})) => {
    (globalThis as { gc?: () => void }).gc?.();
    hub.take();
    const peak = sampler();
    const t0 = performance.now();
    const r = await run();
    const ms = Math.round(performance.now() - t0);
    const p = peak.stop();
    const t = hub.take();
    steps[name] = {
      ms,
      ...p,
      upMB: mb(t.up),
      downMB: mb(t.down),
      requests: t.requests,
      repeatGets: repeats(t.gets),
      repeatPuts: repeats(t.puts),
      mostGets: t.mostGets,
      ...extra(r),
    };
    console.log(`  ${scale} ${name}: ${JSON.stringify(steps[name])}`);
    return r;
  };
  const made = performance.now();
  const p = await largeProject({ seed, scale });
  const makeMs = Math.round(performance.now() - made);
  console.log(`${scale}: ${p.stats.files} files, ${mb(p.stats.bytes)} MB, made in ${makeMs} ms`);
  const dirs: string[] = [p.dir];
  try {
    const saved = await measure('save', () => cloudSave(p.dir, 'large'));
    const opened = await measure('open', () => cloudOpen(saved.project, { name: `large ${scale} open` }));
    dirs.push(opened.dir);
    await measure('reopen', async () => {
      const pulled = await cloudPull(opened.dir, { open: false });
      if (!('current' in pulled)) throw new Error('the reopened folder was not current');
      return changesHere(opened.dir, 'large');
    });

    // a second project, cut half way up and saved again
    const q = await largeProject({ seed: seed + 1000, scale });
    dirs.push(q.dir);
    const cut = new AbortController();
    let sentBeforeCut = 0;
    await measure(
      'cut',
      async () => {
        await cloudSave(q.dir, 'cut', {
          signal: cut.signal,
          progress: ({ done }) => {
            sentBeforeCut = done;
            if (done >= q.stats.bytes / 2) cut.abort();
          },
        }).then(
          () => {
            throw new Error('the save was not cut');
          },
          (e: Error) => {
            if (!cut.signal.aborted) throw e;
          },
        );
        return cloudSave(q.dir, 'cut');
      },
      (r) => ({ beforeCutMB: mb(sentBeforeCut), resumedMB: mb(r.uploaded), projectMB: mb(q.stats.bytes) }),
    );

    // live: the saving folder's copy starts the room; a second device joins empty, drops half way and starts again
    const room = scaleRoom(hub.env, saved.project);
    const a = scaleCopy(room, saved.project, p.dir);
    await until(() => a.sync.status().state === 'live', 'the first copy starts the room');
    await a.sync.idle();
    const want = synced(p.dir);
    const mediaBytes = p.stats.mediaBytes;
    /** A device joins on an empty folder; when half the media bytes are down, `cut` happens to it; then it ends with
     * every file, which must be the saving folder's. */
    const join = async (name: string, cut: (copy: ReturnType<typeof scaleCopy>) => unknown) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `moga-scale-${name}-`));
      dirs.push(dir);
      const copy = await measure(name, async () => {
        const copy = scaleCopy(room, saved.project, dir);
        await until(() => hub.now().down >= mediaBytes / 2, 'half the media is down', 600_000);
        await cut(copy);
        await until(
          () => {
            const s = copy.sync.status();
            return s.state === 'live' && !Object.keys(s.fetching ?? {}).length;
          },
          `${name}: every file is here`,
          600_000,
        );
        await copy.sync.idle();
        return copy;
      });
      const got = synced(dir);
      const differ = Object.keys(want).filter((f) => want[f] !== got[f]);
      if (differ.length) throw new Error(`${name}: the joined copy differs in ${differ.length} files: ${differ.slice(0, 5).join(', ')}`);
      copy.stop();
    };
    // the network drops its connection to the room; then a process killed and started again from its kept record
    await join('join', (c) => c.drop());
    await join('restart', (c) => c.rerun());

    // a lazy device: brings every file, lets them go, brings them again
    const cDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-scale-c-'));
    dirs.push(cDir);
    const c = scaleCopy(room, saved.project, cDir, true);
    await until(() => c.sync.status().state === 'live' && fs.existsSync(path.join(cDir, 'moga.json')), 'the lazy device joins');
    await c.sync.idle();
    const media = Object.keys(want).filter((f) => f.startsWith('media/'));
    const bringAll = async () => {
      for (let i = 0; i < media.length; i += 8) await Promise.all(media.slice(i, i + 8).map((f) => c.sync.bring(f)));
    };
    await bringAll();
    let evicted = 0;
    for (const f of media) if (await c.sync.evict(f)) evicted++;
    await measure('redownload', bringAll, () => ({ evicted }));
    // the folder's hashes once, not once per file (846 whole looks at 3.3 GB at the large scale)
    const back = synced(cDir);
    for (const f of media) if (back[f] !== want[f]) throw new Error(`${f} came back different`);
    a.stop();
    c.stop();
  } finally {
    await hub.close();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
    fs.rmSync(path.join(home(), 'downloads'), { recursive: true, force: true });
  }
  return {
    seed,
    project: { ...p.stats, mb: mb(p.stats.bytes), mediaMB: mb(p.stats.mediaBytes), largestMB: mb(p.stats.largest), makeMs },
    steps,
  };
}

const results: Record<string, unknown> = {};
for (const s of scales) results[s] = await bench(s);

if (write) {
  const file = path.join(REPO, 'bench/sync-open.json');
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const cpu = os.cpus()[0]?.model ?? 'cpu';
  const machine = `${process.platform}-${process.arch}-${cpu}-${os.cpus().length}c`;
  const commit = (await import('node:child_process')).execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
  all[machine] = {
    ...all[machine],
    ...Object.fromEntries(Object.entries(results).map(([s, r]) => [s, { at: new Date().toISOString(), commit, node: process.version, ...(r as object) }])),
  };
  fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\n');
  console.log(`written to ${path.relative(REPO, file)}`);
}
process.exit(0);
