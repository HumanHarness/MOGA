# Compare four project branches from chat and external MCP

The person makes and edits branches, on the command line or in Studio. An agent finds them with `search { kind: "branch" }` and pins them with `link { compare }`. Only the person adopts one, in Studio. `fork_branch`, `set_branch_attr`, `read_branch` and `adopt_branch` answer an agent that they are the person's.

## Automated proof

Run `node scripts/verify-branch-review.ts` from the repository root. It makes its own temporary MOGA home and disposable TSX projects, starts servers on free loopback ports and cleans up on exit. No credentials or running Studio are required.

- The real CLI forks eight branches from one snapshot and moves the box on each, four for the chat and four for the outside client. The working file stays unchanged.
- Studio's HTTP client starts a chat. A scripted model asks the built-in agent to list the branches with `search` and pin its four in reverse order at 1.5 seconds with `link`, giving no versions. The answer of `link` must name each branch's head.
- A separate stdio MCP client does the same with its four branches, giving the versions `search` answered. It checks that the agent cannot fork, edit, read or adopt a branch. The person then advances one chat branch on the command line, and a pairing of a branch with another branch's version fails.
- The script reads the saved reply through `get_chat`, extracts its comparison with the same function as Studio and requests all four original TSX sources from the preview server. Their positions must still match the earlier review. Both the working file and the project history must be byte-identical to their values before the chat.
- A new copy opened from the local Hub and a separate copy joining a live room must replay the same saved chat at 1.5 seconds. Advance a branch on the command line and choose another in Studio. Check the original copy receives the choice while the old chat keeps the original four pictures.

This checks tool execution, stored references and source selection. Check model planning, drawing and interaction separately.

## Try it with an agent

In a disposable local project with a saved TSX composition, make four branches yourself and ask the agent to compare them. For a live conversation follow [Agent conversation](agent-conversation.md). For external MCP launch `node cli/moga.ts mcp --project <temporary-project>`. Check the project path before editing.

1. Read the shared base from `history` or create it with `node cli/moga.ts snapshot --project <dir>`. On the command line run `fork_branch <name> <base>` four times and `set_branch_attr <name> <base> compositions/main.tsx <element> <attr> --value '{…}'` on each.
2. Ask the agent to compare the four branches. It calls `search { kind: "branch", composition }` and gets each branch's base, head and changed paths, with no chat titles or absolute paths.
3. It calls `link` with `compare` in the desired order. Each entry carries `composition`, `branch` and a short `title`, with the head as `version` or no version to pin the head. The optional `t` is in seconds. The answer's `compare` names the pinned versions. Over the default MCP list, `link` is a direct tool. In the built-in chat it is called through `run`.
4. Check all four pictures and titles in the [version grid](version-grid.md). Advance one branch again, reopen the original chat reply and press its comparison card. Check that the earlier pictures and time return.

The same `link` pins compositions the agent wrote in this turn: the built-in chat's files are saved as the turn's commit before the versions are pinned, and the turn's end adds no second commit. Only a successful reply whose call or answer pins every version supports replay. Keep branch names together with their versions. A local branch head alone does not identify a version in the project's main history.
