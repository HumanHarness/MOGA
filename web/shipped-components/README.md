# Shipped components

Earlier versions of the sample projects' components (`examples/sample/components/`), each folder exactly as a package
published with it still carries it. The web version cannot bundle: it draws a project component with a build made by
`web/vite.config.ts` and found by the content of its folder (`ops/components.ts` contentKey). When a sample's component
changes, a project published before (the Hub's `@moga/motion-poster` holds `m3e-shape` as it was on 2026-12-07) has a
folder no build matches, and its elements draw nothing. So before a change to a sample's component lands, its current
folder is copied here, under `<pack>-<date>/components/<tag>/`, and kept: never edit these files (a changed byte is a
different key) and never format them.

- `m3e-2026-12-07`: `m3e-shape` before #846 (the version in `@moga/motion-poster` 1.0.0).
- `m3e-2026-12-09`: `m3e-shape` from #846, before its canvas `paint` (#856).
