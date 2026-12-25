// Whether MOGA's engine draws on this computer: it draws one small frame. That it is there says little: on a server or in
// a container it may find no graphics driver, or lack a library of the system's, and every still and video then fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { engineInstall } from './engine-package.ts';
import { engineBinary, engineEnv } from './engine-render.ts';
import { runBeside } from './run-beside.ts';

const FRAME = '<Composition id="check" width={16} height={16} fps={30} duration={0.1}><Rect id="r" x={8} y={8} w={8} h={8} fill="#ffffff" /></Composition>';
/** What drawing on the processor needs where there is no GPU, and the one library the engine asks of the system. */
const LINUX_NEEDS = 'sudo apt install mesa-vulkan-drivers libfontconfig1';

export type EngineStatus = { ok: boolean; detail: string; fix?: string };

/** Draws the frame beside this thread: `moga serve` answers doctor too, and a graphics driver can take long to start
 * or hang. */
export async function engineStatus(): Promise<EngineStatus> {
  const bin = engineBinary();
  if (!fs.existsSync(bin)) return { ok: false, detail: 'the engine (moga-gpu) is not installed', fix: engineInstall() };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-check-'));
  try {
    const source = path.join(dir, 'check.tsx');
    fs.writeFileSync(source, `export default (${FRAME});\n`);
    const args = ['--source', source, '--from', '0', '--to', '0', '--out', path.join(dir, 'frames'), '--json'];
    // sched: exempt one 16 px frame, drawn and gone
    const r = await runBeside(bin, args, { env: engineEnv(), timeout: 60_000 });
    if (r.status === 0) {
      const { adapter } = JSON.parse(r.stdout.toString()) as { adapter: { name: string; backend: string } };
      return { ok: true, detail: `moga-gpu draws with ${adapter.name} (${adapter.backend})` };
    }
    // stopped, not ended: the minute was over
    const why =
      r.signal === 'SIGTERM' ? 'it drew nothing in a minute' : r.stderr.trim().split('\n').at(-1) || r.error?.message || `exit ${r.status ?? r.signal}`;
    const fix = /GLIBC_/.test(why)
      ? "This Linux is older than the engine needs: Ubuntu 24.04, Debian 13 or newer, or MOGA's Docker image"
      : process.platform === 'linux'
        ? LINUX_NEEDS
        : "Update this computer's graphics driver, then run doctor again";
    return { ok: false, detail: `the engine does not draw here: ${why}`, fix };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
