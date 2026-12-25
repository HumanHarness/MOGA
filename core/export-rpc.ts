// Writing a library item, a component or the whole project to a file, as the Studio's 导出 menu
// does: the inputs the operation registry and the Studio's Hono client share for export_item,
// pack_component and pack_project, and what each answers.
import { PACKAGE_TAGS } from './library-rpc.ts';
import { LICENSES } from './library.ts';

export const exportInputs = {
  export_item: {
    type: 'object',
    required: ['kind'],
    properties: {
      kind: { enum: ['composition', 'asset', 'taste'] },
      name: { type: 'string', description: "The composition or asset (for taste: the bundle's name, default taste)" },
      to: { type: 'string', description: 'The folder to write the bundle in (default out/exports, where an earlier bundle of the same name is replaced)' },
      zip: {
        type: 'boolean',
        default: false,
        description: 'Write it as one file, <name>.moga.zip, instead of a folder (for a browser download or an email)',
      },
    },
  },
  pack_component: {
    type: 'object',
    required: ['tag'],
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
        description: 'Put light and dark covers in it (the standalone frame that shows the most of it, cut to what it draws), shown on its card',
      },
    },
  },
  pack_project: { type: 'object', properties: { to: { type: 'string', minLength: 1, description: 'Destination folder (default: out/)' } } },
} as const;

/** A composition or an asset written as a .moga bundle (ops/exchange.ts exportBundle); zipped, with its size. */
export type ExportedBundle = {
  bundle: string;
  files: number;
  components: string[];
  media: string[];
  languages: string[];
  presets: string[];
  tokens: string[];
  /** Media it points at that are not on disk. */
  missing?: string[];
  bytes?: number;
};
/** The project's taste written as a .moga bundle (ops/exchange.ts exportTaste). */
export type ExportedTaste = { bundle: string; presets: string[]; rules: string[]; docs: string[]; style?: string };

/** Where a component of the project came from, when it was imported as a package. */
export type ComponentPackage = { name: string; version: string; modified: boolean };
/** What describe said of a packed item (ops/package-format.ts Described). */
export type PackedDescription = { text: string; spans?: { from: number; to: number; text: string }[] };
/** A component packed as a .mogapkg: the file, its size, and its manifest with the paths it holds. */
export type PackedComponent = {
  file: string;
  bytes: number;
  format: 1;
  kind: 'component';
  name: string;
  version: string;
  tag: string;
  title: string;
  description: string;
  license: string;
  tags?: string[];
  described?: PackedDescription;
  hash: string;
  files: string[];
  previews: string[];
  warnings?: string[];
};

export type ExportResults = {
  export_item: ExportedBundle | ExportedTaste;
  pack_component: PackedComponent;
  pack_project: { file: string; bytes: number };
};
