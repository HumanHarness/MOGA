# Sequences: cutting footage

## Sub-features

- `sequence <composition> --shots '[{ src, in, dur|out, sound, lead, lag, transition }]'`: shots end to end in group `cut` (or `--track`), each clip with an `<id>-sound` audio element. A shot's `src` is a media file or `composition:<name>`: a nested composition cut like a clip, its sounds playing inside it.
- `--change '[{ shot, dur | in | out | roll | remove }]'` edits shots by id and ripples the rest; `--insert` adds shots after one.
- `--overlays` (cutaways in `<track>-over`, silent by default), `--music '{ src, volume, duck }'` (pieces `<track>-music…`, ducked under shots with sound ≥ 0.5), `--snap` to beats. Answers with an edit list.

## How to get to it (user POV)

A person asks the agent to cut footage ("cut these interviews to 12 seconds, music under the voice"); the agent calls `sequence` and answers with the edit list. Anyone can call it from the CLI.

## Driving it with verify-moga

```bash
node cli/moga.ts sequence main --shots '[{"src":"media/a.webm","dur":3},{"src":"composition:title","dur":2},{"src":"media/b.webm","dur":"4b","lead":0.5}]' --music '{"src":"media/music.mp3","duck":0.25}' --project $RUN/project
node cli/moga.ts sequence main --change '[{"shot":"a","dur":2}]' --project $RUN/project   # the rest move up 1 s
node cli/moga.ts lint main --project $RUN/project                                        # no errors
```

Proof: the edit list after `--change` has no gap; `look main --grid 3x3` shows the shots. `node scripts/agent-editing.ts <label> [runs] [tasks]` measures editing requests with a live model.

## Gotchas

- A video element is silent: `sequence` adds each clip's sound as its own audio element; a J-cut cannot reach before the file's start.
- A nested composition has no sound of its own to pull out, so `sound`, `lead` and `lag` do nothing on it.
