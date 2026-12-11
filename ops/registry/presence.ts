// Who is on this project on this computer (docs/decisions/studio.md#presence): the people's Studio windows and the agents
// calling operations. presence lists them; presence_set is how a Studio window says it is there and where; show_in_studio
// is how an agent points the person's Studio at what it means.
import fs from 'node:fs';
import path from 'node:path';
import type { Operation } from '../operation.ts';
import { S } from './inputs.ts';
import { participants, readFiles, reportHere, type Report } from '../presence.ts';

export { callStarts } from '../presence-agent.ts';

const where = {
  type: 'object',
  properties: {
    composition: { type: 'string' },
    elements: { type: 'array', items: { type: 'string' }, maxItems: 200 },
    t: { type: 'number', minimum: 0 },
  },
};

export const PRESENCE_OPERATIONS: Operation[] = [
  {
    name: 'presence',
    fr: 'FR1',
    description:
      "Who is on this project on this computer now: each Studio window (a person) and each agent calling operations (a chat's agent, Claude Code or Codex through moga mcp, a moga command), with its state (here, looking, editing, away) and where it is (composition, elements, playhead). Nothing of it is in the project: it lives only while they do.",
    input: { type: 'object', properties: {} },
    run: (ctx) => {
      // what agents in other processes said, read now: a process with no Studio open watches no files
      readFiles(ctx.project.dir);
      return participants(ctx.project.dir);
    },
  },
  {
    name: 'presence_set',
    fr: 'FR1',
    description:
      "A Studio window says it is on the project, and where (presence lists it): id is the window's own, state here or looking, where the composition, picked elements and playhead; gone when it closes. Sent again every 15 s while the window shows; one not heard from for 30 s is away.",
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
        name: { type: 'string', maxLength: 80 },
        state: { type: 'string', enum: ['here', 'looking', 'editing'] },
        where,
        gone: { type: 'boolean' },
      },
    },
    run: (ctx, i) => {
      const r: Report = {
        id: `window-${i.id}`,
        kind: 'person',
        name: (i.name as string | undefined) ?? 'Studio',
        ...(i.state ? { state: i.state as Report['state'] } : {}),
        ...(i.where ? { where: i.where as Report['where'] } : {}),
        ...(i.gone ? { gone: true as const } : {}),
      };
      return reportHere(ctx.project.dir, r);
    },
  },
  {
    name: 'show_in_studio',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      "Points the person's Studio at something, so they look at what you mean: opens the composition (or asset) in a tab, goes to second t, and picks the element; or, with guide, plays the onboarding (a pointer shows each task on the real Studio, then the person does it) or a panel's own guide (how a panel is used, by mouse, touchpad and touch). Nothing in the project changes; an open Studio follows at once.",
    input: {
      type: 'object',
      properties: {
        composition: S.composition,
        asset: { type: 'string', description: 'Asset name, instead of composition' },
        t: { type: 'number', minimum: 0, description: 'Second to go to' },
        element: { type: 'string', description: 'An element to pick (an element id is the same in every composition nested in it)' },
        guide: {
          type: 'string',
          enum: ['onboarding', 'studio', 'library', 'timeline', 'preview', 'chat', 'comments', 'history', 'exports', 'projects'],
          description:
            "Plays a guide instead. onboarding (studio is the same one): six tasks (new composition, Claude Code as the agent, a stretch on the timeline, feedback, a message and its reply, an @-mentioned picture put to use); in each a pointer does it on the real Studio, then the person does it. library, timeline, preview, chat, comments (feedback), history, exports, projects: that panel's own guide, as its tab's ⓘ plays it (the pointer shows each use and says the mouse, touchpad and touch ways; rows the library demo needs are shown for the guide only, never saved).",
        },
        task: {
          type: 'string',
          enum: [
            'composition',
            'agent',
            'range',
            'feedback',
            'chat',
            'mention',
            'find',
            'filter',
            'pick',
            'bring',
            'scrub',
            'zoom',
            'brush',
            'circle',
            'write',
            'model',
            'say',
            'narrow',
            'go',
            'read',
            'back',
            'snapshot',
            'start',
            'queue',
            'switch',
            'new',
            'move',
          ],
          description:
            'With guide: start at this task. onboarding: composition … mention; library: find, filter, pick, bring; timeline: scrub, zoom, brush; preview: scrub, pick, circle; chat: write, mention, model; comments: say, narrow, go; history: read, back, snapshot; exports: start, queue; projects: switch, new, move.',
        },
        auto: { type: 'boolean', description: "With guide: it goes on by itself and skips the person's turns, for a recording." },
      },
    },
    run: (ctx, i) => {
      if (!i.composition && !i.asset && !i.guide) throw new Error('say what to show: composition, asset or guide');
      if (i.composition && !ctx.project.list('compositions').includes(i.composition)) throw new Error(`no composition "${i.composition}"`);
      if (i.asset && !ctx.project.list('assets').includes(i.asset)) throw new Error(`no asset "${i.asset}"`);
      // the Studio hears this file change on its event stream; out/ is never versioned
      const show = { ...i, at: new Date().toISOString() };
      fs.mkdirSync(path.join(ctx.project.dir, 'out'), { recursive: true });
      fs.writeFileSync(path.join(ctx.project.dir, 'out', 'show.json'), JSON.stringify(show));
      return show;
    },
  },
];
