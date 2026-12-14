# Compare four project branches from chat and external MCP

## Automated proof

Run `node scripts/verify-branch-review.ts` from the repository root. It makes its own temporary MOGA home and disposable TSX projects, starts servers on free loopback ports and cleans up on exit. No credentials or running Studio are required.

- Studio's HTTP client starts a chat. A scripted model asks the built-in agent to fork four branches, change the box position on each and read each result. It requests comparison in reverse order at 1.5 seconds. The script checks the request received by the project.
- A separate stdio MCP client discovers the tools in the default catalog and does the same on four new branches. It checks that the agent cannot adopt a branch, advances one original branch and checks that an invalid pairing of branch and version fails without replacing the last successful comparison.
- The script reads the saved reply through `get_chat`, extracts its comparison with the same function as Studio and requests all four original TSX sources from the preview server. Their positions must still match the earlier review. Both the working file and the project history must be byte-identical to their values at the start of the chat.
- A new copy opened from the local Hub and a separate copy joining a live room must replay the same saved chat at 1.5 seconds. Advance a branch via MCP and choose another in Studio. Check the original copy receives the choice while the old chat keeps the original four pictures.

This checks tool execution, stored references and source selection. Check model planning, drawing and interaction separately.

## Try it with an agent

In a disposable local project with a saved TSX composition, ask the agent to make four alternatives from the same version, keep the current file intact and open a comparison. For a live conversation follow [Agent conversation](agent-conversation.md). For external MCP launch `node cli/moga.ts mcp --project <temporary-project>`. Check the project path before editing.

1. Read the shared base from `history` or create it with `snapshot`. Inspect the composition for the element and attribute to change.
2. Use `fork_branch` with four distinct names and the same base. For each, call `set_branch_attr` with that branch's current head as `expected`. Check the value and head with `read_branch`.
3. Call `show_in_studio` with `compare` in the desired order. Each entry carries `composition`, `branch`, `version` (the exact head just read), and a short `title`. The optional `t` is in seconds. For operations outside the default MCP list, request schemas through `load_tools` and use `run` with `name` and `input`.
4. Check all four pictures and titles in the [version grid](version-grid.md). Advance one branch again, reopen the original chat reply and press its comparison chip. Check that the earlier pictures and time return. A separate external MCP request opens the comparison directly and leaves the chat alone.

Only an explicitly pinned comparison in a successful reply supports replay. Keep branch names together with their versions. A local branch head alone does not identify a version in the project's main history.
