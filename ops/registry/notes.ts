// Feedback on a composition as threads (FR7): leaving it, answering it, marking it fixed, the person's verdict, the
// trail an agent reads before it changes a composition, and each reader's inbox of what is new to them (ops/inbox.ts,
// docs/decisions/sync.md#inbox). Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at
// their place, so the order every surface shows stays the same.
import crypto from 'node:crypto';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { feedbackTags, noteOnField as ON } from '../../core/note-rpc.ts';
import type { Note } from '../../core/types.ts';
import { checkShape, feedbackShape, pathOf, type FeedbackShape, type FeedbackTime, type Target } from '../../core/feedback-targets.ts';
import type { Context } from '../context.ts';
import { asNote, fixOf, lookIn, hiddenFrom, onFeedback, readerKind, statusOf, trackElements, worldIn } from '../feedback.ts';
import { feedbackVersion, opening, recallFeedback } from './feedback-recall.ts';
import * as history from '../history.ts';
import { feedbackState, inbox, listFeedbackTags, listNotes, markRead, reply, waitFeedback, whoOf, withIds } from '../inbox.ts';
import { Library, type Example } from '../library.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { checkOn, oneSubject } from '../note-on.ts';
import { MG } from '../project.ts';
import { keepOf, trail } from '../trail.ts';
import { S } from './inputs.ts';
import { tsxOf } from './tsx-read.ts';
import { coded } from '../../core/error-code.ts';
import { keepNoteFrames } from './note-frames.ts';

/** One piece of feedback on a composition (or, with on, on another library item), changed by fn and saved; writing on
 * it reads it, so what one wrote never comes back to them as news. */
function onNote(ctx: Context, at: { composition?: string; on?: string }, id: string, fn: (n: Example) => void): Note {
  oneSubject(at);
  if (at.composition) there(ctx, at.composition);
  const n = onFeedback(ctx.project, at.on ? { on: at.on } : { composition: at.composition }, id, fn);
  markRead(ctx.project, whoOf(ctx), [id]);
  return n;
}
/** What a note is on, by its id, for a reader who may see it. */
function subjectOfNote(ctx: Context, id: string) {
  let e: Example | undefined;
  try {
    e = new Library(ctx.project).example(id);
  } catch {
    // said below, in a note's words
  }
  if (!e || (!e.composition && !e.on) || hiddenFrom(e, readerKind(whoOf(ctx)))) throw new Error(`note ${id} not found`);
  return e.on ? { on: e.on } : { composition: e.composition };
}
function personOnly(ctx: Context) {
  if (ctx.surface === 'mcp' || ctx.by) throw new Error('only a person can settle or tag feedback');
}

function tagText(value: string) {
  if (!value.trim()) throw new Error('a feedback tag needs text');
  return value.trim();
}

/** A composition that is not there, in JSON or in TSX, says so. */
function there(ctx: Context, composition: string) {
  if (!tsxOf(ctx, { composition })) ctx.project.get('compositions', composition);
}
/** Only the subject a note operation was given. */
const subjectOf = (i: { composition?: string; on?: string }) => (i.on ? { on: i.on as string } : { composition: i.composition as string });
const opNamed = (name: string) => [...NOTE_OPERATIONS, ...NOTE_THREAD_OPERATIONS].find((o) => o.name === name)!;

/** add_note on a library item that is not a composition (ops/note-on.ts): on its own clock and in its own pixels, with
 * no elements, tracks or anchor (an item has no versions of its own to place it by). */
