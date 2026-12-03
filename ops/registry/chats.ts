// Conversations (FR8): the skills a message can invoke, and the chats themselves (list, open, start, send, stop,
// answer an agent's question, rename, delete). Part of the operation registry (DP6): ops/registry.ts lists these in
// OPERATIONS at their place, so the order every surface shows stays the same.
import { ENGINE, MODEL, PROVIDER, S, UIStream, background } from './inputs.ts';
import type { Context } from '../context.ts';
import { ENGINES } from '../../agent/engines.ts';
import type { Operation } from '../operation.ts';

export const CHAT_OPERATIONS: Operation[] = [
  {
    name: 'list_skills',
    fr: 'FR8',
    description:
      'What "/name" in a chat message asks the agent to do: MOGA\'s skills (skills/) and the project\'s own (<project>/skills/), each with its name and description. A message names one as /name at its start.',
    input: { type: 'object', properties: {} },
    run: (ctx) => ctx.chats.skills().map(({ body: _b, ...s }) => s),
  },
  {
    name: 'list_chats',
    fr: 'FR8',
    description:
      'Conversations in this project, most recently active first, each with its message count, last activity, status (running while the agent answers) and the start of its last message.',
    input: { type: 'object', properties: {} },
    run: (ctx) => ctx.chats.list(),
  },
  {
    name: 'get_chat',
    fr: 'FR8',
    description: 'One conversation with its messages: quotes, mentions, the skill used, and the tools the agent called.',
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    positional: ['id'],
    run: (ctx, i) => ctx.chats.get(i.id),
  },
  {
    name: 'new_chat',
    fr: 'FR8',
    description: 'Start a conversation with an agent, optionally about one composition.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        engine: ENGINE,
        model: MODEL,
        provider: PROVIDER,
        composition: S.composition,
        title: { type: 'string' },
        mode: {
          enum: ['compose', 'edit'],
          description:
            'Experiment, for a small model (DeepSeek or a provider key): only get_composition, patch_composition and a cut edit_elements, with a short system prompt. compose lists the motion components (place them, key what they expose, time them); edit lists the media (shots, trims, cutaways, music, subtitles; no code, shapes or motion)',
        },
      },
    },
    run: (ctx, i) =>
      ctx.chats.create(
        {
          engine: i.engine || (i.provider ? 'api' : ENGINES.api.available().ok ? 'api' : 'deepseek'),
          model: i.model,
          provider: i.provider,
          ...(i.mode ? { mode: i.mode } : {}),
        },
        i.composition,
        i.title,
      ),
  },
  {
    name: 'chat_send',
    fr: 'FR8',
    unlocked: true,
    description:
      'Send a message in a conversation and let the agent answer. quotes point at an earlier message, a moment of a composition (t, optionally a circled region in composition pixels and the layers in it) or an example; refs are @-mentions (composition, asset, scene, track, layer, example, note, template, reference, media; a linked codebase by name, or a file in one as code "<codebase>/<path>"), and a ref with focus is the tab the person has open; skill invokes a /skill. With background the reply is returned at once and fills in as the agent works (follow it with get_chat).',
    mutates: true,
    input: {
      type: 'object',
      required: ['chat', 'text'],
      properties: {
        chat: { type: 'string' },
        text: { type: 'string' },
        skill: { type: 'string', pattern: '^[a-z0-9-]{1,64}$' },
        engine: ENGINE,
        model: MODEL,
        provider: PROVIDER,
        refs: {
          type: 'array',
          items: {
            type: 'object',
            required: ['kind', 'id'],
            properties: {
              kind: {
                enum: [
                  'composition',
                  'scene',
                  'track',
                  'layer',
                  'asset',
                  'example',
                  'template',
                  'note',
                  'reference',
                  'media',
                  'codebase',
                  'code',
                  'site',
                  'document',
                  'token',
                  'rule',
                ],
              },
              id: { type: 'string' },
              scene: { type: 'string' },
              composition: { type: 'string', description: 'For a note: the composition it is on' },
              label: { type: 'string' },
              focus: { type: 'boolean', description: 'The tab the person had open when writing' },
            },
          },
        },
        quotes: {
          type: 'array',
          items: {
            type: 'object',
            required: ['kind'],
            properties: {
              kind: { enum: ['message', 'moment', 'example', 'note'] },
              message: { type: 'string' },
              excerpt: { type: 'string' },
              composition: { type: 'string' },
              t: S.t,
              to: S.t,
              region: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } } },
              layers: { type: 'array', items: { type: 'string' } },
              id: { type: 'string' },
            },
          },
        },
        background: S.background,
        stream: {
          type: 'boolean',
          description:
            'Over HTTP: answer with the reply as it is made, as an AI SDK UI message stream (server-sent events: text parts, and a tool part per MOGA operation the agent runs). Elsewhere it is ignored.',
        },
      },
    },
    run: async (ctx, i) => {
      const streaming = i.stream && ctx.surface === 'http';
      const r = await ctx.chats.send({ ...i, background: streaming || background(ctx, i) } as Parameters<Context['chats']['send']>[0]);
      if (streaming) return new UIStream(ctx.chats.stream(r.chat.id));
      return { chat: r.chat.id, reply: r.reply };
    },
  },
  {
    name: 'stop_chat',
    writes: true,
    fr: 'FR8',
    description: "Stop the agent's answer in a conversation.",
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    positional: ['id'],
    run: (ctx, i) => ctx.chats.stop(i.id),
  },
  {
    name: 'answer_agent',
    writes: true,
    fr: 'FR8',
    description:
      'Answer what the agent asked in a conversation: before doing something your Claude Code or Codex settings do not allow by themselves (a command, an edit), allow or not; or, when it asked questions (the ask has questions), answers. The turn goes on once answered.',
    input: {
      type: 'object',
      required: ['chat', 'ask', 'allow'],
      properties: {
        chat: { type: 'string' },
        ask: { type: 'string', description: 'The id of the question (an ask event of chat_send).' },
        allow: { type: 'boolean', description: 'For questions: true when answered, false to skip them all (the agent then decides for itself).' },
        answers: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description:
            "For questions: each question's text → the labels picked (several comma-separated) or the person's own words. A question left out was skipped.",
        },
      },
    },
    run: (ctx, i) => ctx.chats.answer(i.chat, i.ask, i.allow, i.allow ? i.answers : undefined),
  },
  {
    name: 'rename_chat',
    fr: 'FR8',
    description: 'Give a conversation a new title.',
    mutates: true,
    input: { type: 'object', required: ['id', 'title'], properties: { id: { type: 'string' }, title: { type: 'string', minLength: 1 } } },
    positional: ['id', 'title'],
    run: (ctx, i) => ctx.chats.rename(i.id, i.title),
  },
  {
    name: 'delete_chat',
    destructive: true,
    fr: 'FR8',
    description: 'Delete a conversation.',
    mutates: true,
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    positional: ['id'],
    run: (ctx, i) => {
      ctx.chats.remove(i.id);
      return { removed: i.id };
    },
  },
];
