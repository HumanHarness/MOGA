# Lint and project CI with golden frames

## Sub-features

- `lint <composition>`: what the compiler refuses, missing media, missing translations, a bad example that is back, and the project's rules in `lint/rules.json` (with `--render`, how much two elements overlap). Each issue has a fix hint. MOGA ships no rule about how a picture looks (#2847).
- `ci`: lint every composition, render key frames, compare them with `golden/`, write `out/ci/report.json`; `--update` rewrites the goldens. A TSX composition is drawn by the engine in its own theme: one golden a frame, `golden/<name>/f00042.webp`, 4 to 24 frames spread over its length. A project with nothing to check is an error, not a pass.
- `check-examples`: every bad example still caught by its rule.

## How to get to it (user POV)

Every edit an agent makes answers with lint. A person sees lint issues in the Studio's 反馈与历史. `pnpm scene-ci` runs `ci` on `examples/tobs` and `examples/components`.

## Driving it with verify-moga

```bash
node cli/moga.ts lint teaser --project $RUN/project              # ✓ teaser: no lint issues
node cli/moga.ts ci --project $RUN/project && cat $RUN/project/out/ci/report.json
```

Proof for a new or changed rule: break the composition so the rule must fire (with `patch-composition`), show the issue, fix it, show it gone.

For TSX particles, copy the fountain fixture into the isolated project as `compositions/particles.tsx`.
Set the emitter’s `rate` to 100000 and `life` to 1. Run `lint particles` through the CLI, HTTP and MCP.
Expect one `particle-limit` warning on `spout` at capacity. Raise `life` to 2 for oldest-first truncation.
Restore the fixture and check the warning disappears.

## Gotchas

- Never run `ci --update` on `examples/` to make a failure pass. A golden changes only with a change that means to change how the video looks, and the PR shows the frames.
