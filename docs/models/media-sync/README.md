# Media sync model

A TLA+ model of one media file in a live-synced project, added on device A and wanted on device B (docs/decisions/sync.md#media-states).

- `Media.tla`: the naive way, bytes thrown away as soon as nothing names them and a finished download shown as is. TLC breaks both rules.
- `design/Media.tla`: the design. TLC checks every state (448) and breaks neither rule.
- `media-states.mmd`: the two state machines a person sees.

Rules: B never shows a version other than the one the project names (as far as B knows); until 30 days after a delete, the cloud or A still has the bytes.

Left out: more than one B, A's offline edits replayed later, chunks and resuming, the quota, the browser's on-demand downloads, two copies adding the same file or the same path.

Check the design:

```sh
java -cp tla2tools.jar tlc2.TLC -config design/Media.cfg design/Media.tla
```

Draw the charts and bug stories (naive against design), with the statechart skill:

```sh
node .agents/skills/statechart/scripts/statechart.mjs from-spec Media.tla --fixed design/Media.tla --label 设计方案 \
  --expect-broken BNeverHasIt,NeverWrongFile,NothingLost --cover --png
```
