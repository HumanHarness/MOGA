// Bringing packages in from MOGA Hub and publishing to it, as the Studio does: importing a package (or one item of a
// bundle, or a project package as a new project), which imported packages the Hub has a newer version of, what a
// bundle of a folder or of picked items would hold, the tags a package would carry, and publishing one. The inputs the
// operation registry and the Studio's Hono client share, and what each answers (copies of ops/package-format.ts,
// ops/packages.ts, ops/bundles.ts, ops/project-package.ts and ops/hub.ts; test/publish-rpc.types.ts keeps them the
// same).
import { AS_INPUT } from './account-rpc.ts';
import { LICENSES } from './library.ts';
import { ITEMS, PACKAGE_TAGS } from './library-rpc.ts';
import type { ProjectEntry } from './project-info.ts';

/** ops/package-format.ts's BUNDLE_KINDS: what a bundle holds. */
export const BUNDLE_KINDS = ['component', 'skill', 'rule', 'lut', 'token', 'media', 'composition'] as const;
export type BundleKind = (typeof BUNDLE_KINDS)[number];

/** The library items a bundle is made of, instead of a folder. */
export const BUNDLE_ITEMS = {
  type: 'array',
  minItems: 1,
  items: { type: 'object', required: ['kind', 'name'], properties: { kind: { type: 'string' }, name: { type: 'string' } } },
  description:
    'Instead of folder: the library items to bundle, as browse names them ({ kind, name }; a media file by its path, media/<file>). What a bundle cannot carry is left out (skipped, with why)',
} as const;
const pickLayer = {
  composition: { type: 'string', minLength: 1, description: 'Name of the TSX composition' },
  element: { type: 'string', minLength: 1, description: 'Layer id in that composition' },
} as const;
const expected = { type: 'string', description: 'Revision from layer_dependencies, required to include dependencies' } as const;
export const publishInputs = {
  layer_dependencies: { type: 'object', required: ['composition', 'element'], properties: pickLayer },
  pack_layer: {
    type: 'object',
    required: ['composition', 'element'],
    properties: {
      ...pickLayer,
      expected,
      name: { type: 'string', description: '@scope/name' },
      version: { type: 'string' },
      title: { type: 'string' },
      description: { type: 'string' },
      license: { type: 'string', enum: [...LICENSES] },
      tags: PACKAGE_TAGS,
      preview: { type: 'boolean', default: true },
      to: { type: 'string' },
    },
  },
  pack_preset: {
    type: 'object',
    properties: {
      preset: { type: 'string', description: 'A preset of the project, presets/<name>.layer.tsx' },
      path: { type: 'string', description: 'Or a layer, not saved first: its composition, compositions/<name>.tsx' },
      layer: { type: 'string', description: 'The id of the <Layer>, with path' },
      name: { type: 'string', description: "The preset's name (needed with path)" },
      effects: { type: 'boolean', description: 'With path: only its effects, taking the picture' },
      package: { type: 'string', description: '@scope/name (default @local/<name>-preset)' },
      version: { type: 'string', description: 'default 1.0.0' },
      title: { type: 'string' },
      description: { type: 'string' },
      license: { type: 'string', enum: [...LICENSES] },
      tags: PACKAGE_TAGS,
      to: { type: 'string', description: 'The folder to write it in (default out/packages)' },
    },
  },
  hub_import: {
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
          "A bundle or a project package: import just these of its items, each <kind>:<name> (component:price-ticker, skill:score-kit, lut:dim, token:kit.type.body, rule:score-max; a project's composition:launch, media:music/calm.mp3) or a name only one item has. A composition brings the media, components and compositions it uses. The tokens they use come too (required); the bundle's other items they name are listed (related), not imported. Importing more items later adds to the same record.",
      },
    },
  },
  hub_outdated: {
    type: 'object',
    properties: { project: { type: 'boolean', default: false, description: 'Only the project itself (no call to the Hub when it came from no package)' } },
  },
  folder_bundle: {
    type: 'object',
    properties: { folder: { type: 'string' }, items: BUNDLE_ITEMS },
  },
  package_tags: {
    type: 'object',
    properties: { tag: { type: 'string' }, folder: { type: 'string' }, items: ITEMS, whole_project: { type: 'boolean' } },
  },
  hub_publish: {
    type: 'object',
    required: ['version'],
    properties: {
      tag: { type: 'string' },
      folder: {
        type: 'string',
        description: 'A library folder to publish as a bundle, instead of tag',
      },
      items: BUNDLE_ITEMS,
      whole_project: { type: 'boolean', description: 'Publish the whole project (pack_project_package), instead of tag or folder' },
      media: { type: 'boolean', description: "Publish media alone as a media package (pack_media): folder's media, or files" },
      files: { type: 'array', items: { type: 'string' }, description: 'media: true: the media files (media/… paths), instead of folder' },
      composition: { type: 'string', description: 'Composition for element, or the cover for whole_project' },
      element: pickLayer.element,
      expected,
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
      request_public: { type: 'boolean', description: 'Ask MOGA to list it on the Marketplace (hub_request_public; a Marketplace creator only)' },
      private: { type: 'boolean', description: 'Keep it private even if you are a trusted publisher' },
      space: { type: 'string', description: 'A new package: an organization of yours (org_…, hub_orgs) to own it, counted in its space' },
      preview: { type: 'boolean', default: true },
      item_covers: {
        type: 'boolean',
        default: true,
        description: "A bundle: give each component and colour look in it a cover of its own, so the market's card for it shows it",
      },
      as: AS_INPUT,
    },
  },
} as const;

