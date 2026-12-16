// Who is on this project on this computer (docs/decisions/studio.md#presence): the people's Studio windows and the agents
// calling operations. presence lists them; presence_set is how a Studio window says it is there and where; show_in_studio
// is how an agent points the person's Studio at what it means.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ComparisonSource } from '../../core/history.ts';
import type { Project } from '../project.ts';
import { get, head } from '../history.ts';
import { compositionNames } from '../tsx-list.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { S } from './inputs.ts';
import { readBranch } from './branch-store.ts';
import { participants, readFiles, reportHere, type Report } from '../presence.ts';

import { hasPresenceHost, who } from '../presence-agent.ts';
import { agentPresence } from '../presence-view.ts';

export { callStarts } from '../presence-agent.ts';

type Source = Omit<ComparisonSource, 'version'> & { version?: string };

/** Pin a current composition only if the version already holds those bytes. Showing never records an edit. */
function comparison(project: Project, sources: Source[]): ComparisonSource[] {
  const names = new Set(compositionNames(project));
  const latest = head(project);
  const seen = new Set<string>();
  return sources.map(({ composition, branch, title, version }) => {
    if (!names.has(composition)) throw new Error(`no composition "${composition}"`);
    const json = `compositions/${composition}.json`;
    const tsx = `compositions/${composition}.tsx`;
    if (branch !== undefined) {
      if (version === 'now') throw new Error('A project branch requires a saved version. Omit version to pin its head.');
      version = readBranch(project, branch, version, tsx).version;
    } else if (version === undefined) {
      const file = fs.existsSync(path.join(project.dir, json)) ? json : tsx;
      const saved = latest?.tree[file];
      const current =
        saved &&
        createHash('sha256')
          .update(fs.readFileSync(path.join(project.dir, file)))
          .digest('hex');
      version = saved && saved === current ? latest.id : 'now';
    } else if (version !== 'now') {
      const commit = get(project, version);
      if (commit.id !== version) throw new Error('give the full commit id from history');
      if (!commit.tree[json] && !commit.tree[tsx]) throw new Error(`composition "${composition}" is not in version ${version}`);
    }
    const key = JSON.stringify([composition, branch, version]);
    if (seen.has(key)) throw new Error(`duplicate comparison source "${key}"`);
    seen.add(key);
    return { composition, version, ...(branch ? { branch } : {}), ...(title ? { title } : {}) };
  });
}

export const PRESENCE_OPERATIONS: Operation[] = [
  {
    name: 'presence',
    fr: 'FR1',
    description:
      'See who else is working on this project. Agents get anonymous participants with kind, state and where (composition, elements and playhead). Scope studio includes participants visible to the open Studio during live sync. Scope local-agents sees only agent reports on this computer. An empty result never grants a lock. Use history with composition for edits and search kind note for feedback.',
    input: { type: 'object', properties: {} },
    run: (ctx) => {
      if (ctx.by || ctx.surface === 'mcp') return agentPresence(ctx.project.dir, who(ctx)!.id, hasPresenceHost());
      // what agents in other processes said, read now: a process with no Studio open watches no files
      readFiles(ctx.project.dir);
      return participants(ctx.project.dir);
    },
  },
  rpcOperation('presence_set', {
    fr: 'FR1',
    description:
      "A Studio window says it is on the project, and where (presence lists it): id is the window's own, state here or looking, where the composition, picked elements and playhead; gone when it closes. Sent again every 15 s while the window shows; one not heard from for 30 s is away.",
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
  }),
  {
    name: 'show_in_studio',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      "Points the person's Studio at something, so they look at what you mean: opens the composition (or asset) in a tab, goes to second t, and picks the element. With compare, opens 2–4 compositions or versions on one playhead in the given order and returns their resolved versions. With guide, plays the onboarding (a pointer shows each task on the real Studio, then the person does it) or a panel's own guide (how a panel is used, by mouse, touchpad and touch). Nothing in the project changes; an open Studio follows at once.",
    input: {
      type: 'object',
      properties: {
        composition: S.composition,
        compare: {
          type: 'array',
          minItems: 2,
          maxItems: 4,
          description:
            'Compare distinct composition, branch and version combinations side by side, starting at t. Give explicit versions for replay from chat.',
          items: {
            type: 'object',
            required: ['composition'],
            additionalProperties: false,
            properties: {
              composition: { type: 'string', minLength: 1, description: 'Composition name from this project, without the file extension' },
              branch: {
                type: 'string',
                pattern: '^\\S(?:.*\\S)?$',
                maxLength: 120,
                description: 'TSX project branch from fork_branch. Give its version from read_branch, or omit version to pin its head.',
              },
              version: {
                type: 'string',
                minLength: 1,
                description: 'Full version from the named branch or history. Without a branch, now uses live files, omission pins saved files or uses now.',
              },
              title: { type: 'string', pattern: '\\S', description: 'Short name to show beside this composition and version' },
            },
          },
        },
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
      if (i.compare) {
        if (Object.keys(i).some((key) => key !== 'compare' && key !== 't')) throw new Error('give compare with only an optional t');
        i.compare = comparison(ctx.project, i.compare);
      } else if (!i.composition && !i.asset && !i.guide) throw new Error('say what to show: composition, asset, guide or compare');
      if (i.composition && !compositionNames(ctx.project).includes(i.composition)) throw new Error(`no composition "${i.composition}"`);
      if (i.asset && !ctx.project.list('assets').includes(i.asset)) throw new Error(`no asset "${i.asset}"`);
      // the Studio hears this file change on its event stream; out/ is never versioned
      const show = { ...i, at: new Date().toISOString() };
      fs.mkdirSync(path.join(ctx.project.dir, 'out'), { recursive: true });
      fs.writeFileSync(path.join(ctx.project.dir, 'out', 'show.json'), JSON.stringify(show));
      return show;
    },
  },
];
