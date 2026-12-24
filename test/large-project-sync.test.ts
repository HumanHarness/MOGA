// A large project through the cloud and live sync (#2049), the checks of collaboration-branches and collaboration-media
// on a project made from a seed (test/large-project.ts) rather than a one-composition fixture: a cold open and a cold
// live join end with every file, the four branch pins resolve to the versions they name, every composition compiles to
// what the saving folder compiles and draws the same frames; no chunk is downloaded twice (but one two different files
// share) and no more downloads run at once than the open's setting allows; a copy stopped or killed half way fetches
// again only the files that were coming then; a reopened or pulled folder is not read again (a sealed one's
// files are: test/cloud-files.test.ts); a missing dependency and a damaged chunk are
// reported, never taken; and a project one byte past its space refuses cleanly, then saves once the space fits.
// The small scale runs in the fast list (about 4 s). A larger one by hand (medium: about a minute, 543 MB):
//   LARGE_SCALE=medium node --import ./test/home.ts --test test/large-project-sync.test.ts
//   LARGE_SCALE=medium LARGE_SEED=7 node --import ./test/home.ts --test test/large-project-sync.test.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { errorCode } from '../core/error-code.ts';
import { ownQuota } from '../hub/people.ts';
import { spaceUsed } from '../hub/space.ts';
import { changesHere, cloudOpen, cloudPull, cloudSave, manifestOf, openTuning, projectInfo, type OwnCard } from '../ops/cloud.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx, tsxBoxesAt } from '../ops/tsx-compile.ts';
import { BRANCHED, largeProject, PIN_CHAT, SCALES, type LargeProject, type ScaleName } from './large-project.ts';
import { OWNER, repeats, scaleCopy, scaleHub, scaleRoom, synced, until } from './sync-scale.ts';

const scale = (process.env.LARGE_SCALE ?? 'small') as ScaleName;
if (!(scale in SCALES)) throw new Error(`LARGE_SCALE must be one of ${Object.keys(SCALES).join(', ')}`);
const seed = Number(process.env.LARGE_SEED ?? 1);
const label = `LARGE_SCALE=${scale} LARGE_SEED=${seed}`;

