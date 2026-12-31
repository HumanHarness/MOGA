// MOGA as a plug-in of DeepSeek Harness (dsh). `moga-studio` is also a dsh bundle: package.json's "dsh" names
// cordis.patch.yml, whose one row loads this module, and it registers `moga mcp` with the harness's MCP manager for as
// long as the plug-in is on.
import path from 'node:path';

type Server = { transport: 'stdio'; command: string; args: string[]; env?: Record<string, string>; startupTimeoutMs: number; toolCallTimeoutMs: number };

export const name = 'moga';
export const inject = ['mcpManager'];

export function apply(ctx: { mcpManager: { register(name: string, server: Server): unknown } }): void {
  ctx.mcpManager.register('moga', {
    transport: 'stdio',
    command: process.execPath,
    args: [path.join(import.meta.dirname, 'moga.js'), 'mcp'],
    // the desktop app's Node is Electron's own program
    ...(process.versions.electron ? { env: { ELECTRON_RUN_AS_NODE: '1' } } : {}),
    startupTimeoutMs: 120_000,
    toolCallTimeoutMs: 120_000,
  });
}
