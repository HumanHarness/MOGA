# 0003 Axiomatic design, strict styles, light CI

Status: accepted

## Context

Agents write most of MOGA. Two things drift when agents work fast: module boundaries (a renderer that
imports the web server, lint code inside the stage) and styles (a raw `16` radius here, a hex colour there).
Review catches some of it, late. We want the rules to be checks, not advice.

## Decision

1. **Axiomatic design is the spec.** `design/axioms.json` holds the need, the constraints and seven FR → DP
   pairs at levels 1 (model) to 7 (review). FRs never name a technology. Each DP owns its files and may depend
   only on lower levels, so the design matrix is lower-triangular (decoupled). `docs/design.md` is generated.
2. **The code was restructured to match**:
   - data rules moved out of `core/core.js` into `core/lint.js`;
   - render rules moved out of the stage into `runtime/inspect.js`, injected only by verification;
   - `ops/stage-server.mjs` split out of `server/http.mjs`, so the renderer no longer imports the HTTP surface;
   - lint orchestration and golden CI moved from the registry into `ops/verify.mjs`;
   - every operation carries `fr`.
3. **Design lint** (`scripts/design-lint.mjs`, part of `pnpm lint`) checks FR wording, triangularity, import
   direction, cycles, file ownership, operation FRs, doc freshness, and StyleX token use in `app/src`.
   `test/design.test.mjs` proves each rule fires.
4. **StyleX tokens come from Astryx** (`@astryxdesign/core/theme/tokens.stylex`). M3 Expressive values enter
   through the theme (colours and corner radii from `tokens/tokens.json`), so there is one place to change them.
5. **CI is light.** GitHub runs `pnpm check:fast` (format, lint, types, fast tests) with no browser or ffmpeg.
   Rendering, scene CI with goldens and the headless Studio test run in `pnpm check` locally, from a pre-push hook.

## Consequences

- An upward import or a raw style value fails `pnpm lint` with a rule id and a fix hint an agent can act on.
- GitHub CI drops from a few minutes with Chromium and ffmpeg installs to well under a minute.
- Golden drift is caught before push, not after. Someone pushing with `--no-verify` skips it; CI will not catch it.
