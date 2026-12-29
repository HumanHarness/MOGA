# Exports that go on

## Sub-features

A video export writes its picture in parts of about two minutes of work each, hidden beside the video, and joins them at the end. Cut off, it keeps them: exporting the same again draws only the rest. `unfinished_exports` lists what was cut off and removes it.

## How to get to it (user POV)

Start a long export, end MOGA half way and export the same again: its progress starts where it was.

## Driving it with verify-moga

Run `node cli/moga.ts render <composition>` on a film that takes more than a few minutes, kill it with `kill -9`, look at `node cli/moga.ts unfinished_exports`, and render the same again: the answer's `cached` counts the frames that were kept. Change the composition first and it is refused, with both choices named: `--unfinished continue` or `--unfinished restart`. Run `node scripts/tests.ts fast test/export-run.test.ts` and `node formal/export/check.mjs` for exports cut off anywhere, by kills and power cuts.

In the web version close the tab, or reload it, half way through and export the same again; `node scripts/tests.ts render test/web-export-resume.test.ts` does (it needs `engine/pkg`).

## Gotchas

An export shorter than the first part keeps nothing when it is cut off. A preview is never kept. A film of other settings is another export, with parts of its own.
