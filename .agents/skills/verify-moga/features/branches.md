# Project branches

## Sub-features

- `fork_branch` starts a named project branch at an explicit project commit.
- `read_branch` lists versions and composition paths. With a path it returns the TSX source and its relative TSX imports and imported source package files for that version.
- `set_branch_attr` changes one attribute if the expected head still holds.

## How to get to it (user POV)

Use the CLI or HTTP. An agent only lists branches with `search { kind: "branch" }`. Take a snapshot, then try two edits to a nested composition from that base. Keep the same open project throughout.

## Driving it with verify-moga

Launch a disposable project with `compositions/main.tsx` importing `./nested/layers.tsx` (use `engine/fixture/source/layers.tsx` for that file).
Use the CLI with `--project "$RUN/project" --json` and HTTP at `POST /api/ops/<name>`.

1. Call `snapshot {name:"initial"}` over HTTP. Save its full id as BASE.
2. Run `node cli/moga.ts fork_branch a "$BASE"` with the project flags. Fork b over HTTP with the same base.
3. Call `set_branch_attr` over HTTP with branch a, expected BASE, path `compositions/nested/layers.tsx`, element bar, attr radius and value `"{11}"`. Repeat on b with `"{22}"`. Resend the last call with BASE and verify refusal.
4. Read a with `read_branch a compositions/main.tsx` on the CLI and b with HTTP `read_branch` at the same path. Check the nested sources for 11 and 22. Read b with version BASE for the original 30. Compare the working file and history log to their bytes just after the snapshot.
5. Over MCP, check that the three operations answer that they are the person's and that `search { kind: "branch" }` lists a and b with their heads.

## Verify a source package across copies

Run `node --test test/branches.test.ts`. The four-way comparison test imports `@moga/callouts`, forks four branches and pins them at 1.5 seconds. It changes the local package, reopens the comparison on a copy without the package or original history, and compiles the sources sent to the preview. Check that a changed working source blocks adoption and that restoring its original bytes permits adoption. Missing or corrupt branch objects must stop a read, even if a working copy exists.

## Gotchas

The head after an edit is local to branch history. Use it with `read_branch`. Untracked imports cannot be filled in from the open project. The open project keeps its own history. Cloud saves and live sync take the branch sources and versions with them. Public links and Marketplace packages leave them out.


## Compare and use a version in Studio

In a disposable project with a single TSX composition and the engine Wasm build available, fork four branches named A, B, C and D from the same base and give each a different attribute edit. Return to the same composition. History offers **Compare branches**. Select the branches in the order C, A, B, D. The second picture (slot B) shows branch A. Focus that picture, choose it and cancel the dialog. The comparison stays open. From `studio/` run `nsh test --target web test/branch-comparison.test.tsx` for this read-only journey.

Only on a disposable instance whose server URL and project directory you verified, confirm the choice. Check that the open composition now has the reviewed values, that `list_branches` still names all four branches, and that one undo restores the original bytes. A changed branch head, a modified dependency, or more than one changed source file must stop the edit. Use [the harness check](branch-review.md) to exercise pinned comparisons through both agent paths.
