// Packages and MOGA Hub: pack a component or folder, import a package, and everything a person does on the Hub (search,
// publish, sign in, favourites, covers, unlist, delete). Part of the operation registry (DP6): ops/registry.ts lists
// these in OPERATIONS at their place, so the order every surface shows stays the same.
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { runOperation, type Operation } from '../operation.ts';
import * as packages from '../packages.ts';
import * as bundles from '../bundles.ts';
import { LICENSES, readAny } from '../package-format.ts';
import { MEDIA_FILE_TYPES, MEDIA_USES } from '../media-meta.ts';
import { previewHint } from '../component-build.ts';
import { coverOf, itemCovers } from '../item-covers.ts';
import * as hub from '../hub.ts';
import { cancelDownload, listDownloads, reportTo } from '../download.ts';
import { folders } from '../organize.ts';
import { HOT_TAGS_OPERATION, PACKAGE_TAGS, PACKAGE_TAGS_OPERATION } from './library-filing.ts';
import { describedOf, tagReader } from '../item-tags.ts';
import { CLOUD_OPERATIONS } from './cloud.ts';
import { HUB_REVIEW_OPERATIONS } from './hub-review.ts';
import { PROJECT_PACKAGE_OPERATIONS } from './project-packages.ts';
import { MEDIA_PACKAGE_OPERATIONS, packMediaFile, publishMediaPreviews } from './media-packages.ts';

const ITEMS = {
  type: 'array',
  minItems: 1,
  items: { type: 'object', required: ['kind', 'name'], properties: { kind: { type: 'string' }, name: { type: 'string' } } },
  description:
    'Instead of folder: the library items to bundle, as browse names them ({ kind, name }; a media file by its path, media/<file>). What a bundle cannot carry is left out (skipped, with why)',
} as const;
/** A bundle's source as the operations take it: a folder, or the items picked. */
const sourceOf = (i: { folder?: string; items?: { kind: string; name: string }[] }): bundles.BundleSource =>
  i.items ? { items: i.items as bundles.BundleSource['items'] } : { folder: i.folder };
const contentsOf = (ctx: Context, i: { folder?: string; items?: { kind: string; name: string }[] }) => {
  if (!!i.items === !!i.folder) throw new Error('give folder or items, one of them');
  return i.items ? bundles.contentsOf(ctx.project, sourceOf(i).items!) : bundles.folderContents(ctx.project, i.folder!);
};

