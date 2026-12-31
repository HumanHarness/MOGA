// Conversations (FR8): the skills a message can invoke, and the chats themselves (list, open, start, send, stop,
// answer an agent's question, rename, delete). Part of the operation registry (DP6): ops/registry.ts lists these in
// OPERATIONS at their place, so the order every surface shows stays the same.
import { ORCH } from '../../core/chat-turn-rpc.ts';
import { S, UIStream, background } from './inputs.ts';
import { liveAbandon, liveAsk, liveShow, liveStop, liveUnknown } from '../live-sync.ts';
import type { Context } from '../context.ts';
import { skillsOf } from '../refs.ts';
import { ENGINES } from '../../agent/engines.ts';
import { readOrchestration, writeOrchestration } from '../../agent/orchestrate.ts';
import { operations, rpcOperation, type Operation } from '../operation.ts';
import { estimateTokens } from '../../agent/context-usage.ts';
import { toolset } from '../../agent/toolset.ts';
import { chatContext } from '../../agent/chat-context.ts';
import { alwaysPart, isPointed } from '../../agent/composition-index.ts';
import { projectNow } from '../../agent/project-now.ts';
import { quoteParts } from '../../agent/quote-parts.ts';
import type { Quote, Ref } from '../../agent/chat.ts';

const orch = (ctx: Context, i: { orchestrator?: string }) =>
  i.orchestrator || ctx.chats.outside(readOrchestration().assignments?.engine ?? (ENGINES.api.available().ok ? 'api' : 'deepseek'));

