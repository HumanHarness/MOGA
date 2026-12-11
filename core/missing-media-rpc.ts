import type { MissingFile, Relinked } from './library.ts';

export type MissingMediaResults = {
  missing_media: MissingFile[];
  relink_media: Relinked;
  refetch_media: Pick<MissingFile, 'src' | 'path'>;
};

export type RelinkSource = { path: string } | { name: string; data: string } | { name: string; upload: string };

const media = { type: 'string', description: 'The missing file: its src ("media:<id>"), path or name' } as const;
export const missingMediaInputs = {
  missing_media: { type: 'object', properties: {} },
  relink_media: {
    type: 'object',
    required: ['media'],
    properties: {
      media,
      path: { type: 'string', description: 'The file to use instead, absolute' },
      data: { type: 'string', description: 'Or its bytes, base64 (give name)' },
      upload: { type: 'string', description: 'Or the id of a file sent with upload_part (give name)' },
      name: { type: 'string', description: 'The file name, with its extension, for data or upload' },
    },
  },
  refetch_media: { type: 'object', required: ['media'], properties: { media } },
} as const;
