# Project packages

## Sub-features

- `pack_project_package <version>`: the whole project as one `.mogapkg` of kind `project` (`ops/project-package.ts`): moga.json without this computer's paths, TASTE.md, tokens, compositions, assets, locales, its own components, skills, code rules and colour looks, `library/folders.json` and `library/media.json`, and the media its compositions use. `skipped` lists what it left out, with why (renders, chats, history, golden frames, documents, judgements, unused media, files a package cannot hold).
- Its cover: a still of the cover composition (`composition`, default the first), the inkiest of four frames across it, light and dark (`compositionCover` in `ops/item-covers.ts`, needs Chromium; without it the package goes without a cover and a warning).
- `hub_publish { whole_project: true }`: sends it, its video and sound first as chunks (as a bundle's media).
- `hub_search { kind: "project" }` lists projects with `contents` (composition, component, media counts) and `compositions` (the cover's first). No kind lists components and bundles only. `hub_items` never lists a project.
- The start screen's 发现项目 lists the same projects (hub_search kind project: 精选, 热门, 上升最快, 最新, 打开最多) and 打开副本 opens one with hub_import.
- Public projects made before this moved in: `POST /v1/admin/move-projects[?dry=1]` (MOGA's token; `node scripts/hub-move-projects.ts [--apply]`) turns each one under an open licence into a project package, its media left in the Hub's chunks; `test/move-projects.test.ts`.
- `hub_import <name>` (media fetched with it) or `open_pack { url: <Hub blob> }` (media later, `fetch_media`) opens it as a new project under the MOGA home with moga.json `from` naming the package; the open project is never changed. `import_package` refuses one. `list_projects` gives each such project's `from` (`{ package, version }`).
- A newer version: `hub_outdated` lists the project itself (`project: true`, tag empty) when the Hub's newest has another version or other content than its `from`; `hub_outdated { project: true }` asks about the project alone. The Studio asks once per project as it opens and says 素材市场有这个工程的新版本（…） with 打开新版副本, which opens that version as a new project beside this one (`studio/features/newer-version.ts`); nothing is overwritten.
- The sample: the start screen reopens a copy only when its `from` is `@moga/sample` or `@moga/sample-en` (`studio/features/sample.ts`); a copy MOGA made before the sample moved to the Marketplace (no `from`, no `components/`) is left alone and the sample is downloaded again.

## How to get to it (user POV)

Studio: the 素材市场 rail switch → 工程 (beside 素材): project cards with their covers and what they hold; 打开工程 opens one as a new project in this window. Publish the open project from the library's 工程 menu (发布到素材市场（工程包）…) or the 工程 view's 发布这个工程: the publish dialog says what goes along and picks the composition its cover shows. From the CLI or an agent: `moga pack_project_package 1.0.0`, `moga hub_publish --whole_project --version 1.0.0`, `moga hub_search --kind project`, `moga hub_import <name>`. trymoga.app/market shows project cards once moga-site adds them.

## Driving it with verify-moga

- `node --test test/project-packages.test.ts`: packing the sample project, refusals, publishing to the Hub in this process, search by kind, `hub_import` and `open_pack` making new projects, media later.
- Studio, light and dark: a local Hub signed in as Vain with two projects published (`pnpm hub:local --sign-in-as Vain`, then `hub_publish --whole_project` from copies of `examples/tobs` and `examples/launch` with `MOGA_HUB_TOKEN=local`), `moga serve --project <a copy of examples/sample>` with `MOGA_HUB_URL` set to it, then `cd studio && nsh test --target web test/market-projects.test.tsx`.
- The newer-version notice, light and dark: `pnpm hub:local`; from a copy of `examples/sample` with `MOGA_HUB_URL=http://127.0.0.1:8788 MOGA_HUB_TOKEN=local`, `moga hub_publish --whole_project --version 1.0.0 --name @moga/sample --preview false`, `moga hub_import @moga/sample`, change a file and publish `1.0.1`; then `moga serve --port 8790 --project <the imported project>` (MOGA_HUB_URL set, token unset) and `cd studio && nsh test --target web test/newer-version.test.tsx` (the light run presses 打开新版副本: `list_projects` then has a `-2` copy at 1.0.1 beside the 1.0.0 one).
- `node --test test/sample-package.test.ts`: each official sample packed, opened in a fresh MOGA home, every component loads and no package reads as modified.
- By hand against a local Hub: `pnpm hub:local`, then in a copy of `examples/sample` with `MOGA_HUB_URL=http://127.0.0.1:8788`: `moga hub_publish --whole_project --version 1.0.0 --name sample-film`, then `moga hub_search --kind project` and `moga hub_import sample-film` from another project; open the new project by the id it returns.

## Gotchas

- A person signed in acts as themselves even with `MOGA_HUB_TOKEN` in the environment; an action goes as MOGA only when it asks (`as: "moga"`, or a name under `@moga/`), and the Hub refuses that (403) from anyone who does not run it.
- Two packages with byte-identical files share one content hash, and the Hub keeps covers by hash: publishing the same project under a second name replaces the first one's covers. Use different projects as fixtures.

- A MOGA from before project packages refuses one when it reads it; the Hub keeps them out of searches with no kind for that reason. Do not make projects appear in a default search.
- Only media a composition uses (`mediaUsed`) are packed: footage only a component's code loads by its own path is left out and listed in `skipped`.
- A composition that does not compile stops packing, since what it uses cannot be known.