let hub: Awaited<ReturnType<typeof scaleHub>>;
let p: LargeProject;
let project: string;
/** the folder the cold open made, pulled into later */
let opened: string;
/** the save's manifest: which chunks hold which file in the cloud */
let manifest: ReturnType<typeof manifestOf>['manifest'];
const dirs: string[] = [];
const fresh = (name: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `moga-large-${name}-`));
  dirs.push(d);
  return d;
};
// the open's setting, smaller than the project's media count, so a download not held to it shows
const atOnce = openTuning.atOnce;
/** Chunks two different files share (a cut of a clip): fetched per file, so one may come twice (docs/decisions/sync.md#large) */
const sharedChunks = () => p.shared.filter((s) => s.how === 'first-chunk').length;
before(async () => {
  openTuning.atOnce = 4;
  hub = await scaleHub();
  p = await largeProject({ seed, scale });
  dirs.push(p.dir);
  project = (await cloudSave(p.dir, 'large')).project;
  manifest = manifestOf(p.dir, 'large').manifest;
  hub.take();
});
after(async () => {
  openTuning.atOnce = atOnce;
  await hub?.close();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

/** The pins of the chat that compares them, read through the operations on a copy: each resolves to its version, whose
 * branched composition has the x the pin set, and its branch's head is the newest edit. */
async function pinsResolve(dir: string) {
  const ctx = createContext(dir);
  try {
    const chat = (await registry.run('get_chat', { id: PIN_CHAT }, ctx)) as { messages: { tools: { name: string; input: { compare: unknown[] } }[] }[] };
    const compare = chat.messages.flatMap((m) => m.tools).find((t) => t.name === 'show_in_studio')!.input.compare;
    assert.deepEqual(
      compare,
      p.pins.map((pin) => ({ composition: 'c0', branch: pin.branch, version: pin.version })),
    );
    for (const pin of p.pins) {
      const read = (await registry.run('read_branch', { branch: pin.branch, version: pin.version, path: BRANCHED }, ctx)) as {
        version: string;
        head: string;
        files: Record<string, string>;
      };
      assert.equal(read.version, pin.version, `${label}: branch ${pin.branch}`);
      assert.equal(read.head, pin.head, `${label}: branch ${pin.branch}'s head`);
      assert.match(read.files[BRANCHED]!, new RegExp(`<Rect\\b[^>]*\\bid="e0"[^>]*\\bx=\\{${pin.x}\\}`), `${label}: branch ${pin.branch} at its pin`);
    }
  } finally {
    await ctx.renderer.close();
  }
}

// Nested compositions use forward slashes even on Windows. Compare only their
// project roots as equal, keeping every relative path and every literal intact.
function localPaths(dir: string) {
  const roots = [dir + path.sep, dir.split(path.sep).join('/') + '/'];
  return (key: string, value: unknown) =>
    (key === 'composition' || key === 'file') && typeof value === 'string' && roots.some((root) => value.startsWith(root))
      ? '<dir>/' + value.slice(dir.length + 1)
      : value;
}

test('only a nested composition inside this folder loses the folder prefix', () => {
  const dir = path.resolve('project');
  const local = localPaths(dir);
  const root = dir.split(path.sep).join('/');
  const file = root + '/one.tsx';
  assert.equal(local('composition', path.join(dir, 'one.tsx')), '<dir>/one.tsx');
  assert.equal(local('composition', file), '<dir>/one.tsx');
  assert.equal(local('file', file), '<dir>/one.tsx');
  assert.notEqual(local('composition', root + '/nested/one.tsx'), local('composition', file));
  assert.equal(local('composition', root + '-copy/one.tsx'), root + '-copy/one.tsx');
  assert.equal(local('text', file), file);
  assert.equal(local('composition', 'literal ' + file), 'literal ' + file);
});

/** Every composition compiles on the copy as on the saving folder, and the outermost draws the same boxes. */
async function compilesAlike(dir: string) {
  for (const name of p.compositionNames) {
    const rel = `compositions/${name}.tsx`;
    const here = async (d: string) => JSON.parse(JSON.stringify(await compileTsx(d, rel), localPaths(d)));
    const [mine, theirs] = await Promise.all([here(p.dir), here(dir)]);
    assert.deepEqual(theirs.diagnostics, [], `${label}: ${name} compiles`);
    assert.deepEqual(theirs, mine, `${label}: ${name} compiles as on the saving folder`);
  }
  const times = [0, 1.5, 3];
  assert.deepEqual(await tsxBoxesAt(dir, BRANCHED, times), await tsxBoxesAt(p.dir, BRANCHED, times));
}

test(`a cold open has every file once, downloads no chunk twice and at most the open's setting at once; reopening reads no file again (${label})`, async (t) => {
  opened = (await cloudOpen(project, { name: `large ${seed}` })).dir;
  dirs.push(opened);
  const traffic = hub.take();
  assert.deepEqual(synced(opened), synced(p.dir));
  assert.ok(repeats(traffic.gets) <= sharedChunks(), `${label}: ${repeats(traffic.gets)} chunks downloaded more than once`);
  assert.ok(traffic.mostGets <= openTuning.atOnce, `${label}: ${traffic.mostGets} downloads at once`);
  await pinsResolve(opened);
  await compilesAlike(opened);
  // auto sync looks at the folder: what the open wrote and named is not read again
  const read = t.mock.method(fs, 'openSync');
  assert.deepEqual(changesHere(opened, 'large'), { any: false, work: false });
  const media = read.mock.calls.filter((c) => String(c.arguments[0]).includes(`${path.sep}media${path.sep}`));
  assert.equal(media.length, 0, `${label}: the reopened folder's media were read again`);
});

test(`a cold live join that loses its connection half way ends with the room's project, its pins resolving, each chunk downloaded once and at most the open's setting at once (${label})`, async () => {
  const room = scaleRoom(hub.env, project);
  const a = scaleCopy(room, project, p.dir);
  try {
    await until(() => a.sync.status().state === 'live', 'the saving folder starts the room');
    await a.sync.idle();
    hub.take();
    const dir = fresh('join');
    const b = scaleCopy(room, project, dir);
    try {
      await until(() => hub.now().down >= p.stats.mediaBytes / 3, 'a third of the media is down');
      b.drop();
      await until(() => {
        const s = b.sync.status();
        return s.state === 'live' && !Object.keys(s.fetching ?? {}).length && fs.existsSync(path.join(dir, BRANCHED));
      }, 'the joined copy has every file');
      await b.sync.idle();
    } finally {
      b.stop();
    }
    const traffic = hub.take();
    assert.deepEqual(synced(dir), synced(p.dir));
    assert.ok(repeats(traffic.gets) <= sharedChunks(), `${label}: ${repeats(traffic.gets)} chunks downloaded more than once`);
    assert.ok(traffic.mostGets <= openTuning.atOnce, `${label}: ${traffic.mostGets} downloads at once`);
    await pinsResolve(dir);
    await compilesAlike(dir);

    // a damaged chunk: the device joining now never puts that file in place, and says it is still on its way
    const victim = p.shared[0]?.a ?? 'media/clips/v0.mp4';
    const chunk = manifest.files[victim]!.chunks[0]!;
    const stored = hub.bucket.file(`chunks/${chunk.slice('sha256-'.length)}`);
    const good = fs.readFileSync(stored);
    const bad = Buffer.from(good);
    bad[bad.length >> 1] ^= 0xff;
    fs.writeFileSync(stored, bad);
    try {
      const late = fresh('damaged');
      const c = scaleCopy(room, project, late);
      try {
        await until(
          () => fs.existsSync(path.join(late, BRANCHED)) && Object.keys(c.sync.status().fetching ?? {}).length <= p.shared.length + 1,
          'the rest is here',
        );
        await until(
          () => !Object.keys(c.sync.status().fetching ?? {}).some((f) => f !== victim && !p.shared.some((s) => s.b === f)),
          'only the damaged bytes wait',
        );
        assert.ok(c.sync.status().fetching?.[victim], `${label}: ${victim} is still on its way`);
        assert.equal(fs.existsSync(path.join(late, victim)), false, `${label}: damaged bytes were put in place`);
      } finally {
        c.stop();
      }
    } finally {
      fs.writeFileSync(stored, good);
    }
  } finally {
    a.stop();
  }
});

for (const how of ['restart', 'rerun'] as const)
  test(`a copy ${how === 'restart' ? 'stopped and started again' : 'whose process is killed and started again'} half way through a cold join downloads again only the files that were on their way, starts none it had waiting twice, and holds to the open's setting (${label})`, async (t) => {
    const room = scaleRoom(hub.env, project);
    const a = scaleCopy(room, project, p.dir);
    // the files each chunk holds part of: a chunk two files share is fetched once for each
    const holders = new Map<string, string[]>();
    for (const [rel, f] of Object.entries(manifest.files)) for (const c of new Set(f.chunks)) holders.set(c, [...(holders.get(c) ?? []), rel]);
    try {
      await until(() => a.sync.status().state === 'live', 'the saving folder starts the room');
      await a.sync.idle();
      hub.take();
      const dir = fresh(how);
      const looked = t.mock.method(fs.promises, 'stat');
      const b = scaleCopy(room, project, dir);
      let inFlight: Set<string>;
      try {
        await until(() => hub.now().down >= p.stats.mediaBytes / 3, 'a third of the media is down');
        // of the files on their way at the stop, those the copy had begun to fetch: a download's turn begins by looking
        // at the file here (cloud-files.ts hereAlready), its first request a moment later. The rest were waiting.
        const begun = new Set(looked.mock.calls.map((c) => path.relative(dir, String(c.arguments[0])).split(path.sep).join('/')));
        const asked = new Set(hub.now().gets.keys());
        inFlight = new Set(
          Object.keys(b.sync.status().fetching ?? {}).filter((rel) => begun.has(rel) || manifest.files[rel]?.chunks.some((c) => asked.has(c))),
        );
        await b[how]();
        await until(() => {
          const s = b.sync.status();
          return s.state === 'live' && !Object.keys(s.fetching ?? {}).length && fs.existsSync(path.join(dir, BRANCHED));
        }, 'the copy has every file');
        await b.sync.idle();
      } finally {
        b.stop();
      }
      const traffic = hub.take();
      assert.deepEqual(synced(dir), synced(p.dir));
      const again = [...traffic.gets].filter(([c, n]) => {
        const files = holders.get(c) ?? [];
        return n > files.length && !files.some((f) => inFlight.has(f));
      });
      assert.deepEqual(again, [], `${label}: chunks of files placed or waiting at the stop were downloaded again (${inFlight.size} on their way then)`);
      assert.ok(traffic.mostGets <= openTuning.atOnce, `${label}: ${traffic.mostGets} downloads at once`);
    } finally {
      a.stop();
    }
  });

test(`a missing dependency is reported: a composition whose component or nested composition is gone does not compile, a branch object gone does not open (${label})`, async () => {
  const dir = fresh('missing');
  fs.cpSync(p.dir, dir, { recursive: true });
  const user = p.compositionNames.find((n) => /from '\.\.\/components\//.test(fs.readFileSync(path.join(dir, `compositions/${n}.tsx`), 'utf8')))!;
  const component = /from '\.\.\/(components\/[^']+)'/.exec(fs.readFileSync(path.join(dir, `compositions/${user}.tsx`), 'utf8'))![1]!;
  fs.rmSync(path.join(dir, component));
  const compiled = await compileTsx(dir, `compositions/${user}.tsx`);
  assert.ok(
    compiled.diagnostics.some((d) => d.severity === 'error'),
    `${label}: ${user} compiled without ${component}`,
  );
  // the outermost composition nests the others: one gone below it is an error in it
  const nested = /from '\.\/(c\d+)\.tsx'/.exec(fs.readFileSync(path.join(dir, BRANCHED), 'utf8'))![1]!;
  fs.rmSync(path.join(dir, `compositions/${nested}.tsx`));
  assert.ok((await compileTsx(dir, BRANCHED)).diagnostics.some((d) => d.severity === 'error'));
  const ctx = createContext(dir);
  try {
    const pin = p.pins[0]!;
    const read = (await registry.run('read_branch', { branch: pin.branch, version: pin.version, path: BRANCHED }, ctx)) as { files: Record<string, string> };
    const { hash } = await import('../ops/branch-migrate.ts');
    fs.rmSync(path.join(dir, '.branches', 'objects', hash(read.files[BRANCHED]!) + '.txt'));
    await assert.rejects(registry.run('read_branch', { branch: pin.branch, version: pin.version, path: BRANCHED }, ctx), /Missing branch object/);
  } finally {
    await ctx.renderer.close();
  }
});

test(`a damaged chunk fails a cold open whole, leaving no folder (${label})`, async () => {
  const rel = 'compositions/c0.tsx';
  const chunk = manifest.files[rel]!.chunks[0]!;
  const stored = hub.bucket.file(`chunks/${chunk.slice('sha256-'.length)}`);
  const good = fs.readFileSync(stored);
  fs.writeFileSync(stored, Buffer.concat([good.subarray(0, good.length - 1), Buffer.from([good.at(-1)! ^ 1])]));
  const root = path.join(process.env.MOGA_HOME!, 'projects');
  const was = fs.existsSync(root) ? fs.readdirSync(root) : [];
  try {
    await assert.rejects(cloudOpen(project, { name: 'damaged' }), /sha256|damaged|whole/);
    assert.deepEqual(fs.existsSync(root) ? fs.readdirSync(root) : [], was);
  } finally {
    fs.writeFileSync(stored, good);
  }
});

test(`a project one byte past its space refuses cleanly with no snapshot, and saves once the space fits it, sending no chunk twice (${label})`, async () => {
  const q = await largeProject({ seed: seed + 1000, scale });
  dirs.push(q.dir);
  const { manifest } = manifestOf(q.dir, 'quota');
  const sizes = new Map<string, number>();
  for (const f of Object.values(manifest.files)) f.chunks.forEach((c, i) => sizes.set(c, Math.min(32 * 1024 * 1024, f.size - i * 32 * 1024 * 1024)));
  const need = [...sizes.values()].reduce((a, b) => a + b, 0);
  const used = await spaceUsed(hub.env, OWNER);
  const refusal = () =>
    cloudSave(q.dir, 'quota').then(
      () => null,
      (e: Error & { code?: string }) => e,
    );
  try {
    // a space already full refuses the first chunk: the Studio words it with the space's numbers (error-words.ts)
    await ownQuota(hub.env, OWNER, used);
    const first = await refusal();
    assert.equal(first?.code, 'cloud/full', `${label}: ${first?.message ?? 'saved into a full space'}`);
    assert.deepEqual(errorCode(first)?.args, { used: String(used), quota: String(used) }, `${label}: a refused chunk without the space's numbers`);
    await ownQuota(hub.env, OWNER, used + need - 1);
    hub.take();
    const refused = await refusal();
    assert.equal(refused?.code, 'cloud/full', `${label}: ${refused?.message ?? 'saved past the space'}`);
    const words = errorCode(refused)?.args;
    assert.equal(words?.quota, String(used + need - 1), `${label}: a refused save without the space's numbers`);
    assert.ok(Number(words?.used) > used + need - 1, `${label}: the save's need ${words?.used}`);
    const { cloudOf } = await import('../ops/cloud.ts');
    const id = cloudOf(q.dir)!;
    assert.equal(((await projectInfo(id)) as OwnCard).latest, null, `${label}: a snapshot was made past the space`);
    await ownQuota(hub.env, OWNER, used + need);
    const saved = await cloudSave(q.dir, 'quota');
    assert.equal(saved.project, id);
    assert.equal(repeats(hub.take().puts), 0, `${label}: chunks sent twice`);
  } finally {
    await ownQuota(hub.env, OWNER, null);
  }
});

test(`a pull writes what another computer saved and names it: the folder's next look reads none of it again (${label})`, async (t) => {
  assert.ok(opened, 'the cold open ran first');
  // another computer (the saving folder) adds a clip and changes a composition
  const clip = 'media/pulled.bin';
  fs.writeFileSync(
    path.join(p.dir, clip),
    new Uint8Array(3 * 1024 * 1024).map((_, i) => (i * 31 + seed) & 0xff),
  );
  fs.appendFileSync(path.join(p.dir, BRANCHED), '\n// changed on the other computer\n');
  await cloudSave(p.dir, 'large');
  hub.take();
  const pulled = await cloudPull(opened);
  assert.ok('updated' in pulled, `${label}: the pull did not write`);
  assert.ok(pulled.updated.includes(clip) && pulled.updated.includes(BRANCHED), `${label}: pulled ${pulled.updated.join(', ')}`);
  assert.deepEqual(synced(opened), synced(p.dir));
  const read = t.mock.method(fs, 'openSync');
  assert.deepEqual(changesHere(opened, 'large'), { any: false, work: false });
  const again = read.mock.calls
    .map((c) => String(c.arguments[0]))
    .filter((f) => f.endsWith(path.join(...clip.split('/'))) || f.endsWith(path.join(...BRANCHED.split('/'))));
  assert.deepEqual(again, [], `${label}: the pulled files were read again`);
});
