# Creative directions

## Sub-features

- Fork from one recorded composition version and retain the intent behind each direction.
- Save a new version with optional feedback by id. Choose a specific version and keep every alternative.
- Read the source, base, head and retained versions of each direction across separate calls.

## How to get to it (user POV)

An agent uses the Versions tools, or a person uses the CLI. Start from a full commit id from history or snapshot.
Open an older version for editing with restore restricted to the one composition path. Save the resulting commit id
to the intended direction. The working composition stays as it is when a person chooses a version.

## Driving it with verify-moga

Launch the default example with the helper. Use the run's project and home for every call.
See [surfaces](surfaces.md) for the CLI, HTTP and MCP requests.

1. Run `snapshot Shared` and keep its id. Run `fork-direction --path compositions/teaser.json --direction A --commit <id> --intent Reveal`.
2. Over HTTP, call `fork_direction` with the same path and commit, direction B and intent Hold. Change the title
   with `patch_composition` and read the new commit id from `history`.
3. Call `save_direction` on A with the new commit and the shared id as `expected`. Repeat with the stale expected id and check that it fails.
4. Over MCP, call `choose_direction` with the path, direction A and new commit. With `MOGA_MCP_TOOLS=all`, check
   `tools/list` for the four operations. Only `list_directions` is read-only.
5. Compare `list-directions compositions/teaser.json` with HTTP and MCP `list_directions` for the same path.
   All three show A at its new head, B at the shared version and the choice at A's exact commit.
   Fork C with `source` A and the shared id. Confirm C starts there while A stays at its newer head.

## Gotchas

- Only files tracked in the requested commit qualify. A file in the working folder alone is insufficient.
- The scope is a whole composition. Sequence restores and edits in the same project copy.
- `choose_direction` records no verdict. `pick_variant` explicitly marks all alternatives.
