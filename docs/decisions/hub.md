# MOGA Hub decisions

MOGA Hub (`hub/worker.ts`, DP14) lists packages and serves them by content hash. These are the decisions about what it counts and how it ranks.

<a id="tags"></a>

## Tags: kept beside the filing, written one way, carried outside the hash

An item's tags are kept in the library's filing store (`library/folders.json` `tags`, by `<kind>:<name>`, `ops/organize.ts`), not in the item. Tagging a component must not change its files: its content hash would differ, an imported copy would read as changed and `hub_update` would think there was something to publish, and its description would go stale. One store also tags every kind of item the same way, follows renames and deletes with the filing, and travels with a project package, which already carries that file. A description's tags (`describe`) count as the item's too.

A tag is normalised one way by everyone (`ops/tags.ts`, which the Hub imports): trimmed, Latin letters lowercase, spaces as hyphens, at most 24 characters, any language, at most 8 per item (5 from the agent in one call). The agent writes short English tags unless the person works in another language, so the Hub's hot tags do not split across languages.

A package's manifest has an optional `tags` (and a bundle's items each theirs), outside the content hash, so an older MOGA reads it unchanged and retagging never makes a new version. Without tags given, a package carries what its items carry (`package_tags`): a component's own, the tags a folder's items share most, a project's library's most used. Importing puts them on what it brings.

On the Hub a package's tags are its newest listed version's (`package_tags`, migration 0011, `hub/tags.ts`), rewritten whenever that version changes (publish, yank, delete). Search narrows to one (`?tag=`, `hub_search { tag }`) and finds a tag as a word. Hot tags (`GET /v1/tags/hot`, `hub_hot_tags`) count listed packages per tag, each package adding 1 and up to 1 more for its downloads in the last 30 days (d / (d + 10)), and show a tag only once 2 packages carry it, so one publisher's one-off word and one busy package cannot make a tag hot. Migration 0011 fills the table from the newest manifests and from the comma-separated tags of the public projects that moved into the Marketplace; `move-projects` writes those tags into the package it makes.

Descriptions travel the same way: a component package's manifest has `described` (the text and spans `describe` wrote, when it still describes the component as it is) and each bundle item its own, outside the hash; an import writes one only where the project has no description of its own, so a person's words are never replaced. The Hub lists an item with its description (a media file's says what it shows, not only that it is a picture), searches packages and items by it, and a component's card carries it as `described`, so an agent reads what a thing is from `hub_search` without downloading it. `import_file` takes an optional `description` and `tags` for what it brings in.

Publishing the same content again (the same version and hash) with other tags or descriptions updates them in place: the stored manifest, the file served for that hash and the tag index follow, and no new version is made. Tags are not content, so changing them should not cost a version. MOGA's own packs say their tags in their publish scripts (`PACKS` in `scripts/official-package.ts`, the samples, and each sound effect's own tags with `sound-effect`), with words they share, so the hot tags are not empty at launch.

Why: tags are for finding things, in the library and in the Marketplace; they should cost nothing to change and never touch what renders. Counting packages first and downloads second keeps hot tags about what many people make, not what one package's traffic says.

Enforced by: [tags](../../test/tags.test.ts), [tags on the Hub](../../test/hub-tags.test.ts).

<a id="popularity"></a>

## Popularity: downloads per visitor and day, rankings computed on request, favorites outlive packages

A download is a package file (`GET /v1/blobs/<hash>`, its rest after a cut counting nothing more) or a shadcn item (`GET /r/<package>[/<tag>].json`). It adds one to the package's all-time `imports` and to its row for the UTC day in `downloads`, once per IP, package and UTC day: the same address taking the same package again that day, as a file or an item, counts nothing (`hub/counts.ts`, migration 0009). The IP is Cloudflare's `CF-Connecting-IP` and is never kept: `download_visitors` holds only an HMAC-SHA256 of it under that day's salt, 32 random bytes in `download_salts` made by the day's first download, and that download deletes salts and visitors older than yesterday, so at most 2 days are kept and once a salt is gone nobody can tell its visitors apart. The projects a package was imported into (`projects`, from the opaque id MOGA sends in `x-moga-project`) count as before, whatever the address.

A page that imports a component as an ES module with no build (`GET /m/<package>/<tag>.js`) loads it on every view, so that is not a download: it adds one to `packages.module_loads` and to the day's row in `module_loads`, every load, and no ranking reads it. Cards carry `module_loads` beside `imports`; the Studio and the website do not show it yet.

Counts made before migration 0009 stay as they were: earlier `imports` and `downloads` include every module load and repeated download, and are not recounted. Hot and rising, reading the last 14 days, settle within two weeks of the change; the all-time `downloads` ranking keeps the old excess.

