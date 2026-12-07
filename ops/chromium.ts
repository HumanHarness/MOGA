// Playwright's Chromium, which rendering needs beyond MOGA's npm packages: a first download (ffmpeg: ops/ffmpeg.ts).
// Installed with npm (`npx -y @botharness/moga mcp`), it is not there yet; the error then names the command that downloads it.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Browser, LaunchOptions } from 'playwright';
import type { Compiled } from '../core/types.ts';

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
