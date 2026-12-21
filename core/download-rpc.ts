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
      background: { type: 'boolean', description: 'Let a named file wait for foreground downloads' },
      path: { type: 'string', description: 'Only this file (media/…)' },
    },
  },
} as const;
