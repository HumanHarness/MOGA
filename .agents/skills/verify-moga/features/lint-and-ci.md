# Lint and project CI with golden frames

## Sub-features

- `lint <composition>`: data rules (tokens, timeline, beat grid, springs settling, dead holds, reading time) and, unless `--render false`, render rules in light and dark (safe area, overflow, overlap, contrast). Each issue has a fix hint.
- Taste rules from `TASTE.md` and code rules in `lint/<id>.ts` (`check-lint-rule`).
- Component rules (`core/component-lint.ts`): a component with more than 6 params, some without `x-moga-group`, is `component/param-groups` (review, once per component; not for one that came as a package), and a component element keyframing a position attr (`x`, `y`, `left`, `top`, `offsetX`, `posX`, `translate…`) is `component/moving-part` (review). A shape's own `width`, `height`, `rotation` are not.
- `ci`: lint every composition and asset, render key frames, compare them with `golden/`, write `out/ci/report.json`; `--update` rewrites the goldens. A TSX composition is drawn by the engine in its own theme: one golden a frame, `golden/<name>/f00042.webp`, 4 to 24 frames spread over its length. A project with nothing to check is an error, not a pass.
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

- Render rules start a browser: allow a few seconds per composition.
- Never run `ci --update` on `examples/` to make a failure pass. A golden changes only with a change that means to change how the video looks, and the PR shows the frames.
