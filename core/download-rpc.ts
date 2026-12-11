import type { Download } from './library.ts';

export type DownloadResult<Id extends string> = Id extends '' ? Download[] : string extends Id ? Download | Download[] : Download;

export const downloadInputs = {
  downloads: {
    type: 'object',
    properties: {
      cancel: { type: 'string', description: 'The id of a download to stop' },
    },
  },
  fetch_media: {
    type: 'object',
    properties: {
      list: { type: 'boolean', description: 'Only list what is still to come' },
      path: { type: 'string', description: 'Only this file (media/…)' },
    },
  },
} as const;
