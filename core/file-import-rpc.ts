import { INTERPRETATION_IDS } from './colour-interpretations.ts';
import type { MediaKind } from './library.ts';

import { TAGS_INPUT } from './library-rpc.ts';

export type FileSource = { path: string } | { name: string; data: string } | { name: string; upload: string };

export type ImportedFile = { name: string; path: string } & (
  | { kind: MediaKind; id: string; src: string; colour?: string; detected?: string; autoColour?: true; describe?: string; folder?: string; files?: number }
  | { kind: 'document'; pages?: number; chars: number; scanned?: true }
  | {
      /** a folder of footage: each file in it, and the library folder they are filed in */
      kind: 'folder';
      folder: string;
      items: { kind: MediaKind; name: string; path: string; id: string; src: string }[];
      /** videos in it that could not be read, and were left out */
      unread?: string[];
    }
  | { kind: 'composition' | 'codebase' | 'skill' | 'component' | 'layer' | 'preset' }
);

export const fileImportInputs = {
  interpret_media: {
    type: 'object',
    required: ['media', 'colour'],
    properties: {
      media: { type: 'string', description: "The file: media:<id>, its path under media/, or a linked video's path" },
      colour: {
        anyOf: [
          { type: ['string', 'null'], enum: [...INTERPRETATION_IDS, null] },
          { type: 'string', pattern: '^ocio:\\S', description: "A space of the project's colour configuration: ocio:<its name, an alias or a role>" },
        ],
        description: "A built-in colour interpretation, ocio:<space> of the project's colour configuration, or null for its own tags",
      },
    },
  },

  media_look: {
    type: 'object',
    required: ['media'],
    properties: {
      media: { type: 'string', description: "The video or picture: media:<id>, its path under media/, or a linked video's path" },
    },
  },

  colour_hint: {
    type: 'object',
    required: ['media'],
    properties: {
      media: { type: 'string', description: "The video: media:<id>, its path under media/, or a linked video's path" },
    },
  },

  upload_part: {
    type: 'object',
    required: ['upload', 'data', 'offset'],
    properties: {
      upload: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$', description: 'An id for this file, the same on every part' },
      data: { type: 'string', description: 'The next bytes, base64' },
      offset: { type: 'integer', minimum: 0, description: 'Where these bytes start in the file: the bytes sent before them' },
    },
  },
  import_file: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The file name, with its extension (default: the name in path)' },
      data: { type: 'string', description: 'The bytes, base64' },
      upload: { type: 'string', description: 'Or the id of a file sent in parts with upload_part (give its name too)' },
      path: {
        type: 'string',
        description: 'Or an absolute path on this computer (a file dropped on the Studio): a video is linked where it is, anything else copied; or a folder',
      },
      copy: { type: 'boolean', default: false, description: 'Copy a video given by path (or the videos of a folder) into media/ instead of linking it' },
      replace: { type: 'boolean', default: false },
      description: {
        type: 'string',
        description: 'Optional: what it is in a short sentence (a picture: what it shows; music: style, mood, tempo; a sound effect: what it sounds like)',
      },
      attached: {
        type: 'boolean',
        default: false,
        description:
          'The file goes with a message or a note, to be looked at and not used in a video: a PNG, BMP or TIFF picture is kept as a smaller WebP (<name>.webp: every pixel of a screen or a drawing, a photo at high quality). Leave it out for anything a composition will show',
      },
      tags: TAGS_INPUT,
      folder: {
        type: 'string',
        description: 'Optional: the library folder to file it in ("反馈", "片头/卡片"; made when new), unless the library had it already',
      },
    },
  },
} as const;
