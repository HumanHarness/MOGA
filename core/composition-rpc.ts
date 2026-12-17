// Starting, reading, resizing, copying in and deleting compositions, assets and references, as the Studio's library and
// format dialog do: the inputs the operation registry and the Studio's Hono client share for get_composition,
// new_composition, put_composition, set_format, import_item, delete_composition, delete_asset and delete_reference, and
// what each answers.
import type { CameraPlan } from './parent-space.ts';
import type { TsxTree } from './tsx-tree.ts';
import { timeFields } from './timeline-rpc.ts';
import { TAGS_INPUT } from './library-rpc.ts';
import { FORMATS } from './formats.ts';
import { COMPOSITION_ICONS, LABELS } from './labels.ts';
import { CLEAR } from './ground.ts';
import type { Doc, Layer, Origin } from './types.ts';

/** A composition's size, frame rate and name, as every operation that makes or resizes one takes them
 * (ops/registry/inputs.ts S spreads them). */
export const formatFields = {
  side: { type: 'integer', minimum: 16, maximum: 7680, description: 'Pixels; even' },
  format: {
    type: 'string',
    enum: Object.keys(FORMATS),
    description:
      'A named size: ' +
      Object.entries(FORMATS)
        .map(([k, f]) => `${k} = ${f.label}`)
        .join('; ') +
      '. width / height given too win.',
  },
  orientation: { type: 'string', enum: ['landscape', 'portrait'], description: 'Turn the size so it is wider (landscape) or taller (portrait)' },
  fps: { type: 'number', minimum: 1, maximum: 120, description: 'Frames per second, any from 1 to 120 (24, 25, 30, 50, 60 are common; 23.976 and 29.97 too)' },
  name: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' },
  duration: {
    type: ['number', 'string'],
    exclusiveMinimum: 0,
    maximum: 3600,
    pattern: '^\\s*\\d+(\\.\\d+)?\\s*[fs]?\\s*$',
    description:
      'How long it lasts: seconds (5) or whole frames ("1f": a one-frame composition, laid out as a picture and written with export_frame), at any frame rate',
  },
} as const;

/** A composition's colour label and icon (ops/registry/compositions.ts takes them too). */
export const LABEL = { enum: [...LABELS], description: `Colour label: ${LABELS.join(', ')} (default blue)` } as const;
export const ICON = { enum: [...COMPOSITION_ICONS], description: 'Icon the Studio shows for it (Lucide; default layers)' } as const;

const { side, format, orientation, fps, name, duration } = formatFields;
const { composition, asset } = timeFields;
const EXAMPLES = { enum: ['keep', 'delete'], default: 'keep' } as const;

export const compositionInputs = {
  get_composition: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { ...name, description: 'Composition name' },
      element: { type: 'string', description: 'Only this element (or nested composition)' },
      cameras: {
        type: 'boolean',
        description:
          'TSX Camera layers, authored and effective frame intervals [start,end), gaps and active id. With element, sample only that camera. local.orient is path or null, local.target is a point or null. world.forward includes motion and rotation offsets.',
      },
      frame: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Composition frame to sample with cameras (default 0).' },
    },
  },
  new_composition: {
    type: 'object',
    required: ['name'],
    properties: {
      name,
      title: { type: 'string' },
      format,
      orientation,
      width: side,
      height: side,
      fps: { ...fps, default: 30 },
      duration: { ...duration, default: 5 },
      theme: { enum: ['light', 'dark'], default: 'light' },
      background: {
        type: 'string',
        default: CLEAR,
        description: 'What it paints behind its elements: "transparent" (nothing), a colour token such as {md.sys.color.surface}, or a colour',
      },
      label: LABEL,
      icon: ICON,
      tags: TAGS_INPUT,
      tsx: {
        type: 'boolean',
        description:
          'Write it in TSX (compositions/<name>.tsx). Default: when the project already has compositions in TSX and none in JSON; its title, label and icon go in its `export const meta`',
      },
    },
  },
  put_composition: {
    type: 'object',
    required: ['name'],
    properties: {
      name,
      composition: { type: 'object', anyOf: [{ required: ['elements'] }, { required: ['scenes'] }] },
      tsx: {
        type: 'string',
        description:
          'A composition in TSX, the whole file (export default (<Composition id=…>…</Composition>);), written to compositions/<name>.tsx in canonical layout. Give it or composition, not both',
      },
      tags: TAGS_INPUT,
    },
  },
  set_format: {
    type: 'object',
    required: ['composition'],
    properties: { composition, format, orientation, width: side, height: side, fps, duration },
  },
  import_item: {
    type: 'object',
    properties: {
      project: { type: 'string', pattern: '^p[0-9a-f]{10}$' },
      bundle: { type: 'string', description: 'A .moga folder, or a .moga.zip file, from export_item' },
      kind: { enum: ['composition', 'asset', 'taste'] },
      name: { type: 'string' },
      as: { type: 'string' },
    },
  },
  delete_composition: {
    type: 'object',
    required: ['name'],
    properties: {
      name: composition,
      examples: { ...EXAMPLES, description: 'keep: marks judged on it stay; delete: they go too' },
    },
  },
  delete_asset: { type: 'object', required: ['name'], properties: { name: asset, examples: EXAMPLES } },
  delete_reference: {
    type: 'object',
    required: ['path'],
    properties: {
      path: { type: 'string', description: 'The reference, e.g. media/ref.mov (search kind reference)' },
      examples: { ...EXAMPLES, description: 'keep: marks on it stay and list as gone; delete: they go too' },
    },
  },
} as const;

/** A composition or an asset copied in from another project or a bundle (ops/exchange.ts ImportResult). */
export type ImportedItem = {
  kind: 'compositions' | 'assets';
  name: string;
  from: Origin;
  /** Assets copied in (renamed: [from, to]), and the ones that were here already and the same. */
  assets: { copied: string[]; renamed: [string, string][]; shared: string[] };
  components: string[];
  media: string[];
  /** Translations added here, per language. */
  strings: Record<string, number>;
  presets: string[];
  tokens: string[];
  /** What came over but may not read the same here. */
  warnings: string[];
};
/** Another project's taste brought into this one (ops/taste.ts TasteMerge, with where it came from). */
export type ImportedTaste = {
  created: boolean;
  presets: string[];
  rules: string[];
  tokens: string[];
  limits: string[];
  warnings: string[];
  from: string;
  docs: string[];
  style?: string;
};
/** What deleting took with it: the renders and stills made from it, and the marks judged on it, kept or deleted. */
export type Dropped = { removed?: string[]; examples_kept?: string[]; examples_deleted?: string[] };

export type CompositionResults = {
  get_composition:
    | CameraPlan
    | Doc
    | { path: string; element: Layer }
    /** a TSX composition: its file as written and its tree, or one element (its path of ids, tag, attributes' source) */
    | { path: string; text: string; tree: TsxTree }
    | { path: string; tsx: { id: string; tag: string; attrs: Record<string, string>; children: string[] } };
  new_composition: { name: string; meta: Doc['meta'] } | { name: string; path: string; meta: { width: number; height: number; fps: number; duration: number } };
  /** a TSX composition: its file in canonical layout and its tree */
  put_composition: Doc | { path: string; text: string; tree: TsxTree };
  set_format: { composition: string; meta: Doc['meta'] };
  import_item: ImportedItem | ImportedTaste;
  delete_composition: { deleted: string } & Dropped;
  delete_asset: { deleted: string } & Dropped;
  delete_reference: ({ unlinked: string } | { deleted: string }) & Pick<Dropped, 'examples_kept' | 'examples_deleted'>;
};