function noteOnItem(ctx: Context, item: string, i: RpcInput<'add_note'>, me: ReturnType<typeof whoOf>): Note {
  const on = checkOn(ctx.project, item);
  if (i.element || i.elements?.length || i.track)
    throw new Error('a note on a library item takes no element or track: it is about the item, its moment or its region');
  const t = i.t !== undefined ? +i.t.toFixed(3) : undefined;
  const to = t !== undefined && i.to !== undefined && i.to > t ? +i.to.toFixed(3) : undefined;
  const e: Example = {
    id: 'n' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'),
    scope: to !== undefined ? 'range' : 'frame',
    on,
    ...(i.region ? { region: i.region } : {}),
    ...(t !== undefined ? { t } : {}),
    ...(to !== undefined ? { from: t, to } : {}),
    note: i.text,
    author: i.author || (me.kind === 'agent' ? 'agent' : 'human'),
    by: me,
    status: 'open',
    ...(i.held && me.kind === 'person' ? { held: true } : {}),
    ...(i.verdict ? { verdict: i.verdict } : {}),
    ...(i.tags?.length ? { tags: [...new Set(i.tags.map(tagText))] } : {}),
    ...(i.mentions?.length ? { mentions: [...new Set(i.mentions)] } : {}),
    ...(i.refines ? { refines: i.refines } : {}),
    ...(i.about ? { about: history.get(ctx.project, i.about).id } : {}),
    createdAt: new Date().toISOString(),
  };
  new Library(ctx.project).save(e);
  markRead(ctx.project, me, [e.id]);
  return asNote(e);
}

/** Where a note on a composition is anchored: the clock of the element it is about, else of the nested composition on
 * screen at t (in a TSX composition, its own); each element and the track it names must be there. Elements of a TSX
 * composition are named by their path after its id (`card/plate`). */
function clockOf(
  ctx: Context,
  composition: string,
  element: string | undefined,
  elements: string[],
  track: string | undefined,
  t: number,
): { start: number; id?: string } {
  if (tsxOf(ctx, { composition })) {
    const world = worldIn(ctx.project, composition);
    for (const l of [...(element ? [element] : []), ...elements])
      if (!world.element(l)) throw coded('element/missing', { id: l }, `element "${l}" is not in ${composition}`);
    if (track) throw new Error(`${composition} is in TSX and has no tracks: name its elements`);
    return element ? { start: world.element(element)!.start } : { start: 0 };
  }
  const c = ctx.project.compiled({ composition });
  const on = element ? MG.timedOf(c, element) : MG.groupAtTime(c, t);
  if (!on) throw coded('element/missing', { id: element }, `element "${element}" is not in ${composition}`);
  for (const l of elements) if (!MG.timedOf(c, l)) throw coded('element/missing', { id: l }, `element "${l}" is not in ${composition}`);
  if (track && !trackElements(ctx.project, composition, track).length) throw new Error(`no element in ${composition} is on track "${track}"`);
  return { start: on.start, id: (on as { id?: string }).id };
}

