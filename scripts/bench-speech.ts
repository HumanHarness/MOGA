// Transcription speed (#1871 step 7): one recording transcribed several times on this computer, by the desktop's
// operation or by the web version in a browser, with the seconds it took, how that compares with the recording's
// length (real-time factor: 0.05 means an hour takes three minutes) and the peak memory of everything it ran.
//   node scripts/bench-speech.ts <recording> [--runs=3]                    the desktop: Node and the speech process
//   node scripts/bench-speech.ts <recording> --browser=chromium|firefox|webkit [--runs=3]   the web version, built here
// The model must be on this computer already for the desktop (a first `moga transcribe` fetches it); a browser fetches
// it on its first run, which is reported apart. The desktop keeps the speech process and its model for the next file a
// short while (ops/speech-job.ts), so the first run is cold and the others warm; each is reported.
// Memory is read with ps, so it is reported on macOS and Linux only.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const runs = Number(arg('runs', '3'));
const browserName = arg('browser', '');
const input = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!input || !fs.existsSync(input)) throw new Error('usage: node scripts/bench-speech.ts <recording> [--runs=3] [--browser=chromium|firefox|webkit]');
const file = path.resolve(input);

/** Resident memory in MB of this process and everything it started (ps), or null where there is no ps. */
function treeMB(): number | null {
  if (process.platform === 'win32') return null;
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='])
    .toString()
    .trim()
    .split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number));
  const mine = new Set([process.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, ppid] of rows)
      if (mine.has(ppid!) && !mine.has(pid!)) {
        mine.add(pid!);
        grew = true;
      }
  }
  return rows.filter(([p]) => mine.has(p!)).reduce((s, r) => s + r[2]!, 0) / 1024;
}

/** Runs `work`, sampling the process tree's memory, and answers its seconds and the peak. */
async function measured<A>(work: () => Promise<A>): Promise<{ result: A; seconds: number; peakMB: number | null }> {
  let peak: number | null = treeMB();
  const timer = setInterval(() => {
    const now = treeMB();
    if (now !== null) peak = Math.max(peak ?? 0, now);
  }, 250);
  const t = performance.now();
  try {
    const result = await work();
    return { result, seconds: (performance.now() - t) / 1000, peakMB: peak };
  } finally {
    clearInterval(timer);
  }
}

type Row = { run: string; seconds: number; rtf: number; peakMB: number | null; words: number };
const rows: Row[] = [];
const machine = `${os.cpus()[0]?.model.trim()} (${os.availableParallelism()} cores), ${Math.round(os.totalmem() / 2 ** 30)} GiB, ${os.platform()} ${os.release()}`;

if (!browserName) {
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const { speechBytesMissing } = await import('../ops/speech/files.ts');
  if ((await speechBytesMissing()) > 0) throw new Error('the speech model is not on this computer yet: run `moga transcribe` on any file once to fetch it');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-speech-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'bench-speech' }));
  fs.mkdirSync(path.join(dir, 'media'));
  fs.copyFileSync(file, path.join(dir, 'media', path.basename(file)));
  const ctx = { ...createContext(dir), surface: 'cli' as const };
  for (let i = 0; i < runs; i++) {
    const m = await measured(
      () => registry.run('transcribe', { media: `media/${path.basename(file)}`, replace: true }, ctx) as Promise<{ duration: number; words: number }>,
    );
    rows.push({
      run: i === 0 ? 'desktop, cold' : 'desktop, warm',
      seconds: m.seconds,
      rtf: m.seconds / m.result.duration,
      peakMB: m.peakMB,
      words: m.result.words,
    });
  }
  fs.rmSync(dir, { recursive: true, force: true });
} else {
  const { build, preview } = await import('vite');
  const playwright = await import('playwright');
  const { WEBGPU_ARGS } = await import('../test/web-chromium.ts');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-speech-web-'));
  // the tab needs only its engine worker here, not the Studio: a stand-in page, as the web tests build it
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
  process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
  const dist = path.join(tmp, 'dist');
  await build({ configFile: path.join(REPO, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
  const server = await preview({
    configFile: path.join(REPO, 'web/vite.config.ts'),
    logLevel: 'error',
    build: { outDir: dist },
    preview: { port: 0, host: '127.0.0.1' },
  });
  const kind = playwright[browserName as 'chromium' | 'firefox' | 'webkit'];
  if (!kind) throw new Error(`--browser is chromium, firefox or webkit, not ${browserName}`);
  // the web version starts only where WebGPU has an adapter (web/src/boot.ts): Chromium is allowed it in software too
  const browser = await kind.launch(browserName === 'chromium' ? { args: WEBGPU_ARGS } : {});
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(server.resolvedUrls!.local[0]!);
    const gpu = await page.evaluate(async () => !!(await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter()));
    if (!gpu) throw new Error(`${browserName} ${browser.version()} has no WebGPU adapter here, so the web version does not start in it`);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 120_000 });
    const op = (name: string, body: object) =>
      page.evaluate(
        async ([name, body]) =>
          (await (await fetch(`/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()) as {
            ok: boolean;
            result?: any;
            error?: string;
          },
        [name, body] as const,
      );
    const isolated = await page.evaluate(() => `${navigator.hardwareConcurrency} threads offered, cross-origin isolated: ${globalThis.crossOriginIsolated}`);
    const name = path.basename(file);
    const imported = await op('import_file', { name, data: fs.readFileSync(file).toString('base64') });
    if (!imported.ok) throw new Error(`import_file: ${imported.error}`);
    for (let i = 0; i < runs + 1; i++) {
      const m = await measured(async () => {
        const started = await op('transcribe', { media: `media/${name}`, replace: true, background: true });
        if (!started.ok) throw new Error(`transcribe: ${started.error}`);
        for (;;) {
          await new Promise((r) => setTimeout(r, 500));
          const j = (await op('jobs', { job: started.result.id })).result;
          if (j.status === 'failed' || j.status === 'cancelled') throw new Error(`transcribe ${j.status}: ${j.error ?? ''}`);
          if (j.status === 'done') return j.result as { duration: number; words: number };
        }
      });
      rows.push({
        run: `${browserName}, ${i === 0 ? 'model fetched' : 'model cached'}`,
        seconds: m.seconds,
        rtf: m.seconds / m.result.duration,
        peakMB: m.peakMB,
        words: m.result.words,
      });
    }
    console.log(`${browserName} ${browser.version()}: ${isolated}`);
  } finally {
    await browser.close();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(machine);
console.log(`${path.basename(file)}\n`);
console.log('| run | seconds | real-time factor | peak memory | words |\n| --- | --- | --- | --- | --- |');
for (const r of rows)
  console.log(`| ${r.run} | ${r.seconds.toFixed(1)} | ${r.rtf.toFixed(3)} | ${r.peakMB === null ? 'n/a' : `${Math.round(r.peakMB)} MB`} | ${r.words} |`);
process.exit(0);
