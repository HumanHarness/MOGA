# Media packages

## Sub-features

- `set_media_info <media>`: what a file is for (`use`: sound music/sfx/voice/ambience, video footage/loop/overlay, picture photo/illustration/texture/icon/background), its `loop` (music), `bpm`, `key` and `credit` (author, source, title, license), kept with its id in `library/media.json` (`info`); `null` removes a field. Checked as a package checks it (`ops/media-meta.ts` `checkMediaInfo`).
- `pack_media { folder | files, version }`: a `.mogapkg` of kind `media` (`ops/media-package.ts`), media only, each item with `media` measured by ffprobe/ffmpeg (`ops/media-info.ts`: type, duration, width, height, fps, a sound's 256 peaks) plus what `set_media_info` said and its description (`describe`). Licence CC0-1.0 (default), CC-BY-4.0 or CC-BY-SA-4.0; a BY one refuses a file without `credit.author` and `credit.source`.
- `pack_folder` gives a bundle's media items the same `media` (without ffmpeg they go without it).
- `hub_publish { media: true, folder | files }`: sends it (media as chunks, as a bundle's), then each media item's previews: a cover (picture, video), `preview.m4a` (a sound, at most 30 s, 96 kbps AAC) and `sprite.jpg` (a video's 10 frames side by side). A bundle published with `item_covers` gets the same for its media.
- Hub: `GET /v1/packages` with no kind leaves media packages out (as projects); `kind=media` lists them, `contents` counted by type (`image`, `video`, `audio`). `GET /v1/items` with no kind leaves a media package's items out unless `media=1` (this MOGA sends it); `kind=media&type=&use=` narrows media items, a bundle's too. `GET|POST /v1/items/<hash>/media/<name>/preview.m4a|sprite.jpg` (POST: publisher or MOGA; GET answers ranges).
- Importing a media item keeps `from` (package, version, licence) and the package's info (use, loop, bpm, key, credit) with its id in `library/media.json`, and its description in `descriptions.json` (unless the project already described it); `search kind media` then finds it by those words. `media_credits` lists "Title by Author (source), licence" for every file that names its maker or came under a BY licence.
- `hub_items { kind: "media", type, use }` returns `media`, `audio` and `sprite` URLs; `hub_import <name> --items media:<path>` brings one file in, filed in the package's folder.

- Outside MOGA: `GET /v1/items/<hash>/media/<name>/file` streams the file whole from its pieces (a download of its package; every media item carries it as `file`), and the Hub's MCP server (`/mcp`) has `search_media { query, type, use, limit }`, answering with duration, size, licence, credit, `file`, `preview` and the MOGA import command; `/llms.txt` names both.
- `add_sound`'s description points the agent at `hub_items { kind: media, use: sfx | music }` and `hub_import --items media:<name>` when the project has no sound for the job.

## How to get to it (user POV)

Studio: the 素材市场 rail switch → the media chips 图片 / 视频 / 音乐 / 音效 (a second chip group beside 全部 / 组件 / 素材包 / 工程, `studio/features/market-media.tsx`). They list files one by one (hub_items kind media, by type and use; the same file in two packages shows once, by its `sha256`). A sound card has ▶ (its `preview.m4a`, one sound at a time through `listen.ts`), a waveform from its peaks that fills as it plays, and its length. A video card scrubs through its 10 frames as the pointer moves. A picture card shows its size. Each card shows who made the file and, under a BY licence, the licence. 导入 brings that one file in (hub_import items). Enter searches. From the CLI or an agent: `moga set_media_info media/sfx/whoosh.ogg --use sfx`, `moga pack_media --folder sounds --version 1.0.0`, `moga hub_publish --media --folder sounds --version 1.0.0`, `moga hub_items --kind media --use sfx`, `moga hub_import ui-sounds --items media:sfx/whoosh.ogg`. The Studio's 图片 / 视频 / 音乐 / 音效 chips and media cards come in a later change.

## Driving it with verify-moga

- Studio, light and dark: `pnpm hub:local` (port 8788, or `--port`), publish the official sounds to it (`MOGA_HUB_TOKEN=local node scripts/sfx-package.ts --publish`) and a few media packages (`hub_publish --media` of `examples/sample`'s pictures, videos and music, one under CC-BY-4.0 with a credit), `moga serve --project <a copy of examples/sample>` with `MOGA_HUB_URL` set to it, then `cd studio && nsh test --target web test/market-media.test.tsx`.
- `node --test test/media-packages.test.ts` (no ffmpeg): the info checks, the licence rule, the Hub's default search and item list leaving media packages out, type/use filters, preview routes with ranges, re-publishing new words, importing one sound.
- `node --test test/media-pack.test.ts` (ffmpeg, with the render tests): measuring real files, `set_media_info`, `pack_media`, `hub_publish { media }` previews, a bundle's media under the same filters.
- By hand: `pnpm hub:local`, then in a project with sounds under `media/` and `MOGA_HUB_URL=http://127.0.0.1:8788 MOGA_HUB_TOKEN=local`: `moga hub_publish --media --files media/a.wav --version 1.0.0 --name a-sound`, then `curl "$MOGA_HUB_URL/v1/items?kind=media&use=sfx"` and play the `audio` URL it gives.

## Gotchas

- A MOGA from before media packages refuses one ("this MOGA imports components, bundles and projects"); the Hub keeps them out of searches and item lists with no kind for that reason. Do not make them appear there.
- `media` on an item is outside the content hash: new words or credit for the same files go out as a new version (same content hash, nothing stored twice), which keeps the previews the Hub has for that content.
- An item packed before media info (a bundle such as `@moga/footage`) has no `media`: the Hub types it by its extension, the Studio and the site read the extension too, and nothing defaults to 音效. `node scripts/hub-media-backfill.ts` lists what such items lack (type, duration, size, peaks, cover, frames, sound); `--apply` with `MOGA_HUB_TOKEN` measures and sends them (each counts one download). `node --test test/media-packages.test.ts` covers it with an old-style bundle.
- Imported media in the Studio: `cd studio && nsh test --target web test/market-media-preview.test.tsx` against `moga serve` on a copy of `examples/sample` with `hub_import @moga/footage --items media:footage/leaf-shadows.mp4`, `hub_import @moga/sfx-whoosh --items media:sfx/whoosh/whoosh-fast-soft-01.ogg`, a 6 s composition `media-check` (the clip full frame) and `add_sound` of the whoosh at 1 s: the clip at 0.5, 3 and 5.5 s, the whoosh as a track under it, its library row playing.
- An SVG is a picture ffmpeg cannot read: it is packed with its type only and gets no cover.

## The official sound effects

- `node scripts/sfx/build.ts [--only <category>]`: renders the 80 recipes (`scripts/sfx/recipes/`) to `out/sfx/<category>/*.ogg|.wav`, writes `out/sfx/sounds.json` and the listening page `out/sfx/index.html`, and fails on a sound that is silent, too hot, has DC or does not last as its description says.
- `node scripts/sfx-package.ts [--version] [--only <category>] [--skip-build] [--publish]`: packs `@moga/sfx` and `@moga/sfx-<category>` into `out/packages`; `--publish` sends them as MOGA (MOGA_HUB_TOKEN). Try it against `pnpm hub:local` (`MOGA_HUB_URL=http://127.0.0.1:8788 MOGA_HUB_TOKEN=local`), then `curl "$MOGA_HUB_URL/v1/items?kind=media&use=sfx&limit=100"`.
- `node --test test/sfx.test.ts`: names, words, clean and deterministic renders, the packages.
