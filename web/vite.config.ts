import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Connect, type Plugin } from 'vite';
import { relay } from './worker.ts';
import react from '@vitejs/plugin-react';
import stylex from '@stylexjs/unplugin';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// The web version (DP9): MOGA's operations run in the tab. The Node modules they use are swapped for browser ones
// (src/node/), and the two modules that start processes (ops/render.ts, agent/engines.ts) for their tab versions.
const web = import.meta.dirname;
const repo = path.resolve(web, '..');
const node = (f: string) => path.join(web, 'src/node', f);

// The stage page is runtime/stage.html with paths from web/, plus inspect (render-level checks) and the frame capture.
function stagePage(): Plugin {
  const write = () => {
    const src = fs.readFileSync(path.join(repo, 'runtime/stage.html'), 'utf8');
    const out = src
      .replace(/href="\.\.\//g, 'href="../')
      .replace(/src="\.\.\//g, 'src="../')
      .replace(/src="(runtime|host)\.ts"/g, 'src="../runtime/$1.ts"')
      .replace(
        '</body>',
        '    <script type="module" src="../runtime/inspect.ts"></script>\n    <script type="module" src="./src/stage-capture.ts"></script>\n  </body>',
      )
      .replace('<head>', '<head>\n    <!-- generated from runtime/stage.html by web/vite.config.ts; do not edit -->');
    fs.writeFileSync(path.join(web, 'stage.html'), out);
  };
  write();
  return { name: 'moga-stage-page', buildStart: write };
}

// ops/render.ts and agent/engines.ts start Chromium, ffmpeg and agent processes; the tab has its own versions
function tabModules(): Plugin {
  const swap: Record<string, string> = {
    [path.join(repo, 'ops/render.ts')]: path.join(web, 'src/render.ts'),
    [path.join(repo, 'agent/engines.ts')]: path.join(web, 'src/engines.ts'),
  };
  return {
    name: 'moga-tab-modules',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return null;
      const abs = path.resolve(path.dirname(importer), source);
      return swap[abs] ?? null;
    },
  };
}

// In dev and preview the relay runs the Worker's own code (worker.ts), so it is tested as it ships.
function relayDev(): Plugin {
  const mount = (app: Connect.Server) => {
    app.use(async (req, res, next) => {
      // dev serves the service worker from src/; it still controls the whole site
      if (req.url?.startsWith('/src/sw.ts')) res.setHeader('service-worker-allowed', '/');
      if (!req.url?.startsWith('/relay/')) return next();
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const url = `http://${req.headers.host}${req.url}`;
      const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : [])));
      const r = await relay(new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (r.body) for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) res.write(c);
      res.end();
    });
  };
  return {
    name: 'moga-relay-dev',
    configureServer(s) {
      mount(s.middlewares);
    },
    configurePreviewServer(s) {
      mount(s.middlewares);
    },
  };
}

export default defineConfig({
  root: web,
  base: '/',
  resolve: {
    alias: [
      { find: /^(node:)?fs$/, replacement: node('fs.ts') },
      { find: /^(node:)?crypto$/, replacement: node('crypto.ts') },
      { find: /^(node:)?(child_process|http|os|module|readline)$/, replacement: node('unavailable.ts') },
      { find: /^node:path$/, replacement: 'path-browserify' },
      { find: /^node:events$/, replacement: 'events' },
      { find: /^node:url$/, replacement: 'url' },
    ],
  },
  plugins: [
    stagePage(),
    relayDev(),
    tabModules(),
    nodePolyfills({ include: ['buffer', 'process', 'events', 'util', 'stream', 'path', 'url'], globals: { Buffer: true, process: true, global: true } }),
    stylex.vite({ useCSSLayers: true, dev: process.env.NODE_ENV === 'development', runtimeInjection: false }),
    react(),
  ],
  server: { fs: { allow: [repo] } },
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: { index: path.join(web, 'index.html'), stage: path.join(web, 'stage.html'), sw: path.join(web, 'src/sw.ts') },
      output: { entryFileNames: (c) => (c.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
});
