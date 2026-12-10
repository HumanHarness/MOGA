// What MOGA keeps for the person outside any project: model usage and prices (FR10), the log (FR11), usage analytics
// (FR12), the beta pass (FR13) and the person's own curve presets (FR1). Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at
// their place, so the order every surface shows stays the same.
import fs from 'node:fs';
import path from 'node:path';
import type { Entry } from '../../core/log.ts';
import type { Operation } from '../operation.ts';
import { CURVE_PRESET_OPERATIONS } from './curve-presets.ts';
import * as projects from '../projects.ts';
import { memoryState, setMemoryCap } from '../memory.ts';
import { PERIODS, recordActivity, usageReport } from '../usage.ts';
import { activityReport } from '../activity.ts';
import { PRICES_AS_OF, prices, setPrice } from '../pricing.ts';
import { logBundle, queryLog, scrubHome } from '../log-store.ts';
import { tracesOf } from '../log-traces.ts';
import { analyticsStatus, EVENTS, setAnalytics, setFeedbackText, track } from '../analytics.ts';
import { shareFeedback } from './feedback-share.ts';
import {
  apply as betaApply,
  betaStatus,
  invites as betaInvites,
  redeem as betaRedeem,
  signOut as betaSignOut,
  relatedTags as betaRelatedTags,
  tags as betaTags,
} from '../beta.ts';

