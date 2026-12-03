// Playwright's Chromium, which rendering needs beyond MOGA's npm packages: a first download (ffmpeg: ops/ffmpeg.ts).
// Installed with npm (`npx -y moga mcp`), it is not there yet; the error then names the command that downloads it.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import type { Browser, LaunchOptions } from 'playwright';
import type { Compiled } from '../core/types.ts';

const playwrightVersion = () => {
  try {
    return (createRequire(import.meta.url)('playwright/package.json') as { version: string }).version;
  } catch {
    return 'latest';
  }
};

/** The command that downloads the Chromium this MOGA's Playwright drives. */
export const chromiumInstall = () => `npx -y playwright@${playwrightVersion()} install chromium`;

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
      const cli = createRequire(import.meta.url).resolve('playwright/cli.js');
      execFileSync(process.execPath, [cli, 'install', 'chromium'], { stdio: 'inherit', timeout: 15 * 60_000 });
      return chromium.launch(options);
    }
    throw new Error(`MOGA renders with Playwright's Chromium, which is not downloaded yet. Run once: ${chromiumInstall()}`);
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