/** ops/packages.ts's ImportResult: one component package copied in. */
export type ImportResult = {
  tag: string;
  name: string;
  version: string;
  hash: string;
  files: string[];
  already?: boolean;
  replaced?: { version: string; modified: boolean };
};
/** ops/bundles.ts's BundleImport: a bundle (or some of its items) brought in. */
export type BundleImport = {
  name: string;
  version: string;
  hash: string;
  folder: string;
  added: string[];
  updated: string[];
  replaced: string[];
  already: string[];
  renamed?: Record<string, string>;
  required?: string[];
  related?: string[];
  /** What may not look as it did where it was packed: a file it uses that this project has another version of. */
  warnings?: string[];
  license: string;
};
/** ops/project-package.ts's PackageOrigin: the project package a project was opened from. */
export type PackageOrigin = { package: string; version: string; hash: string; title: string; license: string; url?: string };
/** ops/hub.ts's ProjectOpened: a project package opened as a new project. */
export type ProjectOpened = ProjectEntry & { later?: number; from: PackageOrigin; opened: true };
/** ops/source-packages.ts's SourceImport: a source package written into packages/<name>/. */
export type SourceImport = {
  name: string;
  version: string;
  hash: string;
  folder: string;
  components: string[];
  presets?: string[];
  skill?: string;
  already?: boolean;
  replaced?: { version: string; modified: boolean };
};
/** ops/hub.ts's Outdated: an imported package (or the project itself) the Hub has another version of, or took down. */
export type Outdated = {
  tag: string;
  name: string;
  version: string;
  latest: string | null;
  modified?: boolean;
  takenDown?: string;
  bundle?: boolean;
  project?: true;
};
/** ops/bundles.ts's Skipped: what a bundle leaves out, with why. */
export type Skipped = { kind: string; name: string; why: string };
/** ops/hub.ts's Published: what the Hub says of a package sent to it. */
export type Published = { name: string; version: string; hash: string; latest?: string; already?: boolean; visibility?: 'public' | 'private'; review?: string };

export type LayerPlan = { tag: string; start: number; duration: number; fps: number; layers: string[]; dependencies: string[]; revision: string };
/** ops/preset-package.ts: a preset written as one file. `preset` is its name in the package, `dependencies` the project's
 * files that came with it. */
export type PackedPreset = {
  file: string;
  bytes: number;
  name: string;
  version: string;
  hash: string;
  preset: string;
  files: string[];
  dependencies: string[];
};
export type PublishResults = {
  layer_dependencies: LayerPlan;
  pack_layer: LayerPlan & { file: string; bytes: number; name: string; version: string; hash: string; files: string[]; previews: string[]; warnings: string[] };
  pack_preset: PackedPreset;
  hub_import: ImportResult | BundleImport | ProjectOpened | SourceImport;
  hub_outdated: Outdated[];
  folder_bundle: { items: { kind: BundleKind; name: string }[]; skipped: Skipped[]; brought?: string[] };
  package_tags: { tags: string[]; description?: string };
  hub_publish:
    | (Published & { file: string; items: number; previews: number; warnings?: string[] })
    | (Published & { file: string; cover?: string; item_covers?: number; warnings?: string[]; skipped?: unknown[] });
};
