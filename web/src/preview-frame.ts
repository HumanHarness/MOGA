// A baked frame the sandboxed preview asks to keep (studio/features/stage-frames.ts, serve.ts): kept only when storage
// holds these very bytes.
import { Buffer } from 'buffer';
import fs from './node/fs.ts';
import { bakedFramePath, putBakedFrame } from '../../ops/engine-baked.ts';
import { validFrame } from './opfs-baked.ts';
import { dirFor, opfs } from './opfs-dir.ts';
import { flush, isProjectFolder, local, pendingChange, ROOT } from './store.ts';

/** A sandboxed preview needs a receipt for this exact frame. The usual HTTP
 * response only confirms an in-memory write and can precede a quota failure. */
export async function storePreviewFrame(project: string, kind: 'engine' | 'pages', name: string, bytes: Uint8Array, signal: AbortSignal) {
  const file = bakedFramePath(project, name, kind);
  if (local.memory || !file || !isProjectFolder(project) || !(await validFrame(name, bytes)) || signal.aborted || !fs.existsSync(project + '/moga.json'))
    return false;
  if (!(await putBakedFrame(project, name, bytes, true, kind))) return false;
  await flush();
  if (signal.aborted || pendingChange(file)) return false;
  const { dir, name: leaf } = await dirFor(await opfs(), file.slice(ROOT.length + 1), false);
  const stored = await (await dir.getFileHandle(leaf)).getFile();
  if (stored.size !== bytes.length) return false;
  const read = new Uint8Array(await stored.arrayBuffer());
  return !signal.aborted && !pendingChange(file) && Buffer.from(read.buffer).equals(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}
