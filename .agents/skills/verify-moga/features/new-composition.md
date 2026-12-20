# New composition

## Sub-features

- Create a layer composition by default. A track composition starts on one empty track, `v1`.
- New composition is available from the library, the tab column’s + menu and Shift+N. The library tooltip follows the shortcut in Settings.

## How to get to it (user POV)

Open a project and press Shift+N. Name the composition, choose Track composition and create it. The new tab’s timeline shows track 1. Open the dialog again and check that Layer composition is selected. Cancel leaves the project unchanged.

## Driving it with verify-moga

```sh
node cli/moga.ts new_composition cut --tsx --timeline tracks --project "$RUN/project"
node cli/moga.ts timeline_rows --composition cut --project "$RUN/project"
node scripts/tests.ts fast test/composition-rpc.test.ts test/key-presets.test.ts test/locales.test.ts
node formal/new-composition/check.mjs
pnpm web:build
SEED=2311 STEPS=40 MOGA_WEB_DIST=web/dist node --import ./test/home.ts --test --test-force-exit --test-name-pattern='New composition' test/web-boot.test.ts
```

Read `timeline_rows { composition: "cut" }` over MCP too. Expect `layout: "tracks"` with `v1` and no clips. Without `--timeline`, expect `layout: "layers"` with no rows.

## Gotchas

Shift+N leaves text fields alone. A project without TSX may use JSON for CLI creation by default. Studio requests TSX explicitly. The keyboard action opens the same dialog as the library button. Changing an existing composition’s format keeps its kind.
