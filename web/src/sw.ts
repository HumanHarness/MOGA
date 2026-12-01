// Service worker (DP9): the stage asks for /media/<file> exactly as it does from the desktop stage server; here the
// answer comes from the project's copy in the origin private file system. Range requests are honoured for video.
const sw = globalThis as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', () => void sw.skipWaiting());
sw.addEventListener('activate', (e: ExtendableEvent) => e.waitUntil(sw.clients.claim()));

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webm: 'video/webm',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

async function projectFile(rel: string): Promise<File | null> {
  try {
    let d = await (await navigator.storage.getDirectory()).getDirectoryHandle('project');
    const parts = rel.split('/').filter(Boolean);
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return await (await d.getFileHandle(parts.at(-1)!)).getFile();
  } catch {
    return null;
  }
}

sw.addEventListener('fetch', (e: FetchEvent) => {
  const u = new URL(e.request.url);
  if (u.origin !== sw.location.origin || !u.pathname.startsWith('/media/')) return;
  e.respondWith(
    (async () => {
      const rel = decodeURIComponent(u.pathname.slice(1));
      if (rel.includes('..')) return new Response('bad path', { status: 400 });
      const f = await projectFile(rel);
      if (!f) return new Response('not found', { status: 404 });
      const type = TYPES[rel.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';
      const range = /bytes=(\d*)-(\d*)/.exec(e.request.headers.get('range') ?? '');
      if (!range) return new Response(f, { headers: { 'content-type': type, 'content-length': String(f.size), 'accept-ranges': 'bytes' } });
      const start = range[1] ? +range[1] : 0;
      const end = range[2] ? Math.min(+range[2], f.size - 1) : f.size - 1;
      return new Response(f.slice(start, end + 1), {
        status: 206,
        headers: {
          'content-type': type,
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${f.size}`,
          'accept-ranges': 'bytes',
        },
      });
    })(),
  );
});
