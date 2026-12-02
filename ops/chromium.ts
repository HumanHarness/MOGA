// Playwright's Chromium, which rendering needs beyond MOGA's npm packages: a first download (ffmpeg: ops/ffmpeg.ts).
// Installed with npm (`npx -y moga mcp`), it is not there yet; the error then names the command that downloads it.
import { createRequire } from 'node:module';
import type { Browser, LaunchOptions } from 'playwright';

const playwrightVersion = () => {
  try {
    return (createRequire(import.meta.url)('playwright/package.json') as { version: string }).version;
  } catch {
    return 'latest';
  }
};

/** The command that downloads the Chromium this MOGA's Playwright drives. */
export const chromiumInstall = () => `npx -y playwright@${playwrightVersion()} install chromium`;

/** Chromium launched by Playwright; missing, the error names the command that downloads it. */
export async function launchChromium(options?: LaunchOptions): Promise<Browser> {
  const { chromium } = await import('playwright');
  try {
    return await chromium.launch(options);
  } catch (e) {
    if (!/Executable doesn't exist/.test((e as Error).message)) throw e;
    throw new Error(`MOGA renders with Playwright's Chromium, which is not downloaded yet. Run once: ${chromiumInstall()}`);
  }
}
