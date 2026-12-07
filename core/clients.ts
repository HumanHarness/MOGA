// The programs that call MOGA as an agent (MCP's clientInfo.name, or the moga command), by the name a person reads:
// presence names a participant by it (ops/presence-agent.ts), and the Studio names a version's author by it once
// that participant has left (studio/features/presence-changed.ts).
const CLIENTS: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', 'codex-mcp-client': 'Codex', cursor: 'Cursor', cli: 'moga' };

/** A client's name as a person reads it; one not known keeps its own. */
export const clientName = (c: string) => CLIENTS[c] ?? CLIENTS[c.toLowerCase()] ?? c;
