// What operations share about their input: schema pieces (an element or a group, the common properties in S, the
// agent's engine, model and provider, a list of motion presets) and the small helpers that read an input (the
// composition or asset it names, a stretch of time or history). Part of the operation registry (DP6).
import { type In } from '../operation.ts';
import { MG, type Target } from '../project.ts';
import type { Context } from '../context.ts';
import * as history from '../history.ts';
import type { UIMessageChunk } from 'ai';
import { relPath } from '../rel.ts';

/** An element id, or a list of ids that move as one (a card and its label). */
export type Unit = string | string[];
export const UNIT = { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' }, minItems: 1 }] };
/** One object, or a list of them. */
export const oneOrMany = (o: Record<string, unknown>) => ({ anyOf: [o, { type: 'array', items: o }] });
export const S = {
  /** near and max: the elements drawn nearest to some others on a frame (elements_at, timeline). */
  near: {
    near: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      description:
        'Element ids: answer instead the other elements drawn nearest to them on that frame, nearest first, each with gap (edge to edge, composition pixels; 0 overlaps or touches). Not with to.',
    },
    max: { type: 'integer', minimum: 1, maximum: 50, description: 'With near: how many at most (default 8)' },
  },
  side: { type: 'integer', minimum: 16, maximum: 7680, description: 'Pixels; even' },
  format: {
    type: 'string',
    enum: Object.keys(MG.FORMATS),
    description:
      'A named size: ' +
      Object.entries(MG.FORMATS)
        .map(([k, f]) => `${k} = ${f.label}`)
        .join('; ') +
      '. width / height given too win.',
  },
  orientation: { type: 'string', enum: ['landscape', 'portrait'], description: 'Turn the size so it is wider (landscape) or taller (portrait)' },
  fps: { type: 'number', minimum: 1, maximum: 120, description: 'Frames per second, any from 1 to 120 (24, 25, 30, 50, 60 are common; 23.976 and 29.97 too)' },
  name: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' },
  composition: { type: 'string', description: 'Composition name (file in compositions/ without .json)' },
  asset: { type: 'string', description: 'Asset name (file in assets/ without .json)' },
  reference: { type: 'string', description: 'A reference video: its path in the project, e.g. media/ref.mov (search kind reference)' },
  scores: {
    type: 'object',
    additionalProperties: { type: 'integer', minimum: 1, maximum: 5 },
    description: 'Scores from 1 to 5 on the dimensions the library defines (search kind dimension), e.g. { "可读性": 2, "节奏": 4 }',
  },
  phrases: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Reusable feedback: phrase ids or texts (search kind phrase). An existing text is linked, not copied; a new one becomes a phrase. Their tags are added.',
  },
  theme: { type: 'string', enum: ['light', 'dark'] },
  t: { type: 'number', minimum: 0, description: 'Time in seconds' },
  time: {
    type: ['number', 'string'],
    minimum: 0,
    pattern: '^\\s*\\d+(\\.\\d+)?\\s*[fbs]?\\s*$',
    description: 'Seconds (2.5), frames ("75f") or beats ("4b", needs meta.bpm). Snapped to a whole frame.',
  },
  element: { type: 'string', description: 'An element or nested composition id: limit to its time' },
  lang: {
    type: 'string',
    pattern: '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$',
    description: 'Language to show (e.g. en). Default: the source language the documents are written in; others come from locales/<lang>.json',
  },
  background: {
    type: 'boolean',
    default: false,
    description: 'Return a job at once and render in the background (MCP and HTTP only); follow it with jobs, stop it with cancel',
  },
};
export const ENGINE = {
  enum: ['api', 'claude', 'codex', 'deepseek'],
  description:
    'api: a model service on your own key (provider; the one set up with set_provider without it); claude: Claude Code on its login (a Claude subscription, or an API key); codex: Codex on its login (ChatGPT, or an API key); deepseek: DeepSeek on OpenCode Go',
};
export const MODEL = { type: 'string', description: "The model to answer with from here on, an id list_agent_models gives (the engine's default without it)" };
export const PROVIDER = {
  type: 'string',
  description: 'The api engine: the model service to answer with (one with a key; list_agent_models); the one set_provider made active without it',
};
// The command line waits for every render: its process ends with the command.
export const background = (ctx: Context, i: In) => !!i.background && ctx.surface !== undefined && ctx.surface !== 'cli';
/** An operation result the HTTP surface sends as an AI SDK UI message stream instead of JSON. */
export class UIStream {
  readonly stream: ReadableStream<UIMessageChunk>;
  constructor(stream: ReadableStream<UIMessageChunk>) {
    this.stream = stream;
  }
}
export const target = (i: In): Target => ({ ...(i.asset ? { asset: i.asset } : { composition: i.composition }), ...(i.lang ? { lang: i.lang } : {}) });
export const langSuffix = (i: In) => (i.lang ? '-' + i.lang : '');
export const needTarget = (i: In) => {
  if (!i.asset === !i.composition) throw new Error('give exactly one of composition or asset');
};
export const rel = (ctx: Context, f: string) => relPath(ctx.project.dir, f);
/** A stretch of the history: from..to, or one commit (from its parent to it). */
export const stretch = (ctx: Context, i: In): { from: string; to: string } => {
  if (i.commit && !i.from) {
    const c = history.get(ctx.project, i.commit);
    if (!c.parent) throw new Error(`commit ${c.id} is where the history starts: nothing before it to compare`);
    return { from: c.parent, to: c.id };
  }
  if (!i.from) throw new Error('give from (and to), or commit');
  return { from: i.from, to: i.to ?? 'now' };
};
export const range = (ctx: Context, i: In) => MG.frameRange(ctx.project.compiled(target(i)), { element: i.element, from: i.from, to: i.to });
export const toFrame = (ctx: Context, i: In, t: number | string) => {
  const c = ctx.project.compiled(target(i));
  return Math.min(c.frames - 1, Math.round(MG.toFrames(t, c.meta.fps, c.meta.bpm)));
};
/** A layer's motion presets as set_motion takes them: a list, or null for its asset's. */
export const MOTION_LIST = {
  type: ['array', 'null'],
  items: {
    type: 'object',
    required: ['use'],
    properties: { use: { type: 'string' }, at: S.time, by: { type: 'number' } },
    additionalProperties: false,
  },
};
