# Explore several directions from one composition (#1274)

A person should be able to try four directions, choose one and revisit any earlier idea with its intent and feedback intact. Run `node check.mjs` here with Node 24. All state lives in memory.

## Findings

- `ops/history.ts` already stores files by hash. Its `head()` reads the last commit in the log. A direction needs a separate pointer to its current commit so another direction can advance independently.
- Each direction names its source direction, base commit, current commit, intent and frame range. At creation all four reuse the exact same frozen version. Editing copies the element array and changed caption while sharing all untouched captions by identity. An edit with a stale head fails.
- The check chooses A, advances B, then starts E at B's earlier caption “March 2”. B still says “March 3”. Feedback stays with its direction and reviewed commit. Choosing records a direction and commit only. Every direction remains available and no verdict follows from a choice.

## Scope and handoff

This models one composition with text elements at integer frames. A whole composition uses its full span. A narrower span includes its start and excludes its end. A caption crossing a boundary is rejected because changing its text would affect frames outside the span. Further branches may only narrow or retain that scope. The check covers object identity and data isolation. It leaves rendering, nested dependencies, persistent storage, live sync and applying a choice to the project untested.

- **#1223** can resolve the base from the existing commit tree and run `edit_tsx` and compilation against the selected direction. Check the expected head before advancing it. Validate effects on frames outside the span before supporting edits to shared dependencies.
- **#1231** can anchor feedback by direction, reviewed commit, element id and attribute, and compute a revert from the corresponding tree diff. Keep the reviewed commit reachable after a revert. Record a verdict only when the person gives one.
