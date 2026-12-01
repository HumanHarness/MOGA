# PR Lens diagrams for visual-pr

Use this when a PR moves ownership between DPs, adds an operation that several surfaces call, or changes a data
flow (document → compile → stage → frame cache → encoder; Studio → `/api/ops` → registry) that the visual-pr outline
cannot make clear. A local edit or a short call path is explained well enough by the outline. Adapted from Tobs
(BotHarness/DeepSeekBot `docs/agents/visual-pr-pr-lens.md`).

1. Read the whole diff against the merge base. Ground every node and edge in a file, an operation in
   `ops/registry.ts` or a DP in `design/axioms.json`.
2. Write a [PR Lens graph document](https://github.com/coldteadotai/pr-lens/blob/main/skills/pr-lens/references/graph-document.md)
   in `out/pr/<task>/graph.json` (ignored). Choose only the architecture or data-flow views that answer a reviewer's
   question.
3. Validate and render it, look at both themes and fix missing boundaries or misleading arrows:

   ```bash
   npx --yes @coldtea/pr-lens-cli@0.7.0 validate out/pr/<task>/graph.json
   npx --yes @coldtea/pr-lens-cli@0.7.0 render out/pr/<task>/graph.json --out out/pr/<task>/rendered --theme both --no-config
   ```

4. The PR body stays visual-pr's. Convert the SVGs to PNG (R2 refuses SVG), publish them with
   `pnpm evidence:publish`, and add them to the body's Change outline or a PR comment, linked to the code they explain.

Use the CLI's local validate and render only; its hosted canvas, GitHub Action and model-powered analysis are separate
integrations.
