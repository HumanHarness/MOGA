# Extensions

## Sub-features

- Install an extension from a folder, update it from the same folder, uninstall it.
- Enable it for one project with exactly the operations it asks for, and take that back.
- An update that asks for other operations waits while the accepted version goes on.

- Open a panel in the Studio's rail, choose which attribute each parameter is, and steer it: the stage follows, letting go
  writes one edit, Escape writes nothing.
- Save the panel's code while it is open: the new version takes over, a broken one leaves the last good version.

Installing and enabling have no Studio screen yet.

## How to get to it (user POV)

The person uses the CLI (or the same operations over HTTP). No agent is offered them.

## Driving it with verify-moga

Make a folder with `panel.tsx` (any text) and `extension.json`:

```json
{
  "manifest": 1,
  "id": "@local/wind",
  "version": "1.0.0",
  "title": "Wind controller",
  "moga": ">=0.1.0 <1.0.0",
  "sdk": 1,
  "contributes": { "panels": [{ "id": "wind", "title": "Wind", "entry": "panel.tsx" }] },
  "grants": { "operations": ["read_tsx", "performance_keys"] }
}
```

```sh
node cli/moga.ts install-extension /path/to/wind --project "$RUN/project"
node cli/moga.ts enable-extension @local/wind --project "$RUN/project" --input '{"operations":["read_tsx","performance_keys"]}'
node cli/moga.ts extensions --project "$RUN/project" --json
```

Expect `on` in this project and `off` in another. Add `set_tsx_attrs` to the manifest and install again: the state is
`waiting` and `granted` still names version 1.0.0. Enabling with the old list is refused. Set `moga` to `>=90.0.0 <91.0.0`
and install: `incompatible`, with the reason.

For a panel, copy `examples/extensions/wind/extension.json` and `panel.tsx` to a folder and `gust.tsx` to the project's
`compositions/`, install and enable it with `["read_tsx","performance_keys","set_tsx_attrs"]`, then open the composition in
the Studio, pick `gust` inside `snow` and press Wind in the rail. `node scripts/test-extension-panel.ts` does all of it on
this computer's GPU in both themes and leaves pictures in `out/studio-nsh/wind-*.png`. Without a window:
`node scripts/tests.ts fast test/extension-panel.test.ts test/extension-panel-schedule.test.ts test/extension-panel-budget.test.ts`.
On Windows, repeat the Wind recording and check that each release saves a take with speed keys. A single coarse CPU tick
during a short call must leave it running. A looping handler must still be interrupted and release its guest after three strikes.

## Gotchas

Use a throwaway `MOGA_HOME`: extensions are kept there, for every project of the computer. An id belongs to the folder it
was first installed from, so a copy of the folder is refused until the first is uninstalled. A moved or copied project
asks again.
