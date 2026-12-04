// Loaded with `node --import` before the tests and scene CI: Node keeps the compiled code of every module it loads,
// TypeScript stripped, in node_modules/.cache, so the next process skips that work. A test run starts one process per
// file and each loads the registry; with the cache that load takes about 150 ms less. NODE_COMPILE_CACHE hands the
// same cache to the processes they start (the CLI, MCP servers).
import module from 'node:module';
import path from 'node:path';

const dir = path.resolve(import.meta.dirname, '..', 'node_modules', '.cache', 'node-compile');
process.env.NODE_COMPILE_CACHE ??= dir;
module.enableCompileCache?.(dir);
