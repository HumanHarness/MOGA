// Node's globals (process, Buffer, global) in the engine worker, before any module that reads them is evaluated: the
// page gets them from the polyfill plugin's banner, which a worker's bundle does not carry. Imported first.
import process from 'vite-plugin-node-polyfills/shims/process';
import { Buffer } from 'buffer';

const g = globalThis as Record<string, unknown>;
g.process ??= process;
g.Buffer ??= Buffer;
g.global ??= globalThis;
