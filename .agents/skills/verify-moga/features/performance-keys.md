# Recorded input as editable keyframes

## Sub-features

- Convert pointer position, pen pressure, presses or one MIDI control into a numeric TSX attribute.
- Preserve pauses and releases. Try a retake over one stretch or reverse the output range.

## How to get to it (user POV)

Open the [local pad](../../../../docs/performance/capture.html), draw, release and save. Follow the [walkthrough](../../../../docs/performance/README.md) or ask an agent to convert a channel using `performance_keys`.

## Driving it with verify-moga

Launch an isolated copy and copy `engine/fixture/source/layers.tsx` into its compositions folder. Compare all three surfaces as in [surfaces](surfaces.md), using `MOGA_MCP_TOOLS=all` for tool discovery.

```sh
node cli/moga.ts performance-keys --project "$RUN/project" --json --input '{"channel":"x","low":10,"high":110,"takes":[{"from":0,"to":1000,"points":[{"ms":0,"kind":"down","x":0,"y":1},{"ms":500.5,"kind":"move","x":1,"y":0},{"ms":850,"kind":"up","x":1,"y":0}]}]}'
node scripts/tests.ts fast test/performance-keys.test.ts
```

Expect a hold at 10 until 0.4005 s, reaching 110 at 0.5005 s. Write the result with `set_tsx_attr` over HTTP to `badge`'s `x` in `compositions/layers.tsx`. Read back through MCP `read_tsx` and compare the value to the CLI output.

## Gotchas

Only the second operation edits a file. Review the destination first. Retakes revise the recording, and the write replaces a complete attribute.
