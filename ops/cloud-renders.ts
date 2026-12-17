// Cloud renders from this computer (docs/decisions/hub.md#cloud-renders): send a video a render wrote to a space on
// MOGA Hub, so its people download it from any computer, list them, hand out a download link, and delete one. The Hub's
// side is hub/renders.ts. A render's file goes as a save's files go: hashed in 32 MB chunks (cloud.ts hashFile), room
// taken for the whole file first (refused before its first chunk when the space is full), only the chunks the Hub
// lacks sent, then marked ready. An agent rendering on any computer uploads with this and hands the person the link,
// instead of passing the video through a chat.
import fs from 'node:fs';
import path from 'node:path';
import { bindingOf, hashFile, uploadFile, type Progress } from './cloud.ts';
import { authed, call, token } from './hub.ts';
import { coded } from '../core/error-code.ts';

export type CloudRender = {
  id: string;
  name: string;
  size: number;
  sha256: string;
  type: string;
  project: string | null;
  composition: string | null;
  by: 'person' | 'agent';
  state: 'uploading' | 'ready';
  created: string;
};
export type CloudRenders = {
  renders: CloudRender[];
  used: number;
  quota: number | null;
};

/** The files a render writes, which are the only ones sent as cloud renders. */
export const RENDER_EXTS = ['.mp4', '.webm', '.mov', '.gif', '.png'];

const needAccount = () => {
  if (!token()) throw coded('account/signed_out', {}, 'cloud renders need an account: sign in first (hub_sign_in)');
};
const q = (space?: string) => (space ? `?space=${encodeURIComponent(space)}` : '');
const post = (p: string, body?: unknown) =>
  call<any>(p, {
    method: 'POST',
    headers: { ...authed(), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** Sends a video to the cloud as a cloud render, and answers it with a download link good for a day. */
export async function uploadRender(
  dir: string,
  file: string,
  o: Progress & {
    name?: string;
    composition?: string;
    /** how long the link it answers works (a day by default) */
    hours?: number;
    by?: 'person' | 'agent';
    space?: string;
  } = {},
): Promise<
  CloudRender & {
    url: string;
    expires: string;
    used: number;
    quota: number | null;
  }
> {
  needAccount();
  const abs = path.resolve(dir, file);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error(`no such file: ${file}`);
  const name = (o.name ?? path.basename(abs)).trim();
  if (!RENDER_EXTS.includes(path.extname(name).toLowerCase())) throw new Error(`a cloud render is a video a render wrote (${RENDER_EXTS.join(', ')}): ${name}`);
  o.progress?.({ done: 0, total: null, message: `${name}: hashing` });
  const f = hashFile(abs, name, {});
  const added = await post(`/v1/me/renders${q(o.space)}`, {
    name,
    size: f.size,
    sha256: f.sha256,
    chunks: f.chunks,
    project: bindingOf(dir)?.project ?? undefined,
    composition: o.composition,
    by: o.by ?? 'agent',
  });
  const id: string = added.render.id;
  // a chunk the sweep was taking, or a cut: sent again until the Hub has them all
  for (let attempt = 1; ; attempt++) {
    if (o.signal?.aborted) throw new Error('cancelled');
    await uploadFile(abs, name, f, o);
    try {
      await post(`/v1/me/renders/${id}/done${q(o.space)}`);
      break;
    } catch (e) {
      if (attempt >= 3) throw e;
    }
  }
  const l = await renderLink(id, o.space, o.hours);
  return {
    ...(added.render as CloudRender),
    state: 'ready',
    ...l,
    used: added.used,
    quota: added.quota,
  };
}

/** The space's cloud renders, newest first, with what it uses and may keep. */
export function cloudRenders(space?: string): Promise<CloudRenders> {
  needAccount();
  return call<CloudRenders>(`/v1/me/renders${q(space)}`, { headers: authed() });
}

/** A link that downloads a cloud render in any browser, with no sign-in, for `hours` (1 to 720; a day by default). */
export function renderLink(id: string, space?: string, hours?: number): Promise<{ url: string; expires: string }> {
  needAccount();
  const asks = new URLSearchParams({ ...(space ? { space } : {}), ...(hours ? { hours: String(hours) } : {}) }).toString();
  return call(`/v1/me/renders/${encodeURIComponent(id)}/link${asks ? `?${asks}` : ''}`, {
    headers: authed(),
  });
}

/** Deletes a cloud render: its bytes come back to the space's quota. */
export function deleteRender(id: string, space?: string): Promise<{ id: string; deleted: boolean; used: number }> {
  needAccount();
  return call(`/v1/me/renders/${encodeURIComponent(id)}${q(space)}`, {
    method: 'DELETE',
    headers: authed(),
  });
}
