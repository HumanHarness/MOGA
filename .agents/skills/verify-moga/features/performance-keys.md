# Recorded input as editable keyframes

## Sub-features

- Convert pointer position, pen pressure, presses or one MIDI control into a numeric TSX attribute.
- Preserve pauses and releases. Try a retake over one stretch or reverse the output range.
- Apply one take to a stretch of multiple attributes and undo it in one step.

## How to get to it (user POV)

In a paused TSX preview select a layer with numeric X and Y and press Record beside Play. Drag, pause, stop and review. Apply writes X and Y together. To record a different channel, open the [local pad](../../../../docs/performance/capture.html), draw, release and save. Follow the [walkthrough](../../../../docs/performance/README.md) or ask an agent to convert a channel using `performance_keys`.

## Driving it with verify-moga

Launch an isolated copy and copy `engine/fixture/source/layers.tsx` into its compositions folder. Compare all three surfaces as in [surfaces](surfaces.md), using `MOGA_MCP_TOOLS=all` for tool discovery.

```sh
node cli/moga.ts performance-keys --project "$RUN/project" --json --input '{"channel":"x","low":10,"high":110,"takes":[{"from":0,"to":1000,"points":[{"ms":0,"kind":"down","x":0,"y":1},{"ms":500.5,"kind":"move","x":1,"y":0},{"ms":850,"kind":"up","x":1,"y":0}]}]}'
node scripts/tests.ts fast test/performance-keys.test.ts
```

Expect a hold at 10 until 0.4005 s, reaching 110 at 0.5005 s. Write the result with `set_tsx_attr` over HTTP to `badge`'s `x` in `compositions/layers.tsx`. Read back through MCP `read_tsx` and compare the value to the CLI output.

Use the walkthrough's `edit.json` with `apply_take` over the CLI, HTTP and MCP. Save the TSX before the first edit, compare the three files after each edit and call `undo` once between runs. Each undo should restore the exact original bytes. Check MCP `tools/list` lists `apply_take` as a write. The tests above also check the engine's values before, inside and after the take and confirm that a bad second target leaves the file unchanged.

In an isolated Studio pointing at that same fixture, run `studio/test/take-pad.test.tsx` to check the preview, redo and cancel. Confirm the server and project directory before starting. Then drag on the badge again, stop and apply. Check for exactly one edit, new X and Y keys in the recorded interval, and byte-for-byte recovery on Undo. Try changing the file between review and Apply and expect no overwrite.

## Gotchas

`performance_keys` is read-only. Passing its result to `set_tsx_attr` replaces the entire attribute. `apply_take` writes only the chosen stretch and excludes its end, even if a point lands there.
