# One registry, every surface (CLI, HTTP, MCP parity)

## Sub-features

- CLI: `node cli/moga.ts <op>` (kebab-case names), `help <op>`.
- HTTP: `POST /api/ops/<op_name>` on `moga serve`, the only way the Studio reaches MOGA.
- MCP: `moga mcp` over stdio, one tool per operation (also `npx -y moga mcp` from the npm package).
- The agent's own toolset (`agent/toolset.ts`) is a subset of the same operations.

## How to get to it (user POV)

A developer types `moga <op>`, an outside agent (Claude Code, Codex) connects to `moga mcp`, and the Studio calls the HTTP API. A new capability is an operation in `ops/registry.ts`, never a UI-only feature.

## Driving it with verify-moga

Call the same operation on all three and compare:

```bash
node cli/moga.ts list-notes teaser --project $RUN/project
curl -s -X POST http://127.0.0.1:$PORT/api/ops/list_notes -H 'content-type: application/json' -d '{"composition":"teaser"}'
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"verify","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_notes","arguments":{"composition":"teaser"}}}' \
  | node cli/moga.ts mcp --project $RUN/project | jq -c 'select(.id==2) | .result.content[0].text'
```

Proof for a new operation: it shows in `node cli/moga.ts --help`, in MCP `tools/list`, and answers over HTTP, with the same result.

## Gotchas

- `tools/list` is large (one schema per operation); filter it with `jq` instead of printing it.
- The MCP server starts on the project given by `--project`; without it, call `use_project` first.
