import type { CoverChoice, ProjectEntry } from './project-info.ts';

/** clear takes precedence over the source fields. Otherwise exactly one source supplies the frame. */
export type SetCover = { clear: true } | ({ clear?: false } & ({ composition: string; media?: never } | { media: string; composition?: never; t?: number }));

export type ProjectCover = { cover: NonNullable<ProjectEntry['cover']>; cloud?: true } & (
  | { composition: string; t: number | string }
  | Extract<CoverChoice, { media: string }>
);

export const projectCoverInputs = {
  project_cover: {
    type: 'object',
    properties: {
      composition: { type: 'string' },
      t: { type: ['number', 'string'], description: 'Seconds (2.5), frames ("80f") or beats ("4b")' },
      theme: { type: 'string', enum: ['light', 'dark'] },
    },
  },
  set_cover: {
    type: 'object',
    properties: {
      composition: { type: 'string' },
      media: { type: 'string', description: 'A picture or a video in the project, by its path (media/shot.mp4)' },
      t: { type: ['number', 'string'], description: 'A composition\'s: seconds (2.5), frames ("80f") or beats ("4b"); a video\'s: seconds' },
      clear: { type: 'boolean', description: 'Back to the default cover' },
    },
  },
} as const;