export const CHAT_OPERATIONS: Operation[] = [
  rpcOperation('list_skills', {
    fr: 'FR8',
    description:
      'What "/name" in a chat message asks the agent to do: MOGA\'s skills (skills/) and the project\'s own (<project>/skills/), each with its name and description. A message names one as /name at its start.',
    run: (ctx) => skillsOf(ctx).map(({ body: _b, ...s }) => s),
  }),
  rpcOperation('list_chats', {
    fr: 'FR8',
    description:
      'Conversations in this project, most recently active first, each with its message count, last activity, status (running while the agent answers) and the start of its last message; an assignment names its orchestrator (parent).',
    run: (ctx) => ctx.chats.list(),
  }),
  rpcOperation('get_chat', {
    fr: 'FR8',
    description:
      'One conversation with its messages: quotes, mentions, the skill used, and the tools the agent called. When a message sent to its home device may or may not have run (that device stopped mid-turn), also waiting (that message\'s id), state "unknown" and the commits that landed under it: read them before chat_send with confirm runs it again.',
    positional: ['id'],
    run: (ctx, i) => {
      const c = liveShow(ctx.project.dir, ctx.chats.get(i.id));
      const doubt = liveUnknown(ctx.project.dir, i.id);
      return doubt ? { ...c, ...doubt } : c;
    },
  }),
  rpcOperation('new_chat', {
    fr: 'FR8',
    description: 'Start a conversation with an agent, optionally about one composition.',
    mutates: true,
    run: (ctx, i) => {
      const engine = i.engine || (i.provider ? 'api' : ENGINES.api.available().ok ? 'api' : 'deepseek');
      if (i.mode === 'orchestrate' && engine !== 'api' && engine !== 'deepseek')
        throw new Error('an orchestrator plans with DeepSeek or a model service: engine deepseek or api');
      return ctx.chats.create(
        {
          engine,
          model: i.model,
          provider: i.provider,
          ...(i.mode === 'orchestrate' ? { orchestrator: true } : i.mode ? { mode: i.mode } : {}),
        },
        i.composition,
        i.title,
      );
    },
  }),
  rpcOperation('chat_send', {
    fr: 'FR8',
    unlocked: true,
    description:
      'Send a message in a conversation and let the agent answer. quotes point at an earlier message, a moment of a composition (t, optionally a circled region in composition pixels and the layers in it) or an example; refs are @-mentions (composition, asset, component by project tag, scene, track, layer, example, note, template, reference, media; a linked codebase by name, or a file in one as code "<codebase>/<path>"), and a ref with focus is the tab the person has open; skill invokes a /skill. While the agent is still answering, the message steers its turn (or with queue waits for its own), and comes back as the message itself. With background the reply is returned at once and fills in as the agent works (follow it with get_chat). To an orchestrator, the message is split and handed to assignments, which run at once; it can take another message while they run, and stop_chat on it stops them all.',
    mutates: true,
    run: async (ctx, i) => {
      const streaming = i.stream && ctx.surface === 'http';
      // live sync: a chat whose session lives on another device runs there; here it waits, shown by get_chat
      const away = liveAsk(ctx.project.dir, ctx.chats.get(i.chat), i);
      if ('confirmed' in away) return { chat: i.chat, waiting: away.confirmed, home: ctx.chats.get(i.chat).home?.name ?? '' };
      if ('ask' in away) return streaming ? new UIStream(ctx.chats.stream(i.chat)) : { chat: i.chat, waiting: away.ask.id, home: away.ask.home.name };
      // what waited for the home device (offline) is carried into this turn, run here
      if (away.carried.length) i = { ...i, text: [...away.carried, i.text].join('\n\n') };
      const r = await ctx.chats.send({ ...i, background: streaming || background(ctx, i) } as Parameters<Context['chats']['send']>[0]);
      if (streaming) return new UIStream(ctx.chats.stream(r.chat.id));
      return { chat: r.chat.id, reply: r.reply };
    },
  }),
  rpcOperation('chat_context', {
    fr: 'FR8',
    description:
      "How full a conversation's context is, and what fills it: used and window (tokens; measured: the engine's own count of the model's latest request, else estimated from the text), windowFrom (engine, model, or guess), compactAt (past it an api conversation is compacted before the next turn), and parts, largest first: system (the system prompt and how-to notes), tools (function definitions an api conversation sends), input (what the person wrote), skills, quotes, references (@-mentions), composition (the composition's index and pick lists), summary (a compacted past), replies, thinking, tool-calls (each tool's calls and answers, by tool). Each part is estimated from its text and scaled to the measured total. With chat, cost too: what the conversation cost so far in US dollars from the usage ledger (as the usage page counts it: what the service reported, else at the official price; a subscription's calls at what they would cost on a key), its own and, for an orchestrator, its assignments' (count and cost), with how many calls had no price. Without chat: what a new conversation with engine (and model) starts with.",
    idempotent: true,
    positional: ['chat'],
    run: (ctx, i) =>
      chatContext(
        ctx.chats,
        i.chat,
        (sent?: string[], mode?: Parameters<typeof toolset>[3]) => {
          const all = operations().map((o) => ({ name: o.name, description: o.description, inputSchema: o.input }));
          return all.length ? estimateTokens(JSON.stringify(toolset(all, '', sent, mode).functions())) : 0;
        },
        i.engine ? { engine: i.engine, ...(i.model ? { model: i.model } : {}), ...(i.provider ? { provider: i.provider } : {}) } : undefined,
      ),
  }),
  rpcOperation('prompt_preview', {
    fr: 'FR8',
    description:
      "What the agent reads for each quote and @-mention of a message not yet sent, as chat_send would give it now: a moment or stretch with where it is and each element in it (its time in the film, its part of a stretch, and that part on its own clock), a note with its trail, a mentioned asset or composition as described. quotes and refs answer in the order given; parts cuts each quoted moment's words into its time, region, elements and keyframes, and also is what every message carries by itself: the composition as it is now, or the project when it is on none. The Studio shows each on its chip's hover; over MCP it shows what a message you write will carry.",
    idempotent: true,
    run: (ctx, i) => {
      const c = i.chat ? ctx.chats.get(i.chat) : undefined;
      const composition = c?.composition ?? i.composition;
      const given = (i.quotes ?? []) as Quote[];
      const quotes = given.map((q) => ctx.chats.quotePart(c?.messages ?? [], q));
      return {
        quotes,
        parts: given.map((q, k) => quoteParts(ctx.project, q, quotes[k]!)),
        also: composition ? alwaysPart(ctx.project, composition, isPointed(i), true) : projectNow(ctx.project),
        refs: (i.refs ?? []).map((r) => ctx.chats.refPart(r as Ref, composition)),
      };
    },
  }),
  rpcOperation('stop_chat', {
    writes: true,
    fr: 'FR8',
    description: "Stop the agent's answer in a conversation.",
    positional: ['id'],
    // live sync: a turn running on the chat's home device is stopped there
    // a message whose home went silent mid-turn, or whose outcome is unknown, is given up on first (never run again)
    run: (ctx, i) =>
      liveAbandon(ctx.project.dir, i.id)
        ? { stopped: true, on: 'home', abandoned: true }
        : liveStop(ctx.project.dir, ctx.chats.get(i.id))
          ? { stopped: true, on: 'home' }
          : ctx.chats.stop(i.id),
  }),
  rpcOperation('withdraw_message', {
    writes: true,
    fr: 'FR8',
    description: 'Take back a message sent while the agent was answering (steering or queued), before the agent reads it.',
    run: (ctx, i) => ctx.chats.withdraw(i.chat, i.message),
  }),
  {
    name: 'create_assignment',
    fr: 'FR8',
    writes: true,
    description:
      'Start an assignment: a MOGA chat of its own that does one part of the work in the mode given (compose: from motion components; edit: from footage, pictures and sound; design: anything), at once beside the others. Start several, then wait_assignments for their reports. text is its whole instructions. owns: element ids it alone may change while it is open.',
    input: {
      type: 'object',
      required: ['title', 'mode', 'text'],
      properties: {
        orchestrator: ORCH,
        title: { type: 'string' },
        brief: { type: 'string' },
        mode: { enum: ['compose', 'edit', 'design'] },
        text: { type: 'string' },
        forward: { type: 'boolean', description: "Pass on the orchestrator's last message from the person, with text after it" },
        composition: S.composition,
        owns: { type: 'array', items: { type: 'string' } },
      },
    },
    // from here (not the orchestrator's own call) the text is the instructions, unless forward passes on its person's message
    run: async (ctx, { orchestrator, ...a }) => {
      const o = orch(ctx, { orchestrator });
      return { orchestrator: o, ...(await ctx.chats.createAssignment(o, { forward: false, ...a } as Parameters<Context['chats']['createAssignment']>[1])) };
    },
  },
  {
    name: 'wait_assignments',
    fr: 'FR8',
    description:
      "Wait until the assignments (every open one, or those named) end their turns, at most seconds (default 240, at most 600); answers with each one's report since the last wait and the ones still working (wait again for those).",
    input: {
      type: 'object',
      properties: { orchestrator: ORCH, chats: { type: 'array', items: { type: 'string' } }, seconds: { type: 'number' } },
    },
    run: (ctx, i) => ctx.chats.waitAssignments(orch(ctx, i), { chats: i.chats, seconds: i.seconds }),
  },
  {
    name: 'send_to_assignment',
    fr: 'FR8',
    writes: true,
    description:
      "Send an orchestrator's assignment its next instructions, as the orchestrator would (it reports back when done); a resolved one is reopened, one still working reads them before its next step. To talk to an assignment yourself, use chat_send.",
    input: {
      type: 'object',
      required: ['chat', 'text'],
      properties: { orchestrator: ORCH, chat: { type: 'string' }, text: { type: 'string' } },
    },
    run: (ctx, i) => ctx.chats.sendToAssignment(orch(ctx, i), i.chat, i.text),
  },
  rpcOperation('orchestration', {
    fr: 'FR8',
    description:
      "Whether the Studio offers orchestrators (on: an experimental mode, off by default), and the model an orchestrator's assignments answer with and how much it thinks (Settings): none is the orchestrator's own model.",
    run: () => readOrchestration(),
  }),
  rpcOperation('set_orchestration', {
    fr: 'FR8',
    writes: true,
    idempotent: true,
    description:
      "Turn orchestrators on or off in the Studio (on; an experimental mode, off by default: a conversation is one chat), and set the model new assignments answer with (engine deepseek, api, claude or codex; model; provider for api) and how much it thinks (off, low, medium, high); same: true goes back to the orchestrator's own model. Kept in the MOGA home, not the project.",
    run: (_ctx, i) => {
      const kept = readOrchestration();
      const offered = (i.on ?? kept.on) ? { on: true } : {};
      const was = kept.assignments ?? {};
      const thinking = i.thinking === undefined ? was.thinking : i.thinking === 'default' ? undefined : i.thinking;
      const model = i.same ? {} : { engine: i.engine ?? was.engine, model: i.model ?? was.model, provider: i.provider ?? was.provider };
      const assignments = Object.fromEntries(Object.entries({ ...model, thinking }).filter(([, v]) => v !== undefined));
      // only what was given changes: turning it on keeps the model, setting the model keeps it on
      writeOrchestration({ ...offered, ...(Object.keys(assignments).length ? { assignments } : {}) });
      return readOrchestration();
    },
  }),
  {
    name: 'list_assignments',
    fr: 'FR8',
    description:
      "An orchestrator's assignments, most recently active first: chat, title, brief, mode, composition, status (working, idle, error, resolved), owns and the start of its last report. status defaults to every one not resolved; q finds words in the title, brief or anything said in it.",
    input: {
      type: 'object',
      properties: {
        orchestrator: ORCH,
        status: { enum: ['open', 'working', 'idle', 'error', 'resolved', 'all'] },
        mode: { enum: ['compose', 'edit', 'design'] },
        composition: S.composition,
        q: { type: 'string' },
      },
    },
    run: (ctx, { orchestrator, ...f }) => ctx.chats.assignments(orch(ctx, { orchestrator }), f),
  },
  {
    name: 'read_assignment',
    fr: 'FR8',
    description: "One of an orchestrator's assignments in full: what it was asked, its last report, and the fields it changed (where, not the values).",
    input: { type: 'object', required: ['chat'], properties: { orchestrator: ORCH, chat: { type: 'string' } } },
    run: (ctx, i) => ctx.chats.readAssignment(orch(ctx, i), i.chat),
  },
  rpcOperation('resolve_assignment', {
    fr: 'FR8',
    writes: true,
    description: "Resolve an orchestrator's assignment whose part is done (it leaves the list and gives up the elements it owns), or reopen one (reopen).",
    run: (ctx, i) => ctx.chats.resolveAssignment(orch(ctx, i), i.chat, !!i.reopen),
  }),
  rpcOperation('answer_agent', {
    writes: true,
    fr: 'FR8',
    description:
      'Answer what the agent asked in a conversation: before doing something your Claude Code or Codex settings do not allow by themselves (a command, an edit), allow or not; or, when it asked questions (the ask has questions), answers. The turn goes on once answered.',
    run: (ctx, i) => ctx.chats.answer(i.chat, i.ask, i.allow, i.allow ? i.answers : undefined),
  }),
  rpcOperation('rename_chat', {
    fr: 'FR8',
    description: 'Give a conversation a new title.',
    mutates: true,
    positional: ['id', 'title'],
    run: (ctx, i) => ctx.chats.rename(i.id, i.title),
  }),
  rpcOperation('delete_chat', {
    destructive: true,
    fr: 'FR8',
    description: 'Delete a conversation.',
    mutates: true,
    positional: ['id'],
    run: (ctx, i) => {
      ctx.chats.remove(i.id);
      return { removed: i.id };
    },
  }),
];
