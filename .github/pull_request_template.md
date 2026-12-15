## Issue

Closes #N <!-- one line per issue this PR finishes; `Part of #N` for one it only advances (docs/ax/issue-workflow.md) -->

## Why the change

One sentence: the problem a person had, and what they can do once this ships.

## Risk

Label the PR `risk:high`, `risk:medium` or `risk:low`, plus its `area:*` labels ([guide](https://github.com/HumanHarness/MOGA/blob/main/docs/agents/pr-risk-labels.md)).

- Level and why: one line.
- What can break and how a person would notice.
- Rollback: for `risk:high`, the version to go back to and the command, and confirm it deploys alone; otherwise how to undo it (usually a revert).

<!-- Feature changes: link the operation contract and human journey. Give the in-app and external MCP results, UI review, TLC bounds, replay seed and any untested cases. See docs/agents/collaboration.md#review-a-feature. -->

## Special things to note

- What else it touches, and where to look hardest.
- Verification: the exact checks and their results (`pnpm check`, `nsh test …`, scene CI, a real run). Say what was not run.
- Design review: for Studio PRs, what a person sees and does now, that each piece of text says something needed, and which themes and languages you checked. Write `n/a` when nothing renders differently.

## Change outline

The smallest views that show the shape of the change: pseudocode, a call tree, a component tree, a file tree, a `diff` of a type or a document (see `.agents/skills/visual-pr`).

For a Studio change, put Before and After screenshots here, light and dark, from the same window size, project and state. For motion or a multi-step interaction (dragging, scrubbing, a sheet that opens) add a short recording. Publish each picture or recording with `pnpm evidence:publish` and embed the returned `https://media.botharness.ai/pr/…` URL; never commit them ([guide](https://github.com/HumanHarness/MOGA/blob/main/docs/agents/pr-visual-evidence.md)).

AI help is welcome; whoever opens the PR understands and has checked it. No secrets or private data.
