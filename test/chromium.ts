// Playwright's Chromium, in which the tests and benches open the web version and pages of their own. MOGA draws nothing
// with it: its engine draws compositions, and its own Chromium (CEF, ops/cef.ts) their pages.
import type { Browser, LaunchOptions } from 'playwright';

/** Chromium launched by Playwright; missing, the error names the command that downloads it. */
export async function launchChromium(options?: LaunchOptions): Promise<Browser> {
  const { chromium } = await import('playwright');
  try {
    return await chromium.launch(options);
  } catch (e) {
    if (!/Executable doesn't exist/.test((e as Error).message)) throw e;
    throw new Error("Playwright's Chromium is not downloaded yet. Run once: pnpm exec playwright install chromium");
  }
}