export const PACKAGE_OPERATIONS: Operation[] = [
  {
    name: 'pack_folder',
    fr: 'FR1',
    description:
      "Pack a library folder (or the library items picked, items) into one bundle anyone can import with import_package: what is filed in it and every folder below that is this project's own, its compositions (each as export_item writes it, with the components, media and nested compositions it needs as items beside it: importing one copies it in as import_item does), components (components/<tag>/), skills (skills/<name>/), code rules (lint/<id>.ts), the rules written in TASTE.md and colour looks (.cube LUTs under media/luts/, which an adjustment element's lut names) and media (footage, sound and stills filed under media/: mp4, webm, mov, m4v, mp3, wav, m4a, aac, ogg, oga, flac, opus and pictures), at out/packages/<name>-<version>.mogapkg (or in `to`). Media files are at most 256 MB each and 1 GB together; everything else is code, text, data, fonts and pictures only (video and sound only as media), up to 32 MB and 500 files, and each component must build on its own. name defaults to the folder's name (give one when that is not lowercase letters, digits and -), title to the folder's name, license to MIT; the cover is the first component's (preview_component's last frame). Returns the file, the manifest (items) and skipped: what the folder holds that a bundle leaves out, with why.",
    input: {
      type: 'object',
      required: ['version'],
      properties: {
        folder: {
          type: 'string',
          description: 'A library folder, e.g. 片头/卡片',
        },
        items: ITEMS,
        version: { type: 'string', description: 'e.g. 1.0.0' },
        name: {
          type: 'string',
          description: 'Package name, e.g. @acme/motion-kit',
        },
        title: { type: 'string' },
        description: { type: 'string' },
        license: { type: 'string', default: 'MIT', enum: [...LICENSES], description: 'SPDX id. The Hub takes open licences only' },
        tags: PACKAGE_TAGS,
        to: {
          type: 'string',
          description: 'The folder to write it in (default out/packages)',
        },
        preview: {
          type: 'boolean',
          default: true,
          description: "Put the first component's light and dark covers in it",
        },
      },
    },
    positional: ['folder', 'version'],
    run: async (ctx, i) => {
      const warnings: string[] = [];
      const { items } = contentsOf(ctx, i);
      const first = items.find((x) => x.kind === 'component');
      framingWarnings(
        ctx,
        items.filter((x) => x.kind === 'component').map((x) => x.name),
        warnings,
      );
      const previews = first && i.preview !== false ? await coverOf(ctx, first.name, warnings) : undefined;
      const { bytes, manifest, skipped } = bundles.packFolder(ctx.project, sourceOf(i), { ...(i as bundles.BundleOptions), previews });
      const dir = i.to ? path.resolve(ctx.project.dir, i.to) : path.join(ctx.outDir, 'packages');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, packages.fileName(manifest));
      fs.writeFileSync(file, bytes);
      const { files, ...m } = manifest;
      return {
        file,
        bytes: bytes.length,
        ...m,
        files: Object.keys(files),
        previews: Object.keys(previews ?? {}),
        ...(skipped.length ? { skipped } : {}),
        ...(warnings.length ? { warnings } : {}),
      };
    },
  },
  {
    name: 'folder_bundle',
    fr: 'FR1',
    description:
      "What pack_folder would put in a bundle of a library folder (items: this project's own compositions, components, skills, rules, colour looks, tokens and media, from that folder and every folder below), or of the library items picked (items), and what it leaves out (skipped, with why). A composition brings what it needs as items beside it (the components it draws, the media and colour looks it points at, the compositions nested in it), named in brought when they were not picked. Reads only.",
    input: {
      type: 'object',
      properties: { folder: { type: 'string' }, items: ITEMS },
    },
    positional: ['folder'],
    run: (ctx, i) => contentsOf(ctx, i),
  },
  {
    name: 'pack_component',
    writes: true,
    fr: 'FR1',
    description:
      "Pack a project component (components/<tag>/) into one package file anyone can import into another project with import_package: out/packages/<name>-<version>.mogapkg, or in the folder `to`. It must build on its own (its own files only, nothing from this project's node_modules). name defaults to the tag (an optional @scope/: @acme/price-ticker), version is major.minor.patch, title and description default to the schema's, license to MIT. The same folder always packs to the same bytes and hash. Returns the file and the manifest (name, version, hash, files).",
    input: {
      type: 'object',
      required: ['tag', 'version'],
      properties: {
        tag: { type: 'string' },
        version: { type: 'string', description: 'e.g. 1.0.0' },
        name: {
          type: 'string',
          description: 'Package name, default the tag; e.g. @acme/price-ticker',
        },
        title: { type: 'string' },
        description: { type: 'string' },
        license: { type: 'string', default: 'MIT', enum: [...LICENSES], description: 'SPDX id. The Hub takes open licences only' },
        tags: PACKAGE_TAGS,
        to: {
          type: 'string',
          description: 'The folder to write it in (default out/packages)',
        },
        preview: {
          type: 'boolean',
          default: true,
          description: 'Put light and dark covers in it (the frame of preview_component that shows the most of it), shown on its card',
        },
      },
    },
    positional: ['tag', 'version'],
    run: async (ctx, i) => {
      const warnings: string[] = [];
      framingWarnings(ctx, [i.tag], warnings);
      const previews = i.preview !== false ? await coverOf(ctx, i.tag, warnings) : undefined;
      // its tags: as given, else the component's own
      const tags = i.tags ?? tagReader(ctx.project)({ kind: 'component', name: i.tag });
      // and what describe said of it, read on the Marketplace without downloading it
      const described = describedOf(ctx.project, { kind: 'component', name: i.tag });
      const { bytes, manifest } = packages.packComponent(ctx.project.dir, i.tag, { ...(i as packages.PackOptions), tags, described, previews });
      const dir = i.to ? path.resolve(ctx.project.dir, i.to) : path.join(ctx.outDir, 'packages');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, packages.fileName(manifest));
      fs.writeFileSync(file, bytes);
      const { files, ...m } = manifest;
      return {
        file,
        bytes: bytes.length,
        ...m,
        files: Object.keys(files),
        previews: Object.keys(previews ?? {}),
        ...(warnings.length ? { warnings } : {}),
      };
    },
  },
  ...PROJECT_PACKAGE_OPERATIONS,
  ...MEDIA_PACKAGE_OPERATIONS,
  PACKAGE_TAGS_OPERATION,
  {
    name: 'import_package',
    openWorld: true,
    fr: 'FR1',
    description:
      "Import a component package (a .mogapkg from pack_component) into this project, from a file (path), a web address (url, https) or its bytes (data, base64). It is checked whole first (every file's hash and the package hash), copied into components/<tag>/ (as: another tag) and recorded in moga.json packages { name, version, hash }: the copy is the project's own, renders never read the package again, and nothing changes when the package is updated or taken down. The same content already here is left as it is (already); another version of the same package replaces one not changed here (replaced); a component changed here, or another one under that tag, needs as or replace. A bundle's component whose tag this project already gives to another (its own, or another bundle's) comes in as <tag>-<bundle> instead (renamed), every file of the bundle saying the new tag. Use it like any project component afterwards (search kind component, preview_component).",
    mutates: true,
    input: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'A .mogapkg file' },
        url: {
          type: 'string',
          description: 'https://…/<name>-<version>.mogapkg',
        },
        data: { type: 'string', description: 'The file, base64' },
        as: {
          type: 'string',
          description: 'Import under this tag instead of the one it was packed as',
        },
        replace: {
          type: 'boolean',
          default: false,
          description: 'Overwrite what is under the tag, changes made here included',
        },
        items: {
          type: 'array',
          items: { type: 'string' },
          description:
            "A bundle only: import just these of its items, each <kind>:<name> (component:price-ticker, skill:score-kit, lut:dim, token:kit.type.body, rule:score-max) or a name only one item has. The tokens they use come too (required); the bundle's other items they name are listed (related), not imported. Importing more items later adds to the same record.",
        },
      },
    },
    positional: ['path'],
    // a download is made before the project's lock is taken
    prepare: async (_ctx, i) => {
      if ([i.path, i.url, i.data].filter(Boolean).length !== 1) throw new Error('give one of path (a .mogapkg file), url or data (base64)');
      const fromUrl = !i.path && !i.data && /^[a-z]+:\/\//i.test(i.url ?? '');
      return fromUrl
        ? await packages.fetchPackage(i.url, {
            project: path.resolve(_ctx.project.dir),
            ...reportTo(_ctx),
          })
        : undefined;
    },
    run: (ctx, i, fetched?: Uint8Array) => {
      const fromUrl = !!fetched;
      const bytes = i.data ? Buffer.from(i.data, 'base64') : fetched ? fetched : fs.readFileSync(path.resolve(ctx.project.dir, i.path ?? i.url));
      if (readAny(bytes).manifest.kind === 'project') throw new Error('this package is a whole project: open it as a new project with open_pack');
      if (['bundle', 'media'].includes(readAny(bytes).manifest.kind))
        return bundles.importBundle(ctx.project, bytes, {
          replace: i.replace,
          url: fromUrl ? i.url : undefined,
          folder: i.as,
          items: i.items,
        });
      if (i.items?.length) throw new Error('items picks from a bundle; this package is one component, import it whole');
      return packages.importPackage(ctx.project, bytes, {
        as: i.as,
        replace: i.replace,
        url: fromUrl ? i.url : undefined,
      });
    },
  },
  {
    name: 'list_packages',
    fr: 'FR1',
    description:
      "The component packages imported into this project (moga.json packages), by tag: name, version, hash, the address it came from, and whether its folder was changed here since (modified: it is the project's own from then on) or is gone (missing).",
    input: { type: 'object', properties: {} },
    run: (ctx) => packages.packageStatus(ctx.project),
  },
  {
    name: 'hub_search',
    openWorld: true,
    fr: 'FR1',
    description:
      "Search MOGA Hub, the online library of packages (no sign-in): words match a package's name, title, description or tag; with none, every package. kind narrows it: component, bundle, or project (whole projects, which hub_import opens as a new project), or all of them; with no kind it lists components and bundles. offset pages on (limit at a time). sort orders them: updated (default, the newest first), new (first published), hot (most downloads in the last 7 days), rising (the biggest gain over the 7 days before, at least 3 downloads this week), downloads (all time) or favorites; a download is its package file or shadcn item, counted once per IP a day. Words also match what its items show (their descriptions). Each result: name, tag, title, description, described (a component's: what it shows), tags (what it is found by; tag narrows to one), version, size, imports (downloads), module_loads (loads of its components as ES modules from web pages, not downloads and in no ranking), favorites, recent (downloads this week, for hot and rising), preview pictures (light, dark) and, when this project has it, imported { tag, version }. Bring one in with hub_import. Fails when offline; nothing local depends on it.",
    input: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        sort: { type: 'string', enum: [...hub.HUB_SORTS], default: 'updated' },
        kind: {
          type: 'string',
          enum: ['component', 'bundle', 'project', 'media', 'all'],
          description:
            'Only component packages, bundles, projects or media packages (pictures, video and sound), or all of them (none: components and bundles)',
        },
        tag: { type: 'string', description: 'Only packages with this tag (hub_hot_tags lists the common ones)' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
        offset: { type: 'integer', minimum: 0, default: 0, description: 'Skip this many: the next page starts at the number already shown' },
      },
    },
    positional: ['query'],
    run: (ctx, i) => hub.searchFor(ctx.project, i.query ?? '', i.limit ?? 30, i.sort ?? 'updated', i.kind, i.offset ?? 0, i.tag),
  },
  HOT_TAGS_OPERATION,
  {
    name: 'hub_items',
    openWorld: true,
    fr: 'FR1',
    description:
      "What MOGA Hub's packages hold, one by one (no sign-in): each component, skill, rule, colour look (lut), token, media file (pictures, video, sound: media packages' and bundles') and composition, so one can be brought in without the rest. A media item carries media (type, use, duration, width, height, loop, bpm, credit…) and its previews (audio to hear, a sprite of a video's frames); type and use narrow kind media. kind narrows it to one kind; words match the item's name, title or description or its package's; sort as hub_search (by its package's ranking). Each: kind, name, title, description, whole (it is the whole package: a component package), package (its card: name, version, license, publisher…), import (the hub-import arguments for just this one: the package name, with --items <kind>:<name> for a bundle's item) and imported when this project has it. An item carries its package's license.",
    input: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        kind: { type: 'string', enum: ['component', 'skill', 'rule', 'lut', 'token', 'media', 'composition'] },
        type: { type: 'string', enum: [...MEDIA_FILE_TYPES], description: 'kind media: only pictures (image), video or sound (audio)' },
        use: {
          type: 'string',
          enum: [...new Set(Object.values(MEDIA_USES).flat())],
          description:
            'kind media: only what it is for: music, sfx (sound effects), voice, ambience; footage, loop, overlay; photo, illustration, texture, icon, background',
        },
        sort: { type: 'string', enum: [...hub.HUB_SORTS], default: 'updated' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
        offset: { type: 'integer', minimum: 0, default: 0, description: 'Skip this many: the next page starts at the number already shown' },
      },
    },
    positional: ['query'],
    run: (ctx, i) => hub.itemsFor(ctx.project, { query: i.query, kind: i.kind, type: i.type, use: i.use, sort: i.sort, limit: i.limit, offset: i.offset }),
  },
  {
    name: 'hub_info',
    openWorld: true,
    fr: 'FR1',
    description:
      "One package on MOGA Hub: what search shows, every version (listed, or taken down with the reason) and, for a bundle, its items (each with its previews, a media file's media and file, import: what hub_import takes to bring just that one in, and imported when this project has it); imported when this project has the package.",
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'e.g. @moga/stat-tile' },
      },
    },
    positional: ['name'],
    run: (ctx, i) => hub.infoFor(ctx.project, i.name),
  },
  {
    name: 'hub_import',
    openWorld: true,
    fr: 'FR1',
    description:
      "Import a package from MOGA Hub: <name> (its newest version) or <name>@<version>. It is downloaded, checked whole and copied into components/<tag>/ like import_package (as: another tag; replace: overwrite changes made here), pinned by its hash in moga.json packages; a bundle puts each item in its place, or only the items asked for (items, as hub_items lists them). The copy is the project's own from then on. A project package (kind project) is never merged in: it opens as a new project of its own (as: its name), every file checked first, and the answer is that project (opened: true, its id to open it by), this one unchanged.",
    mutates: true,
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: '<name> or <name>@<version>' },
        as: { type: 'string' },
        replace: { type: 'boolean', default: false },
        items: {
          type: 'array',
          items: { type: 'string' },
          description:
            "A bundle only: import just these of its items, each <kind>:<name> (component:price-ticker, skill:score-kit, lut:dim, token:kit.type.body, rule:score-max) or a name only one item has. The tokens they use come too (required); the bundle's other items they name are listed (related), not imported. Importing more items later adds to the same record.",
        },
      },
    },
    positional: ['name'],
    prepare: (ctx, i) => hub.fetchFromHub(ctx.project, i.name, reportTo(ctx)),
    run: (ctx, i, fetched: hub.HubFetch) => hub.importFetched(ctx.project, fetched, { as: i.as, replace: i.replace, items: i.items }),
  },
  {
    name: 'open_pack',
    writes: true,
    fr: 'FR1',
    description:
      "Open a .moga project file (pack_project, from the desktop app or trymoga.app) as a new project in the MOGA home: data is its bytes in base64, path where it is, or url its web address. name names the copy (default: the name it was packed with; a taken name gets -2). From a url the project opens as soon as its documents are in: its large media files (video, sound, big pictures) come after it, listed by fetch_media and downloaded by it (later in the answer counts them). A package (.mogapkg: a component or a bundle, as trymoga.app/market opens one) opens as a new project named after it, imported as hub_import would (url: where it came from) with a composition per component showing it as its live preview does; builds are its components' modules by tag, for where esbuild is not. Returns the project; open it in the Studio by its id.",
    openWorld: true,
    input: hub.OPEN_PACK_INPUT,
    run: (ctx, i) => hub.openFile({ ...i, signal: ctx.signal }),
  },
  {
    name: 'downloads',
    writes: true,
    fr: 'FR1',
    description:
      'Downloads under way for this project (hub_import, import_package url), then the last few that ended: id, label (the package), status (downloading, retrying, checking, done, failed, cancelled), received and total bytes, rate (bytes a second), attempt, resumedFrom (bytes kept from an earlier try) and error. cancel: <id> stops one; the operation that started it fails with "cancelled" and nothing is left behind. A dropped connection is retried by itself and continues where it stopped.',
    input: {
      type: 'object',
      properties: {
        cancel: { type: 'string', description: 'The id of a download to stop' },
      },
    },
    run: (ctx, i) => (i.cancel ? cancelDownload(i.cancel) : listDownloads(path.resolve(ctx.project.dir))),
  },
  {
    name: 'hub_outdated',
    openWorld: true,
    fr: 'FR1',
    description:
      'The imported packages MOGA Hub has a newer version of (latest), or took down (takenDown: why), with whether the copy here was changed (modified). Update one with hub_import <name> (replace: true if modified and the changes may go). A project opened from a project package (moga.json from) is listed too when the Hub has another version of it, or the same version with other content (project: true, tag empty): hub_import <name> opens the newer one as a new project beside this one, which is never overwritten.',
    input: {
      type: 'object',
      properties: { project: { type: 'boolean', default: false, description: 'Only the project itself (no call to the Hub when it came from no package)' } },
    },
    run: (ctx, i) => hub.outdated(ctx.project, { project: i.project === true }),
  },
  {
    name: 'hub_publish',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Publish a project component (tag), a library folder as a bundle (folder: its compositions, components, skills, rules, colour looks, tokens and media), the library items picked as a bundle (items, with name), media alone as a media package (media: true with folder or files, as pack_media: pictures, video and sound with what each is, each with a cover, a video's frames or a sound to hear on its card) or the whole project (whole_project: true, as pack_project_package: its compositions and what they need, its cover from composition) to MOGA Hub: packs it (pack_component, pack_folder or pack_project_package: version, name, title, description, license, with light and dark previews) and sends it, the video and sound of a bundle first, in pieces the Hub keeps apart from the package (hub_import fetches and checks them); it goes into your private space under your name (in no list, opened by its link; the answer's visibility and review say where it is) until MOGA approves a request to list it (request_public, or hub_request_public later); a trusted publisher's is public at once. A name belongs to whoever published it first; a version once published never changes: publish a new version instead. Needs an account (hub_sign_in), or MOGA_HUB_TOKEN.",
    input: {
      type: 'object',
      required: ['version'],
      properties: {
        tag: { type: 'string' },
        folder: {
          type: 'string',
          description: 'A library folder to publish as a bundle, instead of tag',
        },
        items: ITEMS,
        whole_project: { type: 'boolean', description: 'Publish the whole project (pack_project_package), instead of tag or folder' },
        media: { type: 'boolean', description: "Publish media alone as a media package (pack_media): folder's media, or files" },
        files: { type: 'array', items: { type: 'string' }, description: 'media: true: the media files (media/… paths), instead of folder' },
        composition: { type: 'string', description: 'whole_project: the composition its cover shows (default the first)' },
        cover: {
          type: 'string',
          description: 'A picture file for its card, in place of the packed covers (as hub_cover)',
        },
        cover_data: { type: 'string', description: 'The cover itself, base64' },
        version: { type: 'string' },
        name: {
          type: 'string',
          description: 'e.g. @acme/price-ticker (default the tag)',
        },
        title: { type: 'string' },
        description: { type: 'string' },
        license: { type: 'string', default: 'MIT', enum: [...LICENSES], description: 'SPDX id. The Hub takes open licences only' },
        tags: PACKAGE_TAGS,
        request_public: { type: 'boolean', description: 'Ask MOGA to list it on the Marketplace (hub_request_public)' },
        private: { type: 'boolean', description: 'Keep it private even if you are a trusted publisher' },
        space: { type: 'string', description: 'A new package: an organization of yours (org_…, hub_orgs) to own it, counted in its space' },
        preview: { type: 'boolean', default: true },
        item_covers: {
          type: 'boolean',
          default: true,
          description: "A bundle: give each component and colour look in it a cover of its own, so the market's card for it shows it",
        },
      },
    },
    positional: ['tag', 'version'],
    run: (ctx, i) =>
      hub.asMogaFor(i.name, async () => {
        if (i.media) {
          if (i.tag || i.whole_project) throw new Error('media: true publishes media alone: give folder or files, not tag or whole_project');
          const packed = packMediaFile(ctx, { ...i, license: i.license === 'MIT' || !i.license ? 'CC0-1.0' : i.license });
          const r = await hub.publish(new Uint8Array(fs.readFileSync(packed.file)), { request: i.request_public, private: i.private, space: i.space });
          const warnings: string[] = [];
          const previews = i.preview !== false ? await publishMediaPreviews(ctx, r.hash, packed.items, warnings) : 0;
          return { ...r, file: packed.file, items: packed.items.length, previews, ...(warnings.length ? { warnings } : {}) };
        }
        if ([i.tag, i.folder, i.items, i.whole_project].filter(Boolean).length !== 1)
          throw new Error('give tag (a component), folder or items (a bundle), media: true with folder or files, or whole_project: true, one of them');
        const bundle = !!(i.folder || i.items);
        const packed = (await runOperation(i.whole_project ? 'pack_project_package' : bundle ? 'pack_folder' : 'pack_component', i, ctx)) as {
          file: string;
          items?: { kind: string; name: string }[];
          warnings?: string[];
          skipped?: unknown[];
        };
        const r = await hub.publish(new Uint8Array(fs.readFileSync(packed.file)), { request: i.request_public, private: i.private, space: i.space });
        const cover = i.cover || i.cover_data ? (await hub.setCover(r.name, coverBytes(ctx, { image: i.cover, image_data: i.cover_data }))).cover : undefined;
        const warnings = [...(packed.warnings ?? [])];
        let covered = 0;
        if (bundle && i.item_covers !== false && i.preview !== false) {
          for (const c of await itemCovers(ctx, packed.items ?? [], warnings)) {
            await hub.setItemCover(r.hash, c.kind, c.name, c.theme, c.png);
            covered++;
          }
          // a bundle's media are listed with the media of their type, with what each needs to be seen or heard
          covered += await publishMediaPreviews(ctx, r.hash, packed.items ?? [], warnings);
        }
        return {
          ...r,
          file: packed.file,
          ...(cover ? { cover } : {}),
          ...(bundle ? { item_covers: covered } : {}),
          ...(warnings.length ? { warnings } : {}),
          ...(packed.skipped ? { skipped: packed.skipped } : {}),
        };
      }),
  },
  {
    name: 'hub_yank',
    writes: true,
    destructive: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Take a version down from MOGA Hub (<name>@<version>, with a reason): it leaves search and can no longer be downloaded; projects that imported it keep their copy and see why in search kind package with filter {outdated: true}. Only its publisher can (hub_sign_in).',
    input: {
      type: 'object',
      required: ['name', 'reason'],
      properties: {
        name: { type: 'string' },
        reason: { type: 'string', minLength: 1 },
      },
    },
    positional: ['name', 'reason'],
    run: (_ctx, i) => hub.yank(i.name, i.reason),
  },
  {
    name: 'hub_sign_in',
    fr: 'FR1',
    description:
      'Sign in to MOGA Hub to publish (searching and importing need no account). Returns a code and the page to confirm it on (verification_uri_complete: open it; the person signs in with Google or GitHub there). With wait (the CLI default when run in a terminal), it waits for the confirmation and keeps the session in the MOGA home; otherwise finish with hub_sign_in_check.',
    input: {
      type: 'object',
      properties: {
        wait: {
          type: 'boolean',
          default: false,
          description: 'Wait here until the code is confirmed (up to its expiry)',
        },
      },
    },
    run: async (_ctx, i) => {
      const s = await hub.signIn();
      if (!i.wait) return s;
      process.stderr.write(`Open ${s.verification_uri_complete} and confirm ${s.user_code}\n`);
      let every = (s.interval || 5) * 1000;
      const until = Date.now() + (s.expires_in || 300) * 1000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, every));
        const r = await hub.signInCheck(s.device_code);
        if ('user' in r) return r;
        if (r.slow) every += 5000;
      }
      throw new Error('the code expired before it was confirmed; sign in again');
    },
  },
  {
    name: 'hub_sign_in_check',
    fr: 'FR1',
    description:
      'Whether the code from hub_sign_in was confirmed: { pending: true } (ask again after its interval; slow: wait longer), or { user } once it was, the session then kept on this computer for every Hub call.',
    input: {
      type: 'object',
      required: ['device_code'],
      properties: { device_code: { type: 'string' } },
    },
    positional: ['device_code'],
    run: (_ctx, i) => hub.signInCheck(i.device_code),
  },
  {
    name: 'hub_sign_out',
    fr: 'FR1',
    description: 'Sign out of MOGA Hub on this computer (the session ends on the Hub too).',
    input: { type: 'object', properties: {} },
    run: () => hub.signOut(),
  },
  {
    name: 'hub_me',
    fr: 'FR1',
    description: 'Who is signed in to MOGA Hub here: { user }, or { user: null }; as: "moga" when calls go as MOGA (MOGA_HUB_TOKEN).',
    input: { type: 'object', properties: {} },
    run: async () => ({ user: await hub.me(), ...(hub.actingAsMoga() ? { as: 'moga' as const } : {}) }),
  },
  {
    name: 'hub_profile',
    fr: 'FR1',
    description:
      'Change what MOGA Hub shows on your packages: name (1 to 40 characters) and/or avatar (a PNG or JPEG file up to 512 KB; "" removes it). Starts from what the Google or GitHub sign-in brought.',
    input: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        avatar: {
          type: 'string',
          description: 'A picture file, or "" for none',
        },
        avatar_data: {
          type: 'string',
          description: 'The picture itself, base64 (instead of avatar)',
        },
      },
    },
    run: (ctx, i) =>
      hub.setProfile({
        name: i.name,
        avatar: i.avatar_data
          ? new Uint8Array(Buffer.from(i.avatar_data, 'base64'))
          : i.avatar === undefined
            ? undefined
            : i.avatar === ''
              ? null
              : new Uint8Array(fs.readFileSync(path.resolve(ctx.project.dir, i.avatar))),
      }),
  },
  {
    name: 'hub_mine',
    fr: 'FR1',
    description:
      'What you published on MOGA Hub, newest first, each with imports (downloads, once per IP a day), module_loads (loads as ES modules from web pages) and projects (how many different projects imported it). space: an organization of yours (hub_orgs), for its packages instead. Needs hub_sign_in.',
    input: { type: 'object', properties: { space: { type: 'string', description: 'An organization of yours (org_...)' } } },
    run: async (ctx, i) => {
      const r = await hub.myPackages(i.space);
      // local: this project has the component under its tag, so hub_update can publish its next version from here
      const here = new Set(folders(ctx.project));
      return {
        packages: r.packages.map((c) => ({
          ...c,
          local: c.kind === 'bundle' ? !!c.folder && here.has(c.folder) : fs.existsSync(path.join(ctx.project.dir, 'components', c.tag)),
        })),
      };
    },
  },
  {
    name: 'hub_favorites',
    openWorld: true,
    fr: 'FR1',
    description:
      'The MOGA Hub packages you keep as favorites, newest first: each { name, title, favorited, available, package }. A package taken off the Hub stays on the list with available: false and unavailable (deleted, unlisted or taken-down) until you remove it with hub_unfavorite. Needs hub_sign_in.',
    input: { type: 'object', properties: {} },
    run: () => hub.favorites(),
  },
  {
    name: 'hub_favorite',
    openWorld: true,
    idempotent: true,
    fr: 'FR1',
    description:
      'Keep a MOGA Hub package as a favorite (it must be on the Hub); its favorites count goes up by one. Answers { name, favorited, favorites }. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'e.g. @moga/motion' },
      },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.setFavorite(i.name, true),
  },
  {
    name: 'hub_unfavorite',
    openWorld: true,
    idempotent: true,
    fr: 'FR1',
    description: 'Stop keeping a MOGA Hub package as a favorite, also one no longer on the Hub. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.setFavorite(i.name, false),
  },
  {
    name: 'hub_update',
    fr: 'FR1',
    description:
      "Publish this project's copy of one of your MOGA Hub packages as its next version: the component under the package's tag (or tag), or for a bundle the library folder it was packed from (or folder), is packed with the same name, title, description and license, as the patch after the newest version ever published (or version). Fails when nothing changed since the newest version. Projects that imported an earlier version keep their copy; search kind package with filter {outdated: true} shows them the new one. Needs hub_sign_in.",
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: {
          type: 'string',
          description: 'The package, e.g. @acme/price-ticker',
        },
        tag: {
          type: 'string',
          description: "The project component to publish (default the package's tag)",
        },
        folder: {
          type: 'string',
          description: "A bundle's library folder (default the one it was packed from)",
        },
        version: {
          type: 'string',
          description: 'Default: the patch after the newest',
        },
        preview: {
          type: 'boolean',
          default: true,
          description: 'New light and dark covers',
        },
      },
    },
    positional: ['name'],
    run: async (ctx, i) => {
      const pkg = await hub.info(i.name);
      const bundle = pkg.kind === 'bundle';
      const tag = i.tag ?? pkg.tag;
      const folder = i.folder ?? pkg.folder ?? '';
      const what = bundle ? `folder ${folder}` : tag;
      if (pkg.version) {
        const now = bundle
          ? bundles.packFolder(ctx.project, folder, {
              version: pkg.version,
              name: i.name,
            }).manifest.files
          : packages.packComponent(ctx.project.dir, tag, {
              version: pkg.version,
              name: i.name,
            }).manifest.files;
        const was = (await hub.manifestOf(i.name, pkg.version)).files;
        const same = Object.keys(now).length === Object.keys(was).length && Object.entries(now).every(([f, h]) => was[f] === h);
        if (same && !i.version) throw new Error(`${what} has not changed since ${i.name}@${pkg.version}`);
      }
      const version = i.version ?? hub.nextVersion(pkg.versions.map((v) => v.version));
      const r = (await runOperation(
        'hub_publish',
        {
          ...(bundle ? { folder } : { tag }),
          version,
          name: i.name,
          title: pkg.title,
          description: pkg.description,
          license: pkg.license,
          preview: i.preview,
        },
        ctx,
      )) as Record<string, unknown>;
      return { ...r, previous: pkg.version };
    },
  },
  {
    name: 'hub_cover',
    fr: 'FR1',
    description:
      "Choose the cover on one of your MOGA Hub packages' cards, in place of the light and dark covers packed with each version: image (a PNG, JPEG or WebP file) or image_data (its bytes, base64), up to 2 MB; 16:9 fills the card (1600×900 is a good size), anything else is cropped to the middle. reset: true goes back to the packed covers. Kept across new versions. Needs hub_sign_in.",
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        image: { type: 'string', description: 'A picture file' },
        image_data: {
          type: 'string',
          description: 'The picture itself, base64',
        },
        reset: { type: 'boolean', default: false },
      },
    },
    positional: ['name', 'image'],
    run: (ctx, i) => {
      if ([i.image, i.image_data, i.reset].filter(Boolean).length !== 1) throw new Error('give image, image_data or reset: true, one of them');
      return hub.setCover(i.name, i.reset ? null : coverBytes(ctx, i));
    },
  },
  {
    name: 'read_picture',
    fr: 'FR1',
    description:
      'A PNG, JPEG or WebP file on this computer as { type, size, data } (data: its bytes, base64), up to 2 MB: what a picture dropped on the desktop Studio becomes, as a cover to show and send to hub_cover.',
    input: {
      type: 'object',
      required: ['path'],
      properties: { path: { type: 'string', description: 'The picture file' } },
    },
    positional: ['path'],
    run: (ctx, i) => {
      const bytes = fs.readFileSync(path.resolve(ctx.project.dir, i.path));
      const type = pictureType(bytes);
      if (!type) throw new Error(`${path.basename(i.path)} is not a PNG, JPEG or WebP picture`);
      if (bytes.length > 2 * 1024 * 1024) throw new Error(`${path.basename(i.path)} is over 2 MB`);
      return { type, size: bytes.length, data: bytes.toString('base64') };
    },
  },
  {
    name: 'hub_unlist',
    fr: 'FR1',
    description:
      'Take one of your packages off MOGA Hub, every version at once: it leaves search and can no longer be downloaded, until hub_relist puts it back. Projects that imported it keep their copy. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.setListed(i.name, false),
  },
  {
    name: 'hub_relist',
    fr: 'FR1',
    description: 'Put a package you took off MOGA Hub (hub_unlist) back: it is in search and can be imported again. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.setListed(i.name, true),
  },
  {
    name: 'hub_delete',
    fr: 'FR1',
    description:
      'Delete one of your packages from MOGA Hub for good: every version, its covers and its import counts. Projects that imported it keep their copy (it is theirs); the name becomes free for anyone. To hide it for a while instead, hub_unlist. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.remove(i.name),
  },
  // whole projects on the Hub: cloud saves and public projects
  ...CLOUD_OPERATIONS,
  // what is listed: publication requests and MOGA's review of them
  ...HUB_REVIEW_OPERATIONS,
];

/** png, jpeg or webp, from a picture's first bytes; '' for anything else. */
const pictureType = (b: Uint8Array) =>
  b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpeg' : String.fromCharCode(...b.subarray(8, 12)) === 'WEBP' ? 'webp' : '';
/** A chosen cover's bytes, from a file or base64. */
const coverBytes = (ctx: Context, i: { image?: string; image_data?: string }) =>
  new Uint8Array(i.image_data ? Buffer.from(i.image_data, 'base64') : fs.readFileSync(path.resolve(ctx.project.dir, i.image!)));

/** A warning for each component its publisher has not framed (x-moga-preview), so the Hub's live preview shows it well. */
function framingWarnings(ctx: Context, tags: string[], warnings: string[]) {
  const all = ctx.project.components();
  for (const tag of tags)
    if (all[tag] && !Object.keys(previewHint(all[tag])).length)
      warnings.push(
        `${tag} has no "x-moga-preview" in its schema.json: the Hub previews it over the whole 1920×1080 frame with its defaults. Add { w, h, attrs, anim, dur } as you would place it`,
      );
}
