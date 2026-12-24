// Playwright's Chromium, which drew every frame before MOGA's engine and draws only what is still in JSON, where that is
// turned on (`jsonDrawn`): the engine draws TSX, and its own Chromium (CEF, ops/cef.ts) their pages
// (docs/decisions/processes.md#browser). Missing, the error names the command that downloads it.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Browser, LaunchOptions } from 'playwright';
import type { Compiled } from '../core/types.ts';

/** Whether what is still in JSON is drawn by the browser pipeline: MOGA_JSON_STAGE=1, off otherwise. Opening a project
 * converts it to TSX, so nothing asks for this but MOGA's own tests and examples, and a project that cannot be converted.
 * The converter draws what the engine has no element for either way (Renderer `converts`), and lets the browser go after. */
export const jsonDrawn = () => process.env.MOGA_JSON_STAGE === '1';
export const JSON_NOT_DRAWN =
  'This is still in the JSON format, which MOGA no longer draws. Convert the project to TSX with convert_project (opening it in MOGA does that too). To draw it as it is with the old browser pipeline, set MOGA_JSON_STAGE=1.';

const playwrightVersion = () => {
  try {
    return (createRequire(import.meta.url)('playwright/package.json') as { version: string }).version;
  } catch {
    return 'latest';
  }
};

/** Playwright's own command line (its package exports no path to it, so found beside its package.json). */
const playwrightCli = () => path.join(path.dirname(createRequire(import.meta.url).resolve('playwright/package.json')), 'cli.js');

/** The command that downloads the Chromium this MOGA's Playwright drives. */
export const chromiumInstall = () => `npx -y playwright@${playwrightVersion()} install chromium`;

/** Whether the Chromium rendering needs is downloaded, and where. */
export async function chromiumStatus(): Promise<{ ok: boolean; path?: string; detail: string }> {
  try {
    const { chromium } = await import('playwright');
    const file = chromium.executablePath();
    return fs.existsSync(file)
      ? { ok: true, path: file, detail: `Chromium for Playwright ${playwrightVersion()}` }
      : { ok: false, detail: 'not downloaded yet' };
  } catch (e) {
    return { ok: false, detail: (e as Error).message };
  }
}

/** Downloads the Chromium this MOGA's Playwright drives, saying each line of its progress (never on stdout, which the
 * MCP server speaks on). */
export function installChromium(say: (line: string) => void = () => {}): Promise<void> {
  const cli = playwrightCli();
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [cli, 'install', 'chromium'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    const hear = (d: Buffer) => {
      for (const line of d
        .toString()
        .split(/[\r\n]+/)
        .map((l) => l.trim())
        .filter(Boolean)) {
        tail = line;
        say(line);
      }
    };
    p.stdout.on('data', hear);
    p.stderr.on('data', hear);
    const timer = setTimeout(() => p.kill(), 15 * 60_000);
    p.on('error', reject);
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`downloading Chromium failed (${tail || 'exit ' + code}). Run it yourself: ${chromiumInstall()}`));
    });
  });
}

let installing = false;
/** Chromium launched by Playwright; missing, the error names the command that downloads it. */
export async function launchChromium(options?: LaunchOptions): Promise<Browser> {
  const { chromium } = await import('playwright');
  try {
    return await chromium.launch(options);
  } catch (e) {
    if (!/Executable doesn't exist/.test((e as Error).message)) throw e;
    // the desktop app's MOGA downloads it the first time, as its own Playwright would
    if (process.env.MOGA_DESKTOP && !installing) {
      installing = true;
      const cli = playwrightCli();
      execFileSync(process.execPath, [cli, 'install', 'chromium'], { stdio: 'inherit', timeout: 15 * 60_000 });
      return chromium.launch(options);
    }
    throw new Error(
      `MOGA renders with Playwright's Chromium, which is not downloaded yet. Run once: ${chromiumInstall()}, or the doctor operation with fix (moga doctor --fix), which downloads it.`,
    );
  }
}

const ending = new Set<Promise<void>>();
/** How many browsers may still be ending while work goes on; past it, letting one more go waits for one to end. */
export const ENDING = 4;
/** Tells a browser to end without waiting until its process is gone. Its pictures are taken by then, and on Windows the
 * system can take long to end a Chromium: 0.2 to 40 s on BEAR-PC, against 6 ms for a node process, however it is ended
 * (asked, or killed) and whatever its flags. Every render waited for that: a film of 12 small frames, drawn in a
 * second, took 35. Playwright kills one that has not ended in 30 s, and every one left when this process ends. */
export async function letGo(b: Pick<Browser, 'close'>): Promise<void> {
  const end: Promise<void> = b
    .close()
    .catch(() => {})
    .finally(() => ending.delete(end));
  ending.add(end);
  if (ending.size > ENDING) await Promise.race(ending);
}

/** The first Chromium that draws HTML into a canvas (on by default), which an adjustment element's grade needs. */
export const HTML_IN_CANVAS = 157;
/** The browser, unless the composition has an adjustment element and the browser is too old to grade it: its frames
 * would come out ungraded (runtime/adjust.ts falls back to a filter without the LUT), unlike the preview. */
export function checkGrading(b: Browser, c: Compiled): Browser {
  const graded = [c, ...Object.values(c.nested ?? {})].some((x) => x.groups.some((g) => g.layers.some((l) => l.type === 'adjustment')));
  const major = parseInt(b.version(), 10);
  if (graded && major < HTML_IN_CANVAS)
    throw new Error(
      `this composition has an adjustment element, which renders only in Chromium ${HTML_IN_CANVAS} or newer; MOGA's Chromium is ${b.version()}. Update it: ${chromiumInstall()}`,
    );
  return b;
}