/** Reading feedback and leaving it. */
export const NOTE_OPERATIONS: Operation[] = [
  rpcOperation('list_feedback_tags', {
    fr: 'FR7',
    description:
      'Distinct feedback tags visible to you in this project, including closed discussions and library items. Suggest new wording in your own message. Only a person applies it.',
    run: (ctx) => listFeedbackTags(ctx),
  }),
  rpcOperation('list_notes', {
    fr: 'FR7',
    description:
      "The review notes on one composition, or on every one, each with its id, time, element (if it is on one), what else it points at (mentions: element:<composition>/<id>, note:<id>, …; a media:<path> picture is a reference to look at and match, a skill:<name> a skill to read and follow), text, who wrote it (by: a person or an agent, their account, device and program), status, whose move it is (awaiting: person or agent; none once closed) and how many of its messages you have not read (unread), the frame as it was when written with its region boxed (frames: a stretch's first and last; look { example: <id> } shows them), and where it points (where: the moment and frame, the nested composition on screen and the time in it, what it is about and each element's type, name, JSON Pointer, nesting and time; over a stretch the part of it the element is in, on the film's clock (inRange), and for a moment or that part, the time on the element's own clock, where its keyframes are (own); the same the Studio's agent is given). q finds notes by their words and their replies' (full-text, Chinese also by pinyin). Before changing a composition read trail instead: it adds what each fix changed and the person's verdict on it. inbox gives only what is new to you and marks it read.",
    positional: ['composition'],
    run: (ctx, i) => {
      oneSubject(i, false);
      if (i.composition) there(ctx, i.composition);
      return listNotes(ctx, i);
    },
  }),
  {
    name: 'inbox',
    fr: 'FR7',
    writes: true,
    description:
      "What is new for you in the review notes since you last looked: notes a person (or another agent) opened, replied to, reopened or accepted while you worked, each with only the new messages (new; fresh: the note itself is new), who wrote each (from: person or agent; who: their name or program and device), where it is (composition, t, element; where: the same full location list_notes gives) and whose move it is (awaiting). Newest first; reading marks them read (peek: leave them unread). Call it after a batch of edits, and whenever an edit's answer says inbox: n; wait_feedback waits for the next. Answer a note with note { id, text } (or resolve: true once fixed), then go on. all: the past inbox, every note with its whole thread, read or not; q finds notes by their words.",
    input: {
      type: 'object',
      properties: {
        composition: { ...S.composition, description: 'Only notes on this composition' },
        on: { ...ON, description: 'Only notes on this library item (kind:name)' },
        q: { type: 'string', description: 'Words the note or its replies hold (full-text)' },
        all: { type: 'boolean', description: 'The past inbox: every note, read or not, open or closed, with its thread' },
        peek: { type: 'boolean', description: 'Do not mark what is shown as read' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Most notes (default 20)' },
      },
    },
    run: (ctx, i) => {
      if (i.composition) there(ctx, i.composition);
      return history.exclusive(ctx.project, () => inbox(ctx, i));
    },
  },
  {
    name: 'wait_feedback',
    fr: 'FR7',
    writes: true,
    description:
      "Wait for a person's feedback: returns as soon as a note has something new for you (a new note, a reply, a fix reopened or accepted), with what inbox gives (and marks it read), or after seconds with timeout: true and no notes. Call it when your work is done and you are waiting on the person, then answer what came and wait again. seconds: default 50 (under most clients' 60 s limit on a call), at most 600.",
    input: {
      type: 'object',
      properties: {
        composition: { ...S.composition, description: 'Only feedback on this composition' },
        on: { ...ON, description: 'Only feedback on this library item (kind:name)' },
        seconds: { type: 'integer', minimum: 1, maximum: 600, description: 'Most seconds to wait (default 50)' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Most notes (default 20)' },
      },
    },
    run: (ctx, i) => {
      if (i.composition) there(ctx, i.composition);
      oneSubject(i, false);
      const scope = { ...(i.composition ? { composition: i.composition } : {}), ...(i.on ? { on: i.on } : {}), ...(i.limit ? { limit: i.limit } : {}) };
      return waitFeedback(ctx, i, () => history.exclusive(ctx.project, () => inbox(ctx, scope)));
    },
  },
  rpcOperation('hand_feedback', {
    fr: 'FR7',
    writes: true,
    description:
      'A person hands the notes they kept for a batch (add_note held) over: every held note (on one composition, or ids) shows at once, as new, so wait_feedback returns the whole batch. to chat hands them to the built-in agent alone, into its chat; no agent outside MOGA sees those.',
    run: (ctx, i) => {
      if (i.composition) there(ctx, i.composition);
      return history.exclusive(ctx.project, async () => {
        const lib = new Library(ctx.project);
        const held = lib
          .examples({ ...(i.composition ? { composition: i.composition } : {}), ...(i.on ? { on: i.on } : {}), all: true })
          .filter((e) => e.held && (!i.ids?.length || i.ids.includes(e.id)));
        // no agent could see it, so none has read it: it comes to each as new
        for (const e of held) {
          delete e.held;
          if (i.to === 'chat') e.toChat = true;
          lib.save(e);
        }
        return { handed: held.length, ids: held.map((e) => e.id) };
      });
    },
  }),
  rpcOperation('edit_held_note', {
    fr: 'FR7',
    writes: true,
    description:
      'A person rewords a note they kept for a batch (add_note held) before handing it over: no agent has seen it, so its words and mentions change in place. A handed note keeps its words; follow it up with note id instead.',
    run: (ctx, i) =>
      history.exclusive(ctx.project, async () => {
        const lib = new Library(ctx.project);
        const e = lib.example(i.id);
        if (!e.held) throw new Error(`${i.id} is not a held note: only a note kept for a batch is reworded`);
        e.note = i.text;
        if (i.mentions?.length) e.mentions = [...new Set(i.mentions)];
        else delete e.mentions;
        lib.save(e);
        return { id: e.id };
      }),
  }),
  rpcOperation('feedback_state', {
    fr: 'FR7',
    idempotent: true,
    description:
      "What the Studio's 交给 Agent shows: the agents waiting in wait_feedback now (their program), and which of the person's handed notes on a composition an agent has read.",
    run: (ctx, i) => {
      oneSubject(i);
      if (i.composition) there(ctx, i.composition);
      return feedbackState(ctx.project, i);
    },
  }),
  rpcOperation('mark_read', {
    fr: 'FR7',
    writes: true,
    idempotent: true,
    description:
      'Mark review notes read (or unread again, unread: true) for you: by ids, or every note of a composition, or every note. inbox marks what it shows read by itself; this is for notes read elsewhere, or to keep one for later.',
    run: (ctx, i) =>
      history.exclusive(ctx.project, async () => {
        const ids: string[] = i.ids?.length
          ? i.ids
          : i.composition || i.on || i.all
            ? (await listNotes(ctx, i.composition ? { composition: i.composition } : i.on ? { on: i.on } : {})).map((n) => n.id)
            : [];
        if (!ids.length) throw new Error('give ids, a composition, on, or all: true');
        return { marked: markRead(ctx.project, whoOf(ctx), ids, { unread: !!i.unread }), unread: !!i.unread };
      }),
  }),
  rpcOperation('add_note', {
    fr: 'FR7',
    description:
      'Leave a review note at a moment, or on a stretch from t to `to` (and optionally an element, several elements, or a track). In place of composition, on puts it on any other library item (kind:name: a reference video, a picture or sound under media/, an asset, a component, a skill, a rule, a code file): t..to are then that item\'s own seconds (a video or a sound; leave t out for the whole item) and region its own pixels. People write here; agents read open notes and fix them. Returns the note with its id: reply_note adds to its thread, resolve_note closes it. verdict "good" or "bad" makes the note a case of the person\'s taste: distill turns good and bad cases into rules.',
    mutates: true,
    run: (ctx, i) => {
      oneSubject(i);
      const me = whoOf(ctx);
      // The documented CLI --verdict is an explicit personal action like tag_note. Ordinary CLI
      // messages keep their agent attribution. An author string never grants a different role.
      if (i.verdict && ctx.surface === 'cli' && !ctx.by && !i.author) me.kind = 'person';
      if ((i.tags?.length || i.verdict || (i.author && i.author !== 'agent')) && (ctx.by || me.kind === 'agent'))
        throw new Error('only a person can tag, judge or name a human author when leaving feedback');
      if (i.on) return noteOnItem(ctx, i.on, i, me);
      if (!i.composition || i.t === undefined) throw new Error('a note on a composition takes t: the moment it is about');
      const elements: string[] = [...new Set(i.elements ?? [])];
      const on = clockOf(ctx, i.composition, i.element, elements, i.track, i.t);
      const t = +i.t.toFixed(3);
      const to = i.to !== undefined && i.to > i.t ? +i.to.toFixed(3) : undefined;
      // where it sits is the composition's it is in, not the film's: it follows that composition when it moves, and
      // knows the version it was said about, so a later change shows it may be out of date
      const e: Example = {
        id: 'n' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'),
        scope: to !== undefined ? 'range' : 'frame',
        composition: i.composition,
        ...(i.element ? { layer: i.element } : {}),
        ...(elements.length ? { layers: elements } : {}),
        ...(i.track ? { track: i.track } : {}),
        ...(i.region ? { region: i.region } : {}),
        t,
        ...(to !== undefined ? { from: t, to } : {}),
        note: i.text,
        author: i.author || (me.kind === 'agent' ? 'agent' : 'human'),
        by: me,
        status: 'open',
        ...(i.held && me.kind === 'person' ? { held: true } : {}),
        ...(i.verdict ? { verdict: i.verdict } : {}),
        ...(i.tags?.length ? { tags: [...new Set(i.tags.map(tagText))] } : {}),
        ...(i.mentions?.length ? { mentions: [...new Set(i.mentions)] } : {}),
        ...(i.refines ? { refines: i.refines } : {}),
        ...(i.about ? { about: history.get(ctx.project, i.about).id } : {}),
        createdAt: new Date().toISOString(),
        snapshot: undefined,
        anchor: { offset: +(i.t - on.start).toFixed(3), version: history.checkpoint(ctx.project), ...(i.element || on.id === undefined ? {} : { in: on.id }) },
      };
      delete e.snapshot;
      if (i.targets) {
        const given = { targets: i.targets as Target[], time: (i.time as FeedbackTime | undefined) ?? { clock: { t, ...(to !== undefined ? { to } : {}) } } };
        checkShape(given, i.composition);
        Object.assign(e, given);
      }
      const nodes = [...new Set([...(i.node ? [i.node as string] : []), ...((i.nodes as string[] | undefined) ?? [])])];
      if (nodes.length && !i.element) throw new Error('node names a node of a layer: give element, the layer it is in');
      Object.assign(e, withKeys(feedbackShape(e, lookIn(ctx.project, i.composition)), i.composition, i.keys, !!i.element));
      // nodes of the element's graph: a target each after the element's, whose time the note follows
      if (nodes.length && e.targets) e.targets = [...e.targets, ...nodes.map((n) => ({ node: `${pathOf(i.composition, i.element!)}/${n}` }))];
      opening(ctx.project, e, me);
      new Library(ctx.project).save(e);
      markRead(ctx.project, me, [e.id]);
      if (i.frame) keepNoteFrames(ctx, e);
      return asNote(e);
    },
  }),
];

/** Answering feedback, the person's verdict, and the trail. */
export const NOTE_THREAD_OPERATIONS: Operation[] = [
  rpcOperation('resolve_note', {
    idempotent: true,
    fr: 'FR7',
    description:
      "Mark a review note fixed, saying what was changed: the answer joins the note's thread with the change that made the fix (commit; default the latest change), and the note waits for the person's review_note.",
    mutates: true,
    run: (ctx, i) =>
      onNote(ctx, i, i.id, (note) => {
        if (note.closeReason === 'not_planned') throw new Error('reopen this discussion before reporting a fix');
        const commit = i.commit ?? history.head(ctx.project)?.id;
        const me = whoOf(ctx);
        note.thread = [...withIds(note.thread), reply(me, i.resolution || '改好了', { ...(commit ? { commit } : {}), status: 'resolved' })];
        // an agent closing what an agent opened (a question, a finding) is done; a fix for a person waits for their review
        const own = me.kind === 'agent' && (note.by?.kind ?? (note.author === 'agent' ? 'agent' : 'person')) === 'agent';
        delete note.closeReason;
        Object.assign(note, {
          status: 'resolved',
          ...(own ? { closeReason: 'resolved' } : { review: 'waiting' }),
          ...(i.resolution ? { resolution: i.resolution } : {}),
        });
      }),
  }),
  rpcOperation('set_note_status', {
    fr: 'FR7',
    description: 'A person closes feedback as resolved (default) or not_planned, or reopens it with open. Only resolving accepts a fix awaiting review.',
    mutates: true,
    run: (ctx, i) => {
      personOnly(ctx);
      if (i.status === 'open' && i.reason) throw new Error('reopening takes no close reason');
      return onNote(ctx, i, i.id, (note) => {
        const closeReason = i.status === 'resolved' ? (i.reason ?? 'resolved') : undefined;
        const waiting = note.review === 'waiting';
        if (statusOf(note) === i.status && !waiting) {
          if (i.reason && i.reason !== (note.closeReason ?? 'resolved')) throw new Error('reopen before changing the close reason');
          return;
        }
        note.status = i.status;
        note.thread = [...withIds(note.thread), { ...reply(whoOf(ctx), '', { status: i.status }), ...(closeReason ? { closeReason } : {}) }];
        if (closeReason) note.closeReason = closeReason;
        else delete note.closeReason;
        if (closeReason === 'resolved') {
          Object.assign(note, fixOf(note));
          if (waiting) {
            note.review = 'accepted';
            if (i.composition) note.keep = keepOf(ctx.project, i.composition, note.thread);
          }
        } else if (waiting) delete note.review;
      });
    },
  }),
  rpcOperation('tag_note', {
    fr: 'FR7',
    description: 'Add or remove one feedback tag without changing the discussion, its verdict, selection or Taste.',
    mutates: true,
    idempotent: true,
    run: (ctx, i) => {
      personOnly(ctx);
      const tag = tagText(i.tag);
      return onNote(ctx, i, i.id, (note) => {
        const tags = new Set(note.tags);
        if (i.remove) tags.delete(tag);
        else tags.add(tag);
        if (tags.size) note.tags = [...tags];
        else delete note.tags;
      });
    },
  }),
  {
    name: 'note',
    fr: 'FR7',
    description:
      "Leave feedback at a moment t or over a stretch ending at `to`, optionally about elements or a track. Only a person adds tags or a verdict. Agents can suggest tags in their own message. Give id to reply in the discussion. With resolve, describe the fix and optionally name its commit (default latest) for the person's review. Use search kind note to find feedback and trail to read discussions.",
    mutates: true,
    input: {
      type: 'object',
      properties: {
        composition: S.composition,
        on: ON,
        id: { type: 'string', description: 'A note to answer or resolve (its id is enough); leave out to leave a new one' },
        text: { type: 'string', minLength: 1, description: 'What the note or the reply says; with resolve, what was changed' },
        resolve: { type: 'boolean', description: 'With id: mark the note fixed' },
        commit: { type: 'string', description: 'With resolve: the change that made the fix (default the latest)' },
        t: S.t,
        to: { type: 'number', minimum: 0, description: 'End of the stretch a new note is about (seconds)' },
        element: { type: 'string', description: 'The element (or nested composition) a new note is about' },
        elements: { type: 'array', items: { type: 'string' }, description: 'The elements it is about, when several were picked together' },
        track: { type: 'string', description: 'The track it is about: an asset name or an inline element id' },
        region: {
          type: 'object',
          required: ['x', 'y', 'w', 'h'],
          properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number', minimum: 0 }, h: { type: 'number', minimum: 0 } },
          description: "A region of the frame a new note is about (composition pixels; with on, the picture's or video's own)",
        },
        verdict: { enum: ['good', 'bad'] },
        tags: feedbackTags,
        refines: { type: 'string', description: 'The id of a vaguer note or example this one makes precise' },
      },
    },
    run: (ctx, i) => {
      oneSubject(i, !i.id);
      if (i.id && (i.tags?.length || i.verdict)) throw new Error('suggest tags in the reply text, only a person can tag or judge feedback');
      const on = i.id && !i.composition && !i.on ? subjectOfNote(ctx, i.id) : subjectOf(i);
      if (i.id && i.resolve) return opNamed('resolve_note').run(ctx, { ...on, id: i.id, resolution: i.text, commit: i.commit });
      if (i.id) {
        if (!i.text) throw new Error('give text: the reply');
        return opNamed('reply_note').run(ctx, { ...on, id: i.id, text: i.text });
      }
      if ((i.t === undefined && !i.on) || !i.text) throw new Error('a new note takes t and text (or give id to answer one)');
      const { id: _id, resolve: _r, commit: _c, ...add } = i;
      return opNamed('add_note').run(ctx, add);
    },
  },
  rpcOperation('reply_note', {
    fr: 'FR7',
    description: "Add to a note's thread: a follow-up, a question, or why something was done.",
    mutates: true,
    run: (ctx, i) =>
      onNote(ctx, i, i.id, (note) => {
        note.thread = [...withIds(note.thread), reply(whoOf(ctx), i.text, { mentions: i.mentions })];
      }),
  }),
  rpcOperation('seen_rebuilt', {
    idempotent: true,
    fr: 'FR7',
    description:
      'A person opened feedback about an element that was removed and made again (docs/decisions/feedback.md §6): the rebuilt mark on each of its targets that is there again goes. Agents leave it for the person.',
    mutates: true,
    run: (ctx, i) => {
      const w = i.composition ? worldIn(ctx.project, i.composition) : undefined;
      // there again, of the kind it was said about (core/feedback-place.ts thingOf)
      const there = (path: string, kind?: string) => {
        const e = w?.element(path.slice(path.indexOf('/') + 1));
        return !!e && (kind === undefined || kind === e.kind);
      };
      return onNote(ctx, i, i.id, (note) => {
        if (!note.targets) return;
        note.targets = note.targets.map((g) =>
          'element' in g && g.removed && there(g.element, g.kind) ? { element: g.element, ...(g.kind ? { kind: g.kind } : {}) } : g,
        );
      });
    },
  }),
  rpcOperation('judge_feedback', {
    fr: 'FR7',
    description:
      'A person records a reason, tags or a choice for one version in the discussion. Keeps the discussion status, tags on the feedback and Taste unchanged. Read with recall_feedback.',
    mutates: true,
    run: (ctx, i) => {
      personOnly(ctx);
      if (!i.tags?.length && !i.selection) throw new Error('give tags or a selection for this version');
      if (!i.text.trim()) throw new Error('say why you chose or judged this version');
      const me = whoOf(ctx);
      // Like add_note --verdict, this CLI command is an explicit personal action.
      if (ctx.surface === 'cli') me.kind = 'person';
      const composition = i.composition;
      const tags = [...new Set(i.tags?.map(tagText))];
      return onNote(ctx, i, i.id, (note) => {
        const at = feedbackVersion(ctx.project, note, composition, i.version ?? history.checkpoint(ctx.project));
        const judgement = { ...at, ...(tags.length ? { tags } : {}), ...(i.selection ? { selection: i.selection } : {}) };
        note.thread = [...withIds(note.thread), { ...reply(me, i.text), judgement }];
      });
    },
  }),
  {
    name: 'recall_feedback',
    fr: 'FR7',
    description:
      'Read the original feedback, the latest explicit human judgement or choice (reply for a particular one), and the current composition. Each saved version gives its source files or says unavailable. Tags do not imply a judgement.',
    input: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', minLength: 1, description: 'Feedback id from list_notes' },
        reply: { type: 'string', minLength: 1, description: 'A judgement id, including the feedback id for an opening verdict' },
      },
    },
    positional: ['id'],
    run: (ctx, i) => recallFeedback(ctx.project, ctx.by ? 'chat' : readerKind(whoOf(ctx)), i.id, i.reply),
  },
  rpcOperation('review_note', {
    fr: 'FR7',
    description:
      "The person's verdict on a fix. accepted: the note is done, and what its fixes changed is kept (each value with the one it replaced); an agent can no longer set those back. not_fixed: the note opens again, and text says what is still wrong.",
    mutates: true,
    run: (ctx, i) =>
      onNote(ctx, i, i.id, (note) => {
        personOnly(ctx);
        if (note.closeReason === 'not_planned') throw new Error('reopen this discussion before reviewing a fix');
        note.thread = [
          ...withIds(note.thread),
          {
            ...reply(whoOf(ctx), i.text ?? '', { status: i.verdict === 'accepted' ? 'accepted' : 'open', mentions: i.mentions }),
            ...(i.verdict === 'accepted' ? { closeReason: 'resolved' as const } : {}),
          },
        ];
        delete note.closeReason;
        if (i.verdict === 'accepted')
          Object.assign(note, {
            status: 'resolved',
            closeReason: 'resolved',
            review: 'accepted',
            ...(i.composition ? { keep: keepOf(ctx.project, i.composition, note.thread || []) } : {}),
            ...fixOf(note),
          });
        else Object.assign(note, { status: 'open', review: 'rejected' });
      }),
  }),
  {
    name: 'trail',
    fr: 'FR7',
    description:
      'Read this before changing a composition: every note as a thread (what the person said, what each fix changed field by field, their verdict, follow-ups) and the values accepted fixes set. Move forward from it: do not undo an earlier fix on your own; when the person asks for an older value, do it.',
    input: { type: 'object', required: ['composition'], properties: { composition: S.composition } },
    positional: ['composition'],
    run: (ctx, i) => trail(ctx.project, i.composition, readerKind(whoOf(ctx))),
  },
];

/** Picked keyframes as targets, one per element and value, first: the time follows them unless an element was named. */
function withKeys(s: FeedbackShape, home: string, keys: { element: string; value: string; t: number }[] | undefined, element: boolean): FeedbackShape {
  if (!keys?.length) return s;
  const by = new Map<string, Extract<Target, { keys: string }>>();
  for (const k of keys) {
    const id = `${k.element}\u0000${k.value}`;
    const g = by.get(id) ?? { keys: pathOf(home, k.element), value: k.value, at: [] };
    g.at!.push(+k.t.toFixed(3));
    by.set(id, g);
  }
  const ks = [...by.values()].map((g) => ({ ...g, at: [...new Set(g.at)].sort((a, b) => a - b) }));
  const time = 'from' in s.time && element ? { ...s.time, from: s.time.from + ks.length } : { from: 0 };
  return { targets: [...ks, ...s.targets], time };
}