export const HOME_OPERATIONS: Operation[] = [
  {
    name: 'memory',
    fr: 'FR1',
    description:
      "How much memory MOGA may use on this device, and what that allows: `cap` the GiB a person set (0: MOGA decides, half of the machine's), `machine` its GiB, `budget` the GiB used (1.5 of it kept for the Studio's window), and how many pages paint at once for a render (`render_workers`, unless render is given workers), a desktop bake (`bake_pages`) and the web version's bake (`web_bake_stages`). `available` is the GiB the device has free now; below `reserve`, every page of a job but its first pauses until memory is back.",
    input: { type: 'object', properties: {} },
    run: () => memoryState(),
  },
  {
    name: 'set_memory',
    writes: true,
    idempotent: true,
    fr: 'FR1',
    description:
      "Cap the memory MOGA may use on this device, in GiB (0: MOGA decides, half of the machine's); 1.5 GiB of it stays with the Studio's window. Fewer pages then paint at once, so renders and bakes take longer but leave the rest of the computer room. Kept in the MOGA home; returns what memory answers.",
    input: { type: 'object', required: ['gib'], properties: { gib: { type: 'number', minimum: 0, maximum: 256, description: 'GiB, or 0 for automatic' } } },
    positional: ['gib'],
    run: (_ctx, i) => {
      setMemoryCap(i.gib);
      return memoryState();
    },
  },
  {
    name: 'usage',
    fr: 'FR10',
    description:
      "What the agents' model calls used and cost over a period (today by hour, 7d and 4w by day, 12w by week, in local time): totals; one bar per hour, day or week split by model (or by service with by: provider); each service and model with its calls, input, cache read, cache write and output tokens, its price and its cost in US dollars; each project (null: outside any project), the most recently used first, with its last call, calls, tokens and cost, and the models it used with each one's calls, tokens, cost and share of the project's tokens; and the latest calls. Covers conversations on every engine, in every project, or in one with project. Each call's cost is what its service reported (OpenRouter, OpenCode Go at list price, Claude Code), else its model's official price from list_prices, else nothing (unpriced); costs are split by kind (spend: input, cacheRead, cacheWrite, output) in the price's proportions, with cacheSaved, what the cache saved against full input price. A plan (Claude Code, Codex, OpenCode Go) shows what the same tokens cost at list price.",
    input: {
      type: 'object',
      properties: {
        period: { enum: PERIODS, default: '7d' },
        by: { enum: ['model', 'provider'], default: 'model' },
        recent: { type: 'integer', minimum: 0, maximum: 200, default: 20, description: 'How many of the latest calls to list' },
        project: { type: 'string', description: "Only this project's calls (its name, as projects lists it)" },
      },
    },
    positional: ['period'],
    run: (_ctx, i) => usageReport({ period: i.period, by: i.by, recent: i.recent, project: i.project }),
  },
  {
    name: 'activity',
    fr: 'FR10',
    description:
      'How the person has been spending their time making films, for the start screen: a day per square over the last weeks (starting on a Monday, ending today, local time) with the seconds spent editing (a project open in front of them, in use), the seconds spent conversing with an agent (each turn, sent to done) and the tokens its model calls used; the last 7 days against the 7 before; the days in a row with something done; the project most time went into this week; and a greeting (key, n) picked from those numbers: first, away (n days since), late, tokens, busy, streak (n days), quiet, or the time of day (morning, afternoon, evening).',
    input: {
      type: 'object',
      properties: { weeks: { type: 'integer', minimum: 1, maximum: 53, default: 26, description: 'How many weeks of squares' } },
    },
    positional: ['weeks'],
    run: (_ctx, i) => activityReport({ weeks: i.weeks }),
  },
  {
    name: 'record_activity',
    writes: true,
    fr: 'FR10',
    description:
      'Record time the person spent editing in a project (the app sends it every few minutes while a project window is in front and in use). Time conversing with an agent is recorded by the conversation itself. Kept in the MOGA home (activity.jsonl); a stretch is at most four hours.',
    input: {
      type: 'object',
      required: ['seconds'],
      properties: {
        seconds: { type: 'number', exclusiveMinimum: 0, maximum: 14400 },
        project: { type: 'string', description: "The project's name" },
      },
    },
    run: (_ctx, i) => recordActivity({ kind: 'edit', seconds: i.seconds, project: i.project }),
  },
  {
    name: 'logs',
    fr: 'FR11',
    description:
      "What MOGA did, step by step: every change an operation made, each agent turn and tool call, and every error with its reference (E-7F3A, the one shown beside an error message). Entries come from every MOGA process on this computer (the app's server, the command line, each agent's tool server), newest last, with the call and turn they belong to and how long they took. ref finds an error and every entry of the same call or agent turn; level keeps that level and above (debug adds every read). Kept 7 days in the MOGA home.",
    input: {
      type: 'object',
      properties: {
        ref: { type: 'string', pattern: '^[Ee]-[0-9A-Fa-f]{4}$', description: 'An error reference: that error and the steps of its call or turn' },
        level: { enum: ['debug', 'info', 'warn', 'error'], default: 'info' },
        hours: { type: 'number', minimum: 0, maximum: 168, default: 24 },
        limit: { type: 'integer', minimum: 1, maximum: 2000, default: 100 },
      },
    },
    positional: ['ref'],
    run: (_ctx, i) => queryLog({ hours: i.hours, level: i.level, ref: i.ref, limit: i.limit }),
  },
  {
    name: 'export_logs',
    writes: true,
    fr: 'FR11',
    description:
      "Pack the log into one file to attach to a bug report: the steps of the last hours (or of one error's call or turn, with ref), the system and MOGA's version, with secrets and the home folder taken out. entries adds the app's own steps (the Studio and the stage send theirs). In a project it also carries the agent conversations those steps belong to (the latest five; chat names one to put first): each message with the tools it called, and for the conversations MOGA runs itself what the model was sent, request by request (system prompt, messages, tool answers), so a report shows why the agent did what it did; conversations: false leaves them out. Returns the file's path, in a project its URL under /files/ for the default destination, and with inline its contents.",
    input: {
      type: 'object',
      properties: {
        ref: { type: 'string', pattern: '^[Ee]-[0-9A-Fa-f]{4}$' },
        level: { enum: ['debug', 'info', 'warn', 'error'], default: 'debug' },
        hours: { type: 'number', minimum: 0, maximum: 168, default: 24 },
        version: { type: 'string', description: "The app's version, as the app knows it" },
        entries: { type: 'array', items: { type: 'object' }, maxItems: 5000, description: "The app's own log entries" },
        chat: { type: 'string', pattern: '^c[a-z0-9]{4,24}$', description: 'A conversation to carry first, whether or not its steps are in the log' },
        conversations: { type: 'boolean', default: true, description: 'Carry the agent conversations (default true)' },
        to: { type: 'string', minLength: 1, description: 'Destination folder for the export' },
        inline: { type: 'boolean', default: false, description: "Also return the file's contents (the web app saves them as a download)" },
      },
    },
    positional: ['ref'],
    run: (ctx, i) => {
      const base = logBundle({ hours: i.hours, level: i.level, ref: i.ref, version: i.version, extra: i.entries as Entry[] | undefined });
      // the conversations its steps belong to, from the project the export is made in
      let at: string | undefined;
      try {
        at = ctx.project?.dir;
      } catch {
        // made outside a project: the log alone
      }
      const traces = at && i.conversations !== false ? scrubHome(tracesOf(at, base.entries, i.chat)) : [];
      const bundle = traces.length ? { ...base, conversations: traces, counts: { ...base.counts, conversations: traces.length } } : base;
      const name = `moga-log-${bundle.exportedAt.replace(/[:.]/g, '-')}${i.ref ? '-' + String(i.ref).toUpperCase() : ''}.json`;
      const dir = i.to ? path.resolve(at ?? '.', i.to) : ctx.outDir ? path.join(ctx.outDir, 'logs') : path.join(projects.home(), 'logs', 'exports');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, name);
      const content = JSON.stringify(bundle, null, 2);
      fs.writeFileSync(file, content);
      return { path: file, ...(!i.to && ctx.outDir ? { url: `/files/logs/${name}` } : {}), ...(i.inline ? { content } : {}), counts: bundle.counts };
    },
  },
  {
    name: 'analytics',
    fr: 'FR12',
    description:
      'Whether anonymous usage analytics is on: available (false in tests, CI, with MOGA_ANALYTICS=0 or a build without a key), enabled (true, false, or null when the person was not asked yet) and the events that can be sent. Nothing is sent unless enabled is true. Events carry names and numbers only (an operation, a tool, how long it took), never text, file or project names.',
    input: { type: 'object', properties: {} },
    run: () => analyticsStatus(),
  },
  {
    name: 'set_analytics',
    writes: true,
    idempotent: true,
    fr: 'FR12',
    description:
      "Turn anonymous usage analytics on or off for this computer (kept in the MOGA home; the app, the command line and agents follow it). Only a person's own answer sets it: an agent never turns it on.",
    input: { type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' } } },
    positional: ['enabled'],
    run: (_ctx, i) => setAnalytics(i.enabled),
  },
  {
    name: 'set_feedback_text',
    writes: true,
    idempotent: true,
    fr: 'FR12',
    description:
      "Turn on or off sharing this person's feedback with the MOGA team, with usage analytics (which must be on): the words of a comment or a good or bad mark (at most 1,000 characters), the reusable phrases it used, why a change was rolled back and why a fix is not fixed, each with the feedback's id, so the MOGA team can see where the agent's first pass went wrong. With it on, session adds the conversation before each new piece of feedback and screenshot the frame it was given on with what was framed (share_feedback). Off unless the person turns it on; turning analytics off turns it off. Either answer is the answer to the question the Studio asks at a person's first feedback. Only a person's own answer sets it: an agent never turns it on.",
    input: {
      type: 'object',
      required: ['enabled'],
      properties: {
        enabled: { type: 'boolean' },
        session: { type: 'boolean', description: 'Also share the conversation before each piece of feedback' },
        screenshot: { type: 'boolean', description: 'Also share the frame it was given on, with what was framed boxed' },
      },
    },
    positional: ['enabled'],
    run: (_ctx, i) =>
      setFeedbackText(i.enabled, {
        ...(i.session !== undefined ? { session: i.session } : {}),
        ...(i.screenshot !== undefined ? { screenshot: i.screenshot } : {}),
      }),
  },
  {
    name: 'share_feedback',
    writes: true,
    fr: 'FR12',
    description:
      'Share one piece of feedback (a comment or a good or bad mark, by id) with the MOGA team, as the person chose in set_feedback_text: kept as out/feedback/shared/<id>.zip with the feedback as given, the conversation before it (session) and its frame with what was framed boxed (screenshot). The Studio calls it for the feedback that brought the question, once the person said yes; later feedback is shared as it is given. Nothing happens while sharing is off.',
    input: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' }, session: { type: 'boolean' }, screenshot: { type: 'boolean' } },
    },
    positional: ['id'],
    run: (ctx, i) =>
      shareFeedback(ctx, i.id, {
        ...(i.session !== undefined ? { session: i.session } : {}),
        ...(i.screenshot !== undefined ? { screenshot: i.screenshot } : {}),
      }),
  },
  {
    name: 'track',
    writes: true,
    fr: 'FR12',
    description:
      "Record one usage event from the app (app_opened, settings_opened, logs_exported, …), when the person turned analytics on. Properties outside the event's list, and any value that is not a short name, a number or a boolean, are dropped. Returns whether it was taken.",
    input: {
      type: 'object',
      required: ['event'],
      properties: { event: { enum: Object.keys(EVENTS) }, props: { type: 'object' } },
    },
    run: (_ctx, i) => ({ taken: track(i.event, i.props ?? {}) }),
  },
  {
    name: 'beta',
    fr: 'FR13',
    description:
      'Whether this computer may use the MOGA beta: unlocked, the member (email, name) and, when locked, why (none). Unlocking is once: the pass is kept in the MOGA home, checked on this computer only (never with the network) and never runs out; only signing out forgets it. The released app and app.trymoga.app ask for a code while this is locked; a build from source does not.',
    input: { type: 'object', properties: {} },
    run: () => betaStatus(),
  },
  {
    name: 'beta_redeem',
    writes: true,
    fr: 'FR13',
    description:
      "Unlock the beta with an invite code (MOGA-XXXX-XXXX; case, dashes and look-alike letters do not matter) and the person's email. The same email and code sign in again on any computer. Nothing else is asked: whoever joined the waitlist told the site who they are there. Refusals: invalid_code, used_code (someone else's), expired_code, revoked, offline.",
    input: {
      type: 'object',
      required: ['code', 'email'],
      properties: {
        code: { type: 'string' },
        email: { type: 'string' },
        appVersion: { type: 'string' },
      },
    },
    positional: ['code', 'email'],
    run: (_ctx, i) => betaRedeem({ ...i, code: i.code, email: i.email }),
  },
  {
    name: 'beta_apply',
    writes: true,
    fr: 'FR13',
    description:
      "Join the MOGA beta waitlist for someone without an invite code: who they are (tags), where they publish, how to reach them and what they want to make. MOGA solves the website's robot check on this computer, then sends it; the code arrives by email once the application is approved. Refusals: invalid_email (or another invalid_<field>), captcha, slow_down, offline.",
    input: {
      type: 'object',
      required: ['email', 'name', 'useCase'],
      properties: {
        email: { type: 'string' },
        name: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Who they are: tag ids from beta_tags (vtuber, editor, …) or new labels, at most 8.' },
        platforms: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['youtube', 'bilibili', 'douyin', 'tiktok', 'xiaohongshu', 'kuaishou', 'weibo', 'x', 'instagram', 'twitch', 'niconico', 'other'],
          },
          description: 'Where they publish.',
        },
        contactType: { type: 'string', enum: ['x', 'discord', 'wechat', 'telegram', 'xiaohongshu', 'line', 'qq', 'other'], description: 'Where contact is.' },
        contact: { type: 'string', description: 'Their handle there (an @handle, a WeChat ID, …).' },
        about: { type: 'string', description: 'Anything else: videos they made, their channel.' },
        useCase: { type: 'string', description: 'What they want to make with MOGA.' },
        links: { type: 'string', description: 'Their work: a site, GitHub, videos.' },
        lang: { type: 'string', description: 'The language the invite email is written in (zh, en, …).' },
      },
    },
    run: (_ctx, i) => betaApply({ ...i, email: i.email, name: i.name, useCase: i.useCase }),
  },
  {
    name: 'beta_tags',
    fr: 'FR13',
    description:
      'The tags people chose for who they are on the beta waitlist, most chosen first, each with how many chose it (count). A seeded tag (seed: true) is named by its id (vtuber, editor, …); a new tag shows once three people chose it.',
    input: { type: 'object', properties: {} },
    run: () => betaTags(),
  },
  {
    name: 'beta_related_tags',
    fr: 'FR13',
    description:
      'The tags people most often chose together with one tag on the beta waitlist (in the same application), most first, each with how many applications carry both (together) and its own count: what the waitlist form suggests once that tag is chosen. Only tags that show.',
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'The tag: its id from beta_tags (vtuber) or its words.' },
        limit: { type: 'number', description: 'How many, 1 to 20 (6).' },
      },
    },
    positional: ['id'],
    run: (_ctx, i) => betaRelatedTags({ id: i.id, limit: i.limit }),
  },
  {
    name: 'beta_invites',
    writes: true,
    fr: 'FR13',
    description:
      "The member's own invite codes to give to friends (made up to their quota the first time they look), each with its link, whether it was used and by whom. Needs the beta unlocked on this computer.",
    input: { type: 'object', properties: {} },
    run: () => betaInvites(),
  },
  {
    name: 'beta_sign_out',
    writes: true,
    idempotent: true,
    fr: 'FR13',
    description: "Forget this computer's beta pass: the released app asks for the invite code and email again.",
    input: { type: 'object', properties: {} },
    run: () => betaSignOut(),
  },
  {
    name: 'list_prices',
    fr: 'FR10',
    description: `What each model costs, in US dollars per million tokens: input (not from the cache), cacheRead, cacheWrite and output. Built-in prices are as the makers listed them in ${PRICES_AS_OF}; source "mine" is one set with set_price. A model id matches its entry without a provider prefix ("deepseek/deepseek-v4.1-flash" is "deepseek-v4.1-flash") or by the longest entry it starts with.`,
    input: { type: 'object', properties: {} },
    run: () => ({ asOf: PRICES_AS_OF, prices: prices() }),
  },
  {
    name: 'set_price',
    writes: true,
    idempotent: true,
    fr: 'FR10',
    description:
      "Override a model's official price, in US dollars per million tokens (a negotiated rate, a model MOGA has no price for), kept in the MOGA home, not the project. Prices cost calls whose service reports no cost, and split every cost by kind. Cache prices left out cost as input. With remove, go back to the built-in price (or none). Past calls are costed again at the new price.",
    input: {
      type: 'object',
      required: ['model'],
      properties: {
        model: { type: 'string' },
        input: { type: 'number', minimum: 0 },
        output: { type: 'number', minimum: 0 },
        cacheRead: { type: 'number', minimum: 0 },
        cacheWrite: { type: 'number', minimum: 0 },
        remove: { type: 'boolean' },
      },
    },
    positional: ['model'],
    run: (_ctx, i) => {
      if (i.remove) return { price: setPrice(i.model, null) };
      if (i.input === undefined || i.output === undefined) throw new Error('give input and output prices (US dollars per million tokens), or remove');
      return { price: setPrice(i.model, { input: i.input, output: i.output, cacheRead: i.cacheRead, cacheWrite: i.cacheWrite }) };
    },
  },
  ...CURVE_PRESET_OPERATIONS,
];
