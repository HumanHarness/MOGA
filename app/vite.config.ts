import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import stylex from '@stylexjs/unplugin';

// In dev, `moga serve` (port 8790) owns /api, /runtime, /core and fonts; Vite serves the Studio.
const api = 'http://127.0.0.1:8790';
export default defineConfig({
  root: __dirname,
  plugins: [stylex.vite({ useCSSLayers: true, dev: process.env.NODE_ENV === 'development', runtimeInjection: false }), react()],
  server: { proxy: { '/api': api, '/runtime': api, '/core': api, '/node_modules/@fontsource': api } },
  build: { outDir: 'dist', emptyOutDir: true },
});
