// `moga serve --background`: the home's serve, found or started, for a program that then goes on without this one.
import { MOGA_VERSION } from '../core/extension-manifest.ts';
import { wantServe } from '../ops/shared-serve.ts';

/** Says once each time how many jobs an older MOGA still has before it makes way. */
export function sayWaiting(): (jobs: number) => void {
  let told = 0;
  return (jobs) => {
    if (jobs && jobs !== told) console.log(`MOGA waits for ${jobs} job${jobs === 1 ? '' : 's'} in an older MOGA`);
    told = jobs;
  };
}

export async function serveInBackground(desktop: boolean): Promise<void> {
  try {
    const up = await wantServe(MOGA_VERSION, desktop ? ['--desktop'] : [], sayWaiting());
    console.log(`MOGA ${up.ours ? 'started' : 'found'} → ${up.url}/`);
  } catch (e) {
    // the app shows it as it is
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
