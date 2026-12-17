# One registry, every surface (CLI, HTTP, MCP parity)

## Sub-features

- CLI: `node cli/moga.ts <op>` (kebab-case names), `help <op>`.
- HTTP: `POST /api/ops/<op_name>` on `moga serve`, the only way the Studio reaches MOGA.
- MCP: `moga mcp` over stdio, only the operations in `agent/tools.json` and `OUTSIDE_OPS` in `agent/toolset.ts`, each with annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) from the operation's `mutates`, `writes`, `destructive`, `idempotent` and `openWorld` (also `npx -y moga-studio mcp` from the npm package).
- The agent's own toolset (`agent/toolset.ts`) includes the file tools. Its `read` accepts composition filters. Outside MCP clients supply their own file tools.

## How to get to it (user POV)

A developer types `moga <op>`, an outside agent (Claude Code, Codex) connects to `moga mcp`, and the Studio calls the HTTP API. A new capability is an operation in `ops/registry.ts`, never a UI-only feature.

## Driving it with verify-moga

Call the same operation on all three and compare:

```bash
node cli/moga.ts timeline teaser --project $RUN/project
curl -s -X POST http://127.0.0.1:$PORT/api/ops/timeline -H 'content-type: application/json' -d '{"composition":"teaser"}'
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"verify","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"timeline","arguments":{"composition":"teaser"}}}' \
  | node cli/moga.ts mcp --project $RUN/project | jq -c 'select(.id==2) | .result.content[0].text'
```

Proof for a new operation: it shows in `node cli/moga.ts --help`, and answers over HTTP with the same result. Verify the agent cannot call it by name, through `load_tools` or inside `run` unless approved. An external agent reads and edits `compositions/<name>.tsx` with its own tools and calls `lint` after writing. Check that `pending_changes` names the client. Directories such as Glama grade each tool's description, parameters and annotations from `tools/list`: say what it returns, when to use it instead of a sibling, and describe every parameter.

### Read and edit a dense composition

Run `node --import ./test/home.ts --test test/files.test.ts test/chat-tsx.test.ts test/toolset.test.ts test/mcp.test.ts`. The built-in agent opens a composition with baked motion, quotes a clip and mentions the composition. Check for key counts in place of the arrays. Read the interval from 6 to 10 seconds on one track. The result excludes clips ending at 6, starting at 10 and on other tracks. Read the matching id with `detail: "full"` and replace its source. Even when two clips share a line, the other clip and every key stay intact. Verify that `nest_composition` and `use_template` are unavailable through the agent and local MCP.

## Gotchas

- `tools/list` shows the core tools by default (`MOGA_MCP_TOOLS=all` includes loadable tools); filter it with `jq` instead of printing it.
- The MCP server starts on the project given by `--project`; without it, call `use_project` first.
