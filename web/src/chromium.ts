// ops/chromium.ts in the browser (DP9): the tab paints frames on its own stage page, so there is no Chromium to download;
// doctor reports it met.
export const chromiumInstall = () => '';

export async function chromiumStatus(): Promise<{ ok: boolean; path?: string; detail: string }> {
  return { ok: true, detail: 'this browser tab renders the frames' };
}

export async function installChromium(): Promise<void> {}

export async function launchChromium(): Promise<never> {
  throw new Error('there is no headless Chromium in the browser: the tab renders on its own stage page');
}
