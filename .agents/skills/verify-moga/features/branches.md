# Local project branches

## Sub-features

- `fork_branch` starts a named project branch at an explicit project commit.
- `read_branch` lists versions and composition paths. With a path it returns the TSX source and all relative TSX imports for that version.
- `set_branch_attr` changes one attribute if the expected head still holds.

## How to get to it (user POV)

Use the CLI, HTTP or MCP. Take a snapshot, then try two edits to a nested composition from that base. Keep the same open project throughout.

## Driving it with verify-moga

Launch a disposable project with `compositions/main.tsx` importing `./nested/layers.tsx` (use `engine/fixture/source/layers.tsx` for that file).
Use the CLI with `--project "$RUN/project" --json` and HTTP at `POST /api/ops/<name>`.

1. Call `snapshot {name:"initial"}` over HTTP. Save its full id as BASE.
2. Run `node cli/moga.ts fork_branch a "$BASE"` with the project flags. Fork b over HTTP with the same base.
3. Call `set_branch_attr` over HTTP with branch a, expected BASE, path `compositions/nested/layers.tsx`, element bar, attr radius and value `"{11}"`. Repeat on b with `"{22}"`. Resend the last call with BASE and verify refusal.
4. Read a with `read_branch a compositions/main.tsx` on the CLI and b with MCP `read_branch` at the same path. Check the nested sources for 11 and 22. Read b with version BASE for the original 30. Compare the working file and history log to their bytes just after the snapshot.
5. With `MOGA_MCP_TOOLS=all`, check that MCP lists all three operations. Only the read carries the read-only hint.

## Gotchas

The head after an edit is local to branch history. Use it with `read_branch`. Untracked imports cannot be filled in from the open project. The Studio, cloud saves and live sync do not switch branches.
