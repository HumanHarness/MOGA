# Chat modes, recipes and sequences

## Sub-features

- `list_recipes [motion|edit]` (also `search` kind `recipe`): every recipe as a signature, `lower-third(name, role?, side="left", hold?)`, with its description and params. A project's own `recipes/<name>.ts` win over MOGA's `recipes/`.
- `use_recipe <composition> <recipe> --params '{…}' [--at s] [--id x] [--into group]`: builds the recipe's elements, ids `<id>-<part>`, times from `at`, every key on a frame. Again with the same id: rebuilt in place, `at` kept. A wrong or missing param answers with the signature.
- `sequence <composition> --shots '[{ src, in, dur|out, sound, lead, lag, transition }]'`: shots end to end in group `cut` (or `--track`), each clip with an `<id>-sound` audio element; `--change '[{ shot, dur }]'` ripples; `--insert`, `--overlays` (cutaways in `<track>-over`, silent), `--music '{ src, volume, duck }'` (pieces `<track>-music…`, ducked under shots with sound ≥ 0.5), `--snap` to beats. Answers with an edit list.
- `new_chat --mode motion|edit`: the chat's agent gets that mode's operations from the start, a craft brief and the mode's recipes as signatures in its system prompt.

## How to get to it (user POV)

A person starts a chat for motion design or for editing; the agent builds titles, lower thirds and lists by calling recipes, and cuts footage with `sequence`. Anyone can call both from the CLI.

## Driving it with verify-moga

```bash
node cli/moga.ts list_recipes --project $RUN/project
node cli/moga.ts use_recipe main lower-third --params '{"name":"Vain","role":"MOGA 创始人"}' --at 2 --project $RUN/project
node cli/moga.ts sequence main --shots '[{"src":"media/a.webm","dur":3},{"src":"media/b.webm","dur":"4b","lead":0.5}]' --music '{"src":"media/music.mp3","duck":0.25}' --project $RUN/project
node cli/moga.ts sequence main --change '[{"shot":"a","dur":2}]' --project $RUN/project   # b moves up to 2 s
node cli/moga.ts lint main --project $RUN/project                                        # no errors
```

Proof: the edit list after `--change` has no gap; `look main --grid 3x3` shows the pieces. `node scripts/agent-modes.ts <plain|mode> [runs] [tasks]` measures modes against no mode with a live model.

## Gotchas

- A video element is silent: `sequence` adds each clip's sound as its own audio element; a J-cut cannot reach before the file's start.
- Recipes run with MOGA's permissions, like lint rules; `import_item` does not copy them.