Search takes `sort`, modelled on the Tobs Marketplace's rankings (BotHarness/DeepSeekBot `docs/decisions/marketplace.md`):

- `hot`: downloads in the last 7 days; ties go to favorites, then all-time downloads, then the name.
- `rising`: downloads in the last 7 days minus the 7 days before, for packages with at least `RISING_FLOOR` (3) downloads this week and more than the week before.
- `new`: first published. `downloads` and `favorites`: all-time counts.

Projects rank the same way: they are packages (kind `project`, [below](#project-packages)), opening one is a download, and the start screen's 发现项目 offers the rankings as filters. The public projects that moved there brought their opens with them (`project_opens` as `downloads`).

Unlike Tobs, which snapshots its rankings once a day from a cron job, the Hub computes them in the search query (the `downloads` table is small, and search answers are cached for 30 seconds). Counting once per IP and day stops one page's views or one client's retries from raising a package, but not someone with many addresses: revisit before a ranking decides anything of value.

A signed-in person keeps favorites (`favorites`, one row per person and package; `packages.favorites` counts them). Only a package on the Hub can be added. When a package is unlisted, loses its last listed version, or is deleted, its favorites stay on each person's list marked unavailable (`unlisted`, `taken-down`, `deleted`) and can still be removed; a deleted one keeps the title it had and is marked `deleted_at`, so a new package that later takes the name is not kept by them.

Why: the website and the Studio need a "what is good right now" view that is not just "newest", and people asked to keep packages they like. Counting per day is the least data that supports a week-over-week ranking. Module loads were counted as downloads at first, which ranked the packages on busy web pages by those pages' traffic; they are kept apart because how much a component is used on the web is still worth knowing. A salted hash that lives 2 days is the least that tells today's repeat from a new visitor without keeping who anyone is. Keeping a removed favorite tells the person what happened instead of making it vanish.

Enforced by: [rankings and favorites](../../test/hub.test.ts), [once per visitor and day](../../test/hub-counts.test.ts), [registry items and module loads](../../test/registry.test.ts), [moved projects' rankings](../../test/move-projects.test.ts).

## Whole projects: cloud saves, one upload in chunks

A whole project goes to the Hub as a snapshot: a manifest of its files (path, size, sha256) over chunks of at most 32 MB, each kept once in R2 by its hash (`hub/projects.ts`, `ops/cloud.ts`). A cloud save is private to its owner and counts toward their quota (`users.quota`, else `HUB_QUOTA`, else 1 GB) over the distinct chunks of all their snapshots. Sharing a project with others is not done here any more: it is published to the Marketplace as a project package ([below](#project-packages)). Public projects made before that moved there; the ones that could not (a licence the Marketplace refuses) still open by their id, as a copy whose `moga.json` `from` names the source and its license.

Two computers saving one project are kept simple: each folder remembers the snapshot it last matched (base). A save over a newer cloud save is refused unless forced, and a forced one leaves the other in the history (the newest 10 snapshots and the published one are kept). A pull updates a folder with no changes of its own since base; otherwise it opens the cloud's newest as a project beside it. No file is merged and nothing is ever overwritten silently.

Why chunks and not the one-file `.moga` pack: a Worker request carries at most 100 MB, footage makes projects large, and a save after a small edit should send only what changed. Chunks are also exactly what `ops/download.ts` already fetches with resume and a hash check.

Enforced by: [cloud saves](../../test/cloud.test.ts).

<a id="package-media"></a>

### Package media: a bundle's video and sound, kept in the same chunks

A bundle can carry media items: footage, sound and stills filed under `media/` (`ops/package-format.ts` `MEDIA_TYPES`), each at most 256 MB and 1 GB together. A `.mogapkg` made locally holds them in its zip, stored uncompressed. The Hub keeps them apart: before publishing, `ops/hub.ts` takes them out of the zip (`splitMedia`), lists each file's pieces in the manifest's `remote` (size and the sha256 of each 32 MB chunk) and sends the pieces the Hub lacks to `/v1/chunks`, then the slim package. The Hub refuses a package whose pieces are not all there (409 with `missing`), records them in `package_chunks`, hands them out with `GET /v1/chunks/<hash>?package=<hash>` while that version and its package are listed, and the sweep leaves them alone. `hub_import` fetches the pieces, checks each and the whole file against the package's hashes, and puts the full package back together (`joinMedia`) before importing it.

The package hash covers each file's sha256, not the zip, so the slim and full copies are the same version. A slim copy imported by hand is refused, so a bundle never comes in without its media.

Why the project chunks: a Worker request carries at most 100 MB, the same footage in a project and a package is stored once, and `ops/download.ts` already fetches chunks with resume and a hash check.

Enforced by: [package media](../../test/hub.test.ts), [media in a bundle](../../test/bundles.test.ts).

<a id="media-packages"></a>

## Media packages: pictures, video and sound as a kind of their own, found by type and use

Decided (2026-12): media are a package kind of their own, `kind: "media"` (`ops/media-package.ts`, `pack_media`, `hub_publish { media: true }`), because people and search filter by what a file is: a picture, a video, music or a sound effect. A media package has a bundle's shape (`folder`, `items`, `files`, `remote`) with every item a media file under `media/`, its files under `media-package/` in the zip, and travels exactly as a bundle's media do: chunks on the Hub, listed and imported item by item (`importBundle`), ranked, favorited and yanked as any package. Each media item says what it is in the manifest (`items[].media`, `ops/media-meta.ts`): `type` (image, video, audio) from the file, `use` (music, sfx, voice, ambience; footage, loop, overlay; photo, illustration, texture, icon, background), what ffmpeg measured when it was packed (`duration`, `width`, `height`, `fps`, 256 min/max `peaks` for a waveform) and what a person said (`set_media_info`: `loop`, `bpm`, `key`, `credit`), with its `title` and `description` (from `describe`). A bundle's media items carry the same, so a transitions pack's whooshes are found under 音效 too. None of it is in the content hash: new words or a corrected credit go out as a new version of the same files, which stores nothing twice and keeps the previews the Hub has for them.

- **Licences.** A media package is CC0-1.0, CC-BY-4.0 or CC-BY-SA-4.0; a BY one names who made each file and where it came from (`credit.author`, `credit.source`), or packing and the Hub refuse it. Code licences (MIT, GPL) say nothing sensible about a sound. Stock libraries that forbid passing files on in a library (Pixabay, Mixkit, Pexels, Unsplash, Sonniss) can never be published, whatever is claimed.
- **Previews, outside the hash.** After publishing, MOGA sends each media item's cover (a picture scaled, a video's frame), a video's ten frames side by side (`sprite.jpg`, for scrubbing on hover without a video decoder per card) and a sound's first 30 seconds (music from its loop) as `preview.m4a`, at most 512 KB each, to `/v1/items/<hash>/media/<name>/…`, served with ranges. Hearing one counts no download.
- **Older MOGA.** A MOGA from before this refuses a media package ("this MOGA imports components, bundles and projects"), so the Hub leaves media packages out of `/v1/packages` and their items out of `/v1/items` when no kind is asked, as it does projects; this MOGA asks with `kind=media`, or `media=1` for every item.
- **Kept with the file once imported.** Importing a media item (`hub_import`, `import_package`) records in `library/media.json` the package it came from with its licence (`from`) and the info its package gave it (use, loop, bpm, key, credit), and writes its description (`descriptions.json`), so the project still credits it and its own search finds it by those words (`ops/media-import.ts`). What the project already said about the file is its own and is kept. `media_credits` lists the lines to put under a video.
- **In the Studio.** The Marketplace's media chips (图片, 视频, 音乐, 音效) are a second group beside the package chips and list files, not packages. Each chip takes its element's colour on the timeline: a picture green, a video clay, music pink. 音效 is amber, so it is told from 音乐 at a glance. A sound is heard before importing (its preview, one sound at a time). A video scrubs through its frames under the pointer, one strip of stills per card, because a list of playing videos stutters. A file in two packages (a category's pack and the pack of all) is shown once, by its `sha256`, which each media item now carries.
- **Items published before media info say what they are by their name.** A bundle packed before media items carried `media` (`@moga/footage`, MIT) has none, so the Hub gives every media item its `type` from the file's extension, both in what it answers (`withType`) and in the `type=` filter's SQL, and the Studio and trymoga.app read the extension when `type` is missing; neither ever guesses 音效. What packing would have measured comes later: `POST /v1/items/<hash>/media/<name>/info` (publisher or MOGA; `checkMediaInfo`, merging measured fields only, `use` only where there is none) and `node scripts/hub-media-backfill.ts [--apply]`, which downloads each media item lacking something, measures it with ffmpeg and sends its info, cover, frames and sound. A video a bundle imports is filed as a reference (`reference:media/…`), as the library lists it, so its folder shows it.
- **No migration.** Filters read `json_extract` on the items each version already keeps (`versions.items`); an indexed column can come if they grow slow.

Why a kind and not only bundle items: a bundle already carried media, but a person looking for a sound looks by type and use, and a media library (an official sound-effects pack, a photographer's textures) is media alone; one kind with its own licence rule and filters says that. Why the bundle's shape underneath: chunked upload, item import, rankings and covers already worked for it, and copying them would have made two of each.

Enforced by: [media packages on the Hub](../../test/media-packages.test.ts), [packing and previews](../../test/media-pack.test.ts).

### Auto sync: save and take in, never merge

A signed-in person can turn on auto sync for their computer (`set_cloud_sync`, `cloud/sync.json` in the MOGA home; `ops/cloud-sync.ts`). `moga serve` and `moga mcp` then look at their projects every 30 seconds by file size and time only, and save a project when it changed; they ask the Hub for another computer's save every 5 minutes. A command-line operation that writes syncs its project before it ends, so a headless agent's work reaches the cloud too. A sync takes in the other computer's save only when nothing changed here; when both changed it changes nothing and records a conflict, which the person settles by opening the cloud's beside this one (`cloud_pull`) or keeping this one (`cloud_save` force). The version history is the one thing joined: its log only grows, so a pull keeps this folder's lines and adds the cloud's, and a change to the history alone is never a conflict.

Why not merge files: compositions are JSON a person and an agent edit freely, and a wrong merge is worse than a question. Why not a live connection: the Hub is a Worker with no long-lived sockets, and saving every 30 seconds at most keeps requests within its free tier.

Enforced by: [auto sync](../../test/cloud-sync.test.ts).

<a id="project-packages"></a>

## Project packages: a whole project in the market, opened as a new project

A project goes to the market as a package of its own kind (`kind: "project"` in the same `.mogapkg` format, `ops/project-package.ts`), so it is listed, ranked, favorited, versioned, yanked and imported exactly as components and bundles are, under the same open licences. It holds the project's documents and what its compositions need: moga.json without this computer's paths (linked codebases, references outside it), TASTE.md, its tokens, compositions, assets and locales, its own components, skills, code rules and colour looks, how its library files them (`library/folders.json`, `library/media.json`), and the media its compositions use. Media no composition uses, renders, chats, the version history, golden frames, documents, feedback and judgements stay with the project, and packing lists them (`skipped`, with why). Media have the bundle's limits (256 MB a file, 1 GB together) and travel the same way: in the zip when packed by hand, as chunks beside a slim package on the Hub. The cover is a still of one composition (the first unless `composition` names another), the frame of four across it that shows the most, light and dark.

Importing one (`hub_import`, `open_pack`, the market's open link) always makes a new project under the MOGA home, named after it, and never touches the open one; moga.json `from` names the package, version, hash and licence. Every file is checked against its hash first, and the package is never read again.

The Hub lists projects only when asked (`kind=project` on `/v1/packages`, `hub_search { kind: "project" }`); a search with no kind keeps listing components and bundles, the packages one imports into a project. A MOGA from before this change refuses a project package ("this MOGA imports components, bundles and projects" names what it reads), so it must never be offered one. A project is listed whole: it has no items (`/v1/items`), no live preview of its own and no registry items.

### One library: public projects moved into the Marketplace

Decided (2026-12, superseding an earlier "both stay"): a project is one more kind of thing on the Marketplace, so there is one place a project is shared, found and ranked. Before, a public project was a cloud snapshot made public in the projects table (`/v1/projects`, the start screen's 发现项目) while the Marketplace's packages lived in the packages table: two lists of projects with their own rankings, two ways to publish one, and the same project could be in either. Now:

- Publishing a project is `hub_publish { whole_project: true }` (the 工程 menu's 发布到素材市场（工程包）…, the Marketplace's 发布这个工程). `hub_publish_project`, `hub_unpublish_project`, `hub_projects`, `hub_project` and `hub_project_cover` are gone, and the Hub answers 410 to `POST /v1/projects/<id>/publish`.
- The start screen's 发现项目 lists the Marketplace's projects (`hub_search { kind: "project" }`; 精选 puts MOGA's own first, 打开最多 is all-time downloads) and opens one with `hub_import`, as the Marketplace's 工程 view does.
- The projects table keeps private cloud saves only (and the public projects that could not move).
- Licences are the Marketplace's open ones; a project under `CC-BY-NC-4.0` or `view-only` cannot be published there.

The public projects already on the Hub moved with `POST /v1/admin/move-projects` (MOGA only, `hub/move-projects.ts`; `node scripts/hub-move-projects.ts [--apply]` after migration 0010). Each one under an open licence became a project package built from its public snapshot where it is: its video and sound stay in the chunks they are in (a snapshot's chunks are a package's pieces: both are 32 MB, named by sha256) and are listed in the package's `remote`, its other files are read into the package, and it takes the project's title, description, licence, owner, chosen cover, opens (as imports) and opens per day (as downloads). The project then names its package (`projects.package`) and leaves the list of public projects; its public snapshot is kept, so redeploying the Worker before this lists it again (nothing to undo in the data), and an older app's 发现项目 still gets an answer, only without the moved ones. One under another licence, or one a package cannot hold, stays as it was and is reported with why.

Deploying it: apply migration 0010, deploy the Worker, run `node scripts/hub-move-projects.ts` (a dry run that lists what would move and what stays), then the same with `--apply`. Going back: redeploy the Worker before this (the moved projects are listed again, as they were); the packages it made can stay or be deleted (`hub_delete`).

Why one library: a project shared two ways is two places to look and two sets of numbers that never agree; the Marketplace already had what sharing needs (versions, hashes, favorites, rankings, covers, an owner per name). Why not the other way round, packages into the projects table: a package's promise (it never changes, it is checked by hash, it is free to copy and change) is what someone building on a project needs, and a snapshot made none of it.

Enforced by: [project packages](../../test/project-packages.test.ts), [moving public projects](../../test/move-projects.test.ts), [no publishing in the projects table](../../test/cloud.test.ts).

<a id="sample"></a>

### The sample project is an official project package, not part of MOGA

Decided (2026-12): MOGA ships no sample project. The sample is the official project package `@moga/sample` (Chinese, made from `examples/sample`) or `@moga/sample-en` (any other language, from `examples/sample-en`), published by MOGA with `node scripts/sample-package.ts --publish` (MOGA_HUB_TOKEN as `@moga/`). The start screen's 发现项目 pins the one in the Studio's language first, whatever the filter (the other one is not listed), and its 打开副本 opens it the start screen's way (`studio/features/sample.ts` `openSample`): a copy already on this computer opens again with the person's changes, otherwise it comes from the Marketplace as a copy named as the sample is (`hub_import { as }`), and the onboarding tour starts there as it did. Offline it says the sample needs the internet. `new_project` no longer copies a sample; `moga serve` with no project starts an empty one, and so does the web version's first visit (the sample's components' builds stay in the web build, since a tab cannot bundle them).

Why: a sample in every download is footage and music nobody asked for twice, and an old copy of it once it improves; the Marketplace already shows, versions and opens projects. Why pinned and not a button of its own: it is one of the projects to explore, the first a new person should open.

<a id="official-sfx"></a>

### The official sound effects are MOGA's own synthesis, CC0

Decided (2026-12): MOGA's sound effects for motion design (whooshes, swooshes, pops, clicks, ticks, dings, risers, downers, impacts, glitches, typewriter keys and transitions; 80 to start) are made by a small deterministic synthesiser of MOGA's own (`scripts/sfx/`: one seeded recipe per sound, rendered at 48 kHz, peak at −1 dBFS and loudness capped, Ogg Opus), released CC0 and published by MOGA as media packages: `@moga/sfx` with all of them, and `@moga/sfx-<category>` with one category each, so a person takes the twelve whooshes without the rest (`node scripts/sfx-package.ts [--publish]`, MOGA_HUB_TOKEN as `@moga/`). Each sound carries its words in English and Chinese as its description and its tags, `use: sfx`, and a credit naming MOGA. `node scripts/sfx/build.ts` writes a listening page (`out/sfx/index.html`) to judge them by ear before a release.

Why synthesis: every sound is ours to give away, with no third-party terms to follow; the recipes are code, so the library is reviewed, changed and rebuilt like code. Recordings for what synthesis does badly (typewriters, paper, shutters) may come later from Kenney's CC0 packs (kenney.nl/support: "all game assets on the asset pages are public domain licensed (CC0)") or Freesound files that are CC0 one by one, each credited. Not from stock libraries whose terms forbid passing their files on in a library (Sonniss, Pixabay, Mixkit, Zapsplat) or non-commercial ones (BBC RemArc). A music pack is deferred: beds are to be commissioned under CC0 once the Studio shows music.

<a id="live-preview"></a>

## Publishing any library item: a bundle of exactly what is picked

Every library item a bundle carries (a composition, project component, skill, rule, token, media file or colour look) is published from its own right-click menu, and so is a selection of several. One project component alone stays a component package, as before. Anything else is a bundle of exactly the items picked (`items` on `folder_bundle`, `pack_folder` and `hub_publish`), in the same format as a folder's bundle. The menu shows for a person who is signed out too, and asks them to sign in when chosen: a hidden item is never found. The dialog lists what is left out and why, so picking something a bundle cannot carry (an asset, MOGA's own skill, a picture whose file name the format cannot hold) is explained rather than silently dropped.

A bundle of picked items has no folder of its own, so it needs a name and its manifest's `folder`, where an import files it, is its title (its name when the title cannot be a folder name). The Hub and older MOGAs read it like any bundle.

### A composition is a bundle item

Decided (2026-12, with the user): a composition is a bundle item kind of its own, `composition`, rather than a small project package. A project package always opens as a new project, but a composition someone picks from the Marketplace is meant for the film they are already making. The item holds what export_item writes for it under `compositions/<name>/`: its document, the assets it uses, the translations of its strings, and the project tokens and motion presets it names. What it needs that a bundle already carries as items goes beside it as those items, added when it is picked and named in `brought`: the project components it draws, the media files and colour looks it points at, and the compositions nested in it. Its media then travel as a bundle's media do, in chunks on the Hub, and its components get the bundle's tag handling. Its files leave out where a copy came from (`from`), so a composition packs to the same bytes here and in a project that imported it, and an import can tell whether it changed since. Importing it copies it in through import_item's path (`copyInto`) under its own name, once the items it needs are written. Asking for it alone (`items`) brings those items too. A composition whose name or media a package cannot name is left out, saying which.

Compatibility: the Hub checks a bundle with the same `ops/package-format.ts`, so it must be deployed with this before a bundle holding a composition can be published. An older MOGA refuses such a bundle with its "this MOGA imports …" error, naming what it reads, so it never imports half of one.

Enforced by: [a bundle of picked items, a composition item](../../test/bundles.test.ts), [which items offer it](../../test/publish-pick.test.ts).

## Live preview: the Hub builds each package's components, nothing asked of the publisher

A package's cover is a still. To show what a component does, the Hub answers `GET /v1/stage/<hash>` with each of its components (a bundle's in order) set alone in a preview document (the same document `preview_component` makes) with its built module in `doc.components`, and the tokens a stage needs. The website's market page loads it into MOGA's own stage page (the web Studio's `/stage`) in a sandboxed frame and drives it over the stage's host channel (`load`, `frame`, `play`, `pause`, `theme`), so a visitor can play, drag or swipe sideways through it.

- **Built on the Hub, not packed.** Packages hold sources (TypeScript, JSX, their own modules), which only esbuild turns into what the stage loads. Putting a build in the package was ruled out: older MOGA versions refuse a package with files outside its component or bundle, and a build would have to be trusted to match its source. Asking publishers for a demo was ruled out too: most will not make one. The Worker runs esbuild-wasm (`hub/edge.ts`, about 3.7 MB of the script) with the options MOGA itself uses (`ops/component-build.ts`), from the package's files in memory; a build takes a few milliseconds.
- **Framed by its publisher, else the whole 16:9 frame.** The document is a 1920×1080 frame, the size components write their px props for. A schema's `x-moga-preview` places it as its publisher would: its box, the props and keyframes it is shown with, how long it runs, and `under: "cut"` (two shots that cut at its middle, for a transition) or `"shot"` (one, for a pointer or callout drawn over a picture). Without one it covers the whole frame with its defaults and plays on its own clock. The first version put every component in a 480×480 box and swept its animatable numbers across their range; that shrank transitions to a square, cut off a tile whose type was sized for 1080p, swept a transition's `progress` past its own timing and lifted captions off the frame. Every official component carries one (`test/preview-framing.test.ts`), packing warns when one is missing, a cover is the preview's inkiest frame, and `scripts/preview-audit.ts` renders a project's previews and flags any that are blank, cut off or still.
- **Each chip its colour and icon.** A preview item carries `label` and `icon` (`core/labels.ts` `componentLook`): the component's schema's `x-moga-label` and `x-moga-icon`, which travel in the package with the schema, so nothing new is uploaded; one without a label takes the next colour round the wheel from teal (no red) by its place in the pack, so a pack of several never reads as one colour. A listing's contents show each kind of item with its own label and icon (`ITEM_LOOK`: component teal, skill purple, rule pink, look clay, token amber, a bundle blue). The site draws them from the app's `label-*` tokens and icons, and its player takes the picked chip's colour. `STAGE_FORMAT` 3 rebuilds the kept previews with them.
- **Kept by hash.** The first request builds and keeps the answer in R2 at `stage/<STAGE_FORMAT>/<hash>.json`; the same bytes always build the same way, so it is never built again until `STAGE_FORMAT` changes. Looking is not importing: it counts no download.
- **Sandboxed.** The frame has no origin of its own (`sandbox="allow-scripts"` without `allow-same-origin`), so a package's code cannot reach the web Studio's storage on app.trymoga.app.

<a id="registry"></a>

## Components outside MOGA: shadcn registry items, a player, a theme preset

Every component of a listed package is also a [shadcn registry item](https://ui.shadcn.com/docs/registry/getting-started) (`hub/registry.ts`): `GET /r/<package>/<tag>.json` (a component package at `/r/<package>.json`), listed in `/r/registry.json`, so `npx shadcn add <url>` copies it into any project, with no account and no MOGA. An item carries the component's own source (its imports without `.ts`, so a bundler-resolved project takes them as they are) and an `index.ts` that defines it with `@moga/player`, which comes in as an item of its own (`/r/player.json`). A component written in JSX ships as MOGA builds it, one `component.js` with a `.d.ts`: MOGA's JSX makes real DOM elements, and a project's JSX setting would make React ones or none. An item is built from the package's bytes once and kept in R2 by hash, and counts a download of its package, as `/v1/blobs` does ([once per IP a day](#popularity)); a module from `/m/` counts a module load instead.

The player (`packages/player`) is the mechanism only: it defines the element, fills the props, keeps the clock, and hands `renderAt` the ctx MOGA's stage hands it, with M3 Expressive's springs and curves built in. Colours, corners and type are a theme preset (`dist/theme.js`, M3 Expressive's classic-blue scheme), which a page swaps for its own. `scripts/player-package.ts` builds both into `packages/player/dist/` (committed, with `files.gen.ts` for the Hub; `test/registry.test.ts` fails when they are stale), and `scripts/player-check.ts` compares the player's frames with `still`, which must be identical. The contract between a component and any host is [the motion component spec](../motion-spec.md).

Each host gets its own glue beside the player: `react.js` (`<Motion>`, `/r/player-react.json`), `remotion.js` (`<MotionClip>`, `/r/player-remotion.json`, holding Remotion's render until `player.ready()`) and `hyperframes.js` (`follow()`, which draws every `hf-seek` HyperFrames sends: it sends one each frame, in preview and in a render, whatever animates the page). They are separate files so a plain page takes in no React, and an item names the npm package its glue needs. The same components are ES modules at `/m/<package>/<tag>.js` (the index, importing `/m/player.js` and `./<tag>/component.js`, MOGA's build of the code, kept in R2 by hash), for a page with no bundler: a HyperFrames composition is one. Design tokens come out at `/t/<name>.css | .tailwind.css | .json` (`hub/tokens-export.ts`) and as shadcn `cssVars` (`/r/theme.json`, and a bundle's `/r/<package>.json` when it carries tokens).

Why shadcn's format and not our own download: people already know `npx shadcn add`, its CLI already installs from any URL, and the code becomes theirs, which is what "use it outside MOGA" means. Why not an npm package of components: a component someone keeps editing is source in their project, not a dependency. Why the player is copied in too rather than installed from npm: one command gets a working component with nothing published elsewhere; publishing `@moga/player` to npm can come later without changing an item's shape.

Enforced by: [registry items](../../test/registry.test.ts), `node scripts/player-check.ts` (pixel parity, needs Chromium).

In Remotion and HyperFrames, which paint every frame on their way to the one captured, frames come within 0.1% of MOGA's pixels, all of it the antialiasing of text under a moving transform (a page that seeks without painting stays at 0 px). MOGA's own batch stills drift the same way.

<a id="licences"></a>

## Open licences only

A package's licence is one of `LICENSES` in `ops/package-format.ts` (SPDX ids: MIT, Apache-2.0, the BSDs, ISC, 0BSD, Unlicense, CC0-1.0, CC-BY-4.0, CC-BY-SA-4.0, MPL-2.0, OFL-1.1, LGPL-3.0-or-later, GPL-3.0-or-later), checked when it is packed and again when the Hub takes it. Everything on the Hub is promised free to install, copy and change, in MOGA or out of it, with no account; a non-commercial, no-derivatives or all-rights-reserved licence would break that promise for whoever copied it. A copyleft licence is allowed (the Hub already lists CC-BY-SA-4.0 packs) and its registry item says so (`meta.moga.copyleft`, and its docs), because its terms follow the code into the project that copies it.

<a id="agents"></a>

## Agents and terminals: an MCP server, llms.txt and a CLI of its own

An agent anywhere reaches the same components with no account: `POST /mcp` is a remote MCP server (`hub/mcp.ts`, streamable HTTP, stateless: each POST is one JSON-RPC message answered with JSON) with read-only tools, `search_components`, `get_component` (its files, props and how to play it in each host), `get_tokens`, `search_media` (sound effects, music, pictures and video by words, type and use, each with a preview and its file, `GET /v1/items/<hash>/media/<name>/file`, a download of its package) and `read_spec`; `/llms.txt` says what the Hub offers and lists every component with its install and module URLs, `/llms-full.txt` is the spec. Each tool answers by calling the Hub's own public routes (`/v1/items`, `/r/`, `/t/`) as a request from outside would, so the MCP server, the CLI and a browser never disagree. A `/v1/items` component carries its `install` and `module` URLs.

`motioncn` (`packages/cli`, built by `pnpm player:package` into one file with no dependencies) is the terminal's way in: `search`, `show`, `add` (an item and what it brings in, written under `components.json`'s components alias, keeping a file that differs unless `--overwrite`; `--react`, `--remotion` add the glue) and `tokens`. It is not part of `moga`: someone who wants a component should not install a renderer. Its npm name is `motioncn` (the brand for MOGA's components outside MOGA; the `@moga` npm scope belongs to someone else). Until it is published there, and for any other Hub, the Hub serves it as a tarball npx runs, `npx -y https://hub.trymoga.app/cli.tgz <command>`, and as `/cli.js`.

`motioncn.dev` is the site's second build (moga-site, `PUBLIC_BRAND=motioncn`): the same market and item pages as trymoga.app with Motioncn's own home, header and footer. Its Worker (`motioncn-site`) passes the Hub's open routes (`/r/`, `/m/`, `/t/`, `/v1/`, `/mcp`, `/llms.txt`, `/llms-full.txt`, `/cli.js`, `/cli.tgz`) to this Worker through a service binding, so every registry, module, token, MCP and CLI URL also works under Motioncn's own domain, and the items a request reads name the host it came in on.

`motioncn.server.json` lists motioncn.dev/mcp on the official MCP Registry as `io.github.HumanHarness/motioncn`, published by the same workflow for each version. `motioncn` goes to npm as `motioncn-cli` (npm refuses the bare name as too close to `motion`; the command it installs is still `motioncn`) from `.github/workflows/motioncn-release.yml`: merging a new version into `packages/cli/dist/package.json` (`PLAYER_VERSION` in `scripts/player-package.ts`) publishes it and tags the commit `motioncn-v<version>`, and a version npm already has is skipped. npm trusts the workflow by OIDC (Trusted Publishing, environment `npm-release`), so no publish token is kept and every version carries provenance; `NPM_TOKEN` only covers the first publish, before the package exists on npm to be configured.

Enforced by: [registry items](../../test/registry.test.ts) (the MCP protocol and tools, llms.txt, the CLI against an in-process Hub).

<a id="review"></a>

## Review: uploads are private until MOGA approves them; private means unlisted, not secret

What a person publishes goes into their private space (`packages.visibility`, migration 0012, `hub/review.ts`). It is in no list: not in search, `/v1/items`, hot tags, the shadcn registry or `llms.txt`. It keeps every URL a public package has: its page, `/v1/packages/<name>`, its file, its covers and media. A person reaches it by its link and imports it by name, and so does MOGA. The page and the file answer with `x-robots-tag: noindex, nofollow` and `cache-control: private, no-store`, and the card says `visibility: private`, so the site marks the page noindex too. To be listed, its owner asks (`POST /v1/packages/<name>/request`, `hub_request_public`, `request_public` on `hub_publish`, or 申请公开 in the Studio). MOGA's admin token lists the requests with what a reviewer needs (`GET /v1/admin/reviews`, `hub_review`): the card with its covers and media links, what it holds, and the uploader with their private space. MOGA then approves, or rejects with a reason the owner reads in `hub_mine`, on `hub_info` when signed in, and in 我的. Approving and rejecting take request ids or package names, several at once. Rejecting a public package is a takedown: it goes back to private with the reason.

The states belong to the package (`review`: none, `pending`, `approved`, `rejected`). Each request is a row in `review_requests`, which is both the queue and its history. A later version of a public package from an owner who is not trusted puts it back to pending, so an approved name cannot carry unreviewed content. MOGA (`HUB_ADMIN_TOKEN`) and trusted publishers (`users.trusted`, `hub_trust`, or `trust` when approving) publish publicly at once, updates included, and a trusted owner's own request is granted on the spot. `x-moga-visibility: private` (`private` on `hub_publish`) keeps anything private. Packages published before this, and the public projects that moved into the Marketplace, stay public.

The private space holds 1 GB (`users.quota`, else `HUB_QUOTA`, else 1 GB; MOGA has no limit). It counts what a person keeps privately: their cloud saves' chunks, their private packages' files and their media's chunks. Each content is counted once by its hash, so the same footage in a save and a package counts once. Public packages count nothing. A publish that would leave the space over its quota is refused (413) with what is left and what it needs. A trusted publisher keeps the default; MOGA can set anyone's quota (`hub_trust { quota }`).

Why unlisted and not secret: the person's words were "it already has a URL, just not public". The site's market page and the admin page's `<video>`, `<audio>` and `<img>` previews cannot send an Authorization header. A package file is addressed by its sha256, so its URL cannot be guessed. Signed, expiring URLs would add a secret to every link and a second way to serve the same bytes. Abuse is bounded instead: nothing private is listed or indexed, it is capped at 1 GB per person, and MOGA can take anything down. The shadcn registry and ES-module routes serve public packages only, since they exist for others to build on.

Enforced by: [upload review](../../test/hub-review.test.ts).
