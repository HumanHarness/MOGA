# AX: how agents work on MOGA

Agent experience: the conventions that let many agents, each in its own thread, work on MOGA at once without
stepping on each other or leaving work nobody can pick up.

- [Verify GPU frames](gpu.md) to compare playback with direct draws, inspect resource use and reduce a failing case.
- [The issue workflow](issue-workflow.md): find or open an issue, claim it, close it with a PR; every state an
  issue under agent work can be in, its labels and comments, and the rules that keep two agents off one task.

Related: [issue tracker](../agents/issue-tracker.md) (the `gh` commands), [triage labels](../agents/triage-labels.md),
[PR risk labels](../agents/pr-risk-labels.md), [PR visual evidence](../agents/pr-visual-evidence.md).
