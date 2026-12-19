// bring_media: a picture, video or sound an extension's service made, brought into the project's media/. The view cannot
// do it itself: it has no files, and a video is larger than its memory. The host is one the person accepted
// (ops/extension-access.ts asks before the download and again before the write), and the request goes out as any of a
// view's does (ops/panel/fetch.ts).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { leaseOf } from '../extension-access.ts';
import type { Lease } from '../extension-lease.ts';
import { takeIn } from '../media-ids.ts';
import type { Operation } from '../operation.ts';
import { send } from '../panel/fetch.ts';
import { home } from '../projects.ts';
import { prepareProxy } from '../proxy.ts';
import { mediaKind } from '../references.ts';

const MAX_BYTES = 2 * 1024 ** 3;
const KINDS = ['image', 'video', 'audio'];

/** Downloads to a file among the parts of other downloads, which are swept a day later if nothing takes them. */
async function part(lease: Lease, url: string, signal: AbortSignal): Promise<string> {
  const res = await send(lease.hosts, { url }, signal);
  if (res.statusCode !== 200) {
    res.destroy();
    throw new Error(`The service answered ${res.statusCode}, not the file`);
  }
  const file = path.join(home(), 'downloads', `x-${crypto.randomBytes(8).toString('hex')}.part`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    let bytes = 0;
    const count = new Transform({
      transform(chunk: Buffer, _, done) {
        bytes += chunk.length;
        done(bytes > MAX_BYTES ? new Error(`The file is larger than ${MAX_BYTES / 1024 ** 3} GB`) : null, chunk);
      },
    });
    await pipeline(res, count, fs.createWriteStream(file, { flags: 'wx' }), { signal });
    if (!bytes) throw new Error('The service sent an empty file');
    return file;
  } catch (e) {
    fs.rmSync(file, { force: true });
    throw e;
  }
}

export const BRING_MEDIA: Operation = {
  name: 'bring_media',
  fr: 'FR1',
  description:
    "For an extension's view: brings a picture, video or sound from a host the person accepted into media/, under `name` (a number is added when another file has it). Answers its kind and src, the path an element takes. Anyone else brings a file in with import_file.",
  mutates: true,
  openWorld: true,
  input: {
    type: 'object',
    required: ['url', 'name'],
    properties: {
      url: { type: 'string', maxLength: 4096, description: 'Where the file is, http or https' },
      name: { type: 'string', pattern: '^[^/\\\\\\u0000-\\u001f.][^/\\\\\\u0000-\\u001f]{0,127}$', description: 'What to call it, with its extension' },
    },
  },
  positional: ['url', 'name'],
  prepare: async (ctx, i) => {
    const lease = leaseOf(ctx);
    if (!lease) throw new Error('bring_media is for the view of an extension. Use import_file.');
    if (!KINDS.includes(mediaKind(i.name) ?? '')) throw new Error(`${i.name} is not a picture, a video or a sound`);
    return part(lease, i.url, ctx.signal ? AbortSignal.any([ctx.signal, lease.signal]) : lease.signal);
  },
  run: async (ctx, i, file: string) => {
    const { dir } = ctx.project;
    const { name: stem, ext } = path.parse(i.name as string);
    let rel = `media/${stem}${ext}`;
    for (let k = 2; fs.existsSync(path.join(dir, rel)); k++) rel = `media/${stem}-${k}${ext}`;
    const to = path.join(dir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // the project may be on another disk than MOGA's home
    await fs.promises.copyFile(file, to, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    fs.rmSync(file, { force: true });
    const kind = mediaKind(rel)!;
    await takeIn(dir, rel, kind === 'video' ? {} : undefined);
    if (kind === 'video') prepareProxy(dir, rel);
    // an element names a file by its path: media:<id> draws nothing there
    return { kind, src: rel };
  },
};
