import '@astryxdesign/theme-neutral/fonts.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { op, context } from './moga.ts';
import { readProjectFile } from './store.ts';

// for the browser tests (test/web.test.ts) and for anyone curious in the console: the same operations as `moga <op>`
Object.assign(window, { moga: { op, context, read: readProjectFile } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
