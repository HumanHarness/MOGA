// Whether MOGA's engine draws on this computer: it draws one small frame. That it is there says little: on a server or in
// a container it may find no graphics driver, or lack a library of the system's, and every still and video then fails.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { engineInstall } from './engine-package.ts';
import { engineBinary, engineEnv } from './engine-render.ts';

const FRAME = '<Composition id="check" width={16} height={16} fps={30} duration={0.1}><Rect id="r" x={8} y={8} w={8} h={8} fill="#ffffff" /></Composition>';
/** What drawing on the processor needs where there is no GPU, and the one library the engine asks of the system. */
const LINUX_NEEDS = 'sudo apt install mesa-vulkan-drivers libfontconfig1';

export type EngineStatus = { ok: boolean; detail: string; fix?: string };

/** Draws the frame in a program of its own and waits for it without holding this process: `moga serve` answers doctor
 * too, and a graphics driver can take long to start or hang. */
export async function engineStatus(): Promise<EngineStatus> {
  const bin = engineBinary();
  if (!fs.existsSync(bin)) return { ok: false, detail: 'the engine (moga-gpu) is not installed', fix: engineInstall() };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-check-'));
  try {
    const source = path.join(dir, 'check.tsx');
    fs.writeFileSync(source, `export default (${FRAME});\n`);
    const args = ['--source', source, '--from', '0', '--to', '0', '--out', path.join(dir, 'frames'), '--json'];
    // sched: exempt one 16 px frame, drawn and gone
    const { stdout } = await promisify(execFile)(bin, args, { env: engineEnv(), windowsHide: true, timeout: 60_000, killSignal: 'SIGKILL' });
    const { adapter } = JSON.parse(stdout) as { adapter: { name: string; backend: string } };
    return { ok: true, detail: `moga-gpu draws with ${adapter.name} (${adapter.backend})` };
  } catch (e) {
    const { stderr, killed, code, signal, message } = e as Error & { stderr?: string; killed?: boolean; code?: number | string; signal?: string };
    const exit = typeof code === 'number' ? `exit ${code}` : signal || message;
    const why = killed ? 'it drew nothing in a minute' : stderr?.trim().split('\n').at(-1) || exit;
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
