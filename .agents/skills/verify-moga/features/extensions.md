# Extensions

## Sub-features

- Install an extension from a folder, update it from the same folder, uninstall it.
- Enable it for one project with exactly the operations it asks for, and take that back.
- An update that asks for other operations waits while the accepted version goes on.

No extension code runs yet and the Studio has no control for this: the panel SDK is #1408.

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

Calls made for an extension have no public entrance yet, so drive those with
`node scripts/tests.ts fast test/extensions.test.ts test/extension-access.test.ts`.

## Gotchas

Use a throwaway `MOGA_HOME`: extensions are kept there, for every project of the computer. An id belongs to the folder it
was first installed from, so a copy of the folder is refused until the first is uninstalled. A moved or copied project
asks again.
