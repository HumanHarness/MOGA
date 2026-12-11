# Downloads from MOGA Hub

## Sub-features

- One download module (`ops/download.ts`) for every download: `hub_import`, `import_package` with a url, and what comes next (media in packages).
- Progress: bytes received and in all, to the CLI (one line on a terminal), MCP (`notifications/progress` when the call has a progress token), the Studio (the card being imported, over `/api/events`) and the `downloads` operation.
- A dropped connection, a stall (no byte for 30 s), 408/425/429 and 5xx are retried with growing, jittered waits (Retry-After when sent); the next request continues from the bytes kept (`Range: bytes=<n>-`, `If-Range` on the ETag). A 4xx fails at once with the server's reason.
- Integrity: a Hub package is checked against the hash it is listed under (every file's hash and the package hash) and its size before it reaches the project; a pieced-together file that fails is downloaded once more from the start.
- Cancel: `downloads --cancel <id>` (or the card's stop button); the import fails with "cancelled" and nothing is left in `<MOGA home>/downloads/`.
- The download runs in the operation's `prepare`, outside the project's lock; only the copy into `components/` takes it.

## How to get to it (user POV)

Library → filter 在线, or the rail's 素材市场 switch (the Marketplace panel, hottest first, no sign-in) → 导入 on a card (a chip of the empty conversation's 试试案例 starter downloads the same way): the card shows a bar, `22 KB / 47 KB · 46%`, `重连中（第 2 次）` while it reconnects, and a stop button. On the command line, `moga hub_import @moga/stat-tile` draws the same on one line.

## Driving it with verify-moga

- `node --test test/download.test.ts`: a local server that cuts, stalls, ignores Range and answers 503/429.
- `node --test test/hub.test.ts`: the Hub's ranged blob answers (206, 416, counted once) and `hub_import` progress.
- Deferred media: build with `pnpm studio:web`, then run `node --import ./test/home.ts --test --test-force-exit test/studio-media-state.test.ts`. Retry a failed picture from the composition, its file tab, the library and the cloud panel. Each restores the original bytes. Stop a download from the library and check its server id and cancellation. The cloud panel retry uses a live-sync status fixture.
- Studio, light and dark: `pnpm hub:local`, a slow flaky front on 8789 for it (first request per blob cut halfway, second 503 with Retry-After), `MOGA_HUB_URL=http://127.0.0.1:8789 moga serve`, then `cd studio && nsh test --target web test/download-shots.test.tsx`.

## Gotchas

- The live Hub serves ranges only once `hub/worker.ts` is deployed; until then a resume gets the whole file again (200) and starts over, which still ends whole.
- A part kept after every try failed stays a day in `<MOGA home>/downloads/`, then is swept.
