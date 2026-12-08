// The web stage is sandboxed: the Studio reads its documents and files and delivers them to the frame.
import { t as tr } from 'nsh/i18n';
import { jsonReply, retryReadReply, UnreadableOpReply } from '../op-reply';

async function read<T extends { error?: string }>(url: string, name: string, current: () => boolean, valid: (body: T) => boolean): Promise<T> {
  return retryReadReply(
    async () => {
      const r = await fetch(url);
      const describe = (status: number) => tr('op.unreadable_reply', { name, status });
      const body = await jsonReply<T | null>(r, describe);
      if (body && typeof body.error === 'string' && body.error) throw new Error(body.error);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (!body || !valid(body)) throw new UnreadableOpReply(describe(r.status), r.status);
      return body;
    },
    undefined,
    current,
  );
}

type StageReply = { doc: unknown; tokens?: unknown; media?: Record<string, string>; error?: string };
export function readPreviewDocument(base: string, q: URLSearchParams, current: () => boolean): Promise<StageReply> {
  return read<StageReply>(`${base}/api/stage?${q}`, 'stage', current, (body) => !!body.doc && typeof body.doc === 'object' && !Array.isArray(body.doc));
}

export async function readPreviewStamp(base: string, rel: string, current: () => boolean): Promise<string> {
  const q = new URLSearchParams({ path: rel });
  const body = await read<{ stamp: string; error?: string }>(
    `${base}/api/media-stamp?${q}`,
    'media-stamp',
    current,
    (v) => typeof v.stamp === 'string' && !!v.stamp,
  );
  return body.stamp;
}

/** The preview sits in a sandbox without its own origin. It makes blob URLs once per media stamp; the Studio's
 * frame can post only strings, so it gives that frame data URLs as files, separate from the document. */
export async function filesFor(
  base: string,
  handed: ReadonlyMap<string, string>,
  media: Record<string, string>,
): Promise<Record<string, { stamp: string; data: string }>> {
  const owed = Object.entries(media).filter(([rel, stamp]) => handed.get(rel) !== stamp);
  const read = await Promise.all(
    owed.map(async ([rel, stamp]) => {
      const r = await fetch(`${base}/${rel.split('/').map(encodeURIComponent).join('/')}`);
      if (!r.ok) throw new Error(`${rel}: HTTP ${r.status}`);
      const blob = await r.blob();
      const data = await new Promise<string>((ok, fail) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result));
        fr.onerror = () => fail(fr.error ?? new Error(`${rel}: unreadable`));
        fr.readAsDataURL(blob);
      });
      return [rel, { stamp, data }] as const;
    }),
  );
  return Object.fromEntries(read);
}
