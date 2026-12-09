// Feedback on a composition as threads (FR7): leaving it, answering it, marking it fixed, the person's verdict, the
// trail an agent reads before it changes a composition, and each reader's inbox of what is new to them (ops/inbox.ts,
// docs/decisions/sync.md#inbox). Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at
// their place, so the order every surface shows stays the same.
import crypto from 'node:crypto';
import type { Note } from '../../core/types.ts';
import type { Context } from '../context.ts';
import { asNote, fixOf, onFeedback, readerKind, statusOf, trackElements } from '../feedback.ts';
import * as history from '../history.ts';
import { feedbackState, inbox, listNotes, markRead, reply, waitFeedback, whoOf, withIds } from '../inbox.ts';
import { Library, type Example } from '../library.ts';
import { type Operation } from '../operation.ts';
import { checkOn, oneSubject } from '../note-on.ts';
import { MG } from '../project.ts';
import { keepOf, trail } from '../trail.ts';
import { S } from './inputs.ts';

/** One piece of feedback on a composition (or, with on, on another library item), changed by fn and saved; writing on
 * it reads it, so what one wrote never comes back to them as news. */
function onNote(ctx: Context, at: { composition?: string; on?: string }, id: string, fn: (n: Example) => void): Note {
  oneSubject(at);
  if (at.composition) ctx.project.get('compositions', at.composition); // a composition that is not there says so
  const n = onFeedback(ctx.project, at.on ? { on: at.on } : { composition: at.composition }, id, fn);
  markRead(ctx.project, whoOf(ctx), [id]);
  return n;
}
/** The library item a note is on (ops/note-on.ts): every feedback operation takes it in place of composition. */
const ON = {
  type: 'string',
  description:
    'In place of composition: the library item the note is on, as kind:name: reference:<video path>, media:<picture or sound path>, asset:<name>, component:<tag>, skill:<name>, rule:<id>, code:<id>',
};
/** Only the subject a note operation was given. */
const subjectOf = (i: { composition?: string; on?: string }) => (i.on ? { on: i.on as string } : { composition: i.composition as string });
const opNamed = (name: string) => [...NOTE_OPERATIONS, ...NOTE_THREAD_OPERATIONS].find((o) => o.name === name)!;

/** add_note on a library item that is not a composition (ops/note-on.ts): on its own clock and in its own pixels, with
 * no elements, tracks or anchor (an item has no versions of its own to place it by). */
function noteOnItem(ctx: Context, i: Record<string, any>): Note {
  const on = checkOn(ctx.project, i.on);
  if (i.element || i.elements?.length || i.track)
    throw new Error('a note on a library item takes no element or track: it is about the item, its moment or its region');
  const t = i.t !== undefined ? +i.t.toFixed(3) : undefined;
  const to = t !== undefined && i.to !== undefined && i.to > t ? +i.to.toFixed(3) : undefined;
  const me = whoOf(ctx);
  const e: Example = {
    id: 'n' + Date.now().toString(36) + crypto.randomBytes(1).toString('hex'),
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
    ...(i.mentions?.length ? { mentions: [...new Set(i.mentions as string[])] } : {}),
    ...(i.refines ? { refines: i.refines } : {}),
    ...(i.about ? { about: history.get(ctx.project, i.about).id } : {}),
    createdAt: new Date().toISOString(),
  };
  new Library(ctx.project).save(e);
  markRead(ctx.project, me, [e.id]);
  return asNote(e);
}

/** Reading feedback and leaving it. */
export const NOTE_OPERATIONS: Operation[] = [
  {
    name: 'list_notes',
    fr: 'FR7',
    description:
      "The review notes on one composition, or on every one, each with its id, time, element (if it is on one), what else it points at (mentions: element:<composition>/<id>, note:<id>, …), text, who wrote it (by: a person or an agent, their account, device and program), status, whose move it is (awaiting: person or agent; none once closed) and how many of its messages you have not read (unread), and where it points (where: the moment and frame, the nested composition on screen and the time in it, what it is about and each element's type, name, JSON Pointer, nesting and time; the same the Studio's agent is given). q finds notes by their words and their replies' (full-text, Chinese also by pinyin). Before changing a composition read trail instead: it adds what each fix changed and the person's verdict on it. inbox gives only what is new to you and marks it read.",
    input: {
      type: 'object',
      properties: {
        composition: { ...S.composition, description: 'Only the notes on this composition (default: every composition and library item)' },
        on: { ...ON, description: 'Only the notes on this library item (kind:name)' },
        status: { enum: ['open', 'resolved'], description: 'Only open or only resolved notes (default: both)' },
        q: { type: 'string', description: 'Words the note or its replies hold' },
        unread: { type: 'boolean', description: 'Only notes with messages you have not read' },
        awaiting: { enum: ['person', 'agent'], description: "Only notes waiting for that side's move" },
      },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      oneSubject(i, false);
      if (i.composition) ctx.project.get('compositions', i.composition);
      return listNotes(ctx, i);
    },
  },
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
      if (i.composition) ctx.project.get('compositions', i.composition);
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
      if (i.composition) ctx.project.get('compositions', i.composition);
      oneSubject(i, false);
      const scope = { ...(i.composition ? { composition: i.composition } : {}), ...(i.on ? { on: i.on } : {}), ...(i.limit ? { limit: i.limit } : {}) };
      return waitFeedback(ctx, i, () => history.exclusive(ctx.project, () => inbox(ctx, scope)));
    },
  },
  {
    name: 'hand_feedback',
    fr: 'FR7',
    writes: true,
    description:
      'A person hands the notes they kept for a batch (add_note held) over: every held note (on one composition, or ids) shows at once, as new, so wait_feedback returns the whole batch. to chat hands them to the built-in agent alone, into its chat; no agent outside MOGA sees those.',
    input: {
      type: 'object',
      properties: {
        composition: { ...S.composition, description: 'Only the notes on this composition' },
        on: { ...ON, description: 'Only the notes on this library item (kind:name)' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Only these notes (one sent on its own)' },
        to: { type: 'string', enum: ['agents', 'chat'], description: 'agents (default): every agent; chat: the built-in agent only, in its chat' },
      },
    },
    run: (ctx, i) => {
      if (i.composition) ctx.project.get('compositions', i.composition);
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
  },
  {
    name: 'feedback_state',
    fr: 'FR7',
    idempotent: true,
    description:
      "What the Studio's 交给 Agent shows: the agents waiting in wait_feedback now (their program), and which of the person's handed notes on a composition an agent has read.",
    input: { type: 'object', properties: { composition: S.composition, on: ON } },
    run: (ctx, i) => {
      oneSubject(i);
      if (i.composition) ctx.project.get('compositions', i.composition);
      return feedbackState(ctx.project, subjectOf(i));
    },
  },
  {
    name: 'mark_read',
    fr: 'FR7',
    writes: true,
    idempotent: true,
    description:
      'Mark review notes read (or unread again, unread: true) for you: by ids, or every note of a composition, or every note. inbox marks what it shows read by itself; this is for notes read elsewhere, or to keep one for later.',
    input: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'The notes' },
        composition: { ...S.composition, description: 'Every note on this composition' },
        on: { ...ON, description: 'Every note on this library item (kind:name)' },
        all: { type: 'boolean', description: 'Every note in the project' },
        unread: { type: 'boolean', description: 'Mark them unread instead' },
      },
    },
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
  },
  {
    name: 'add_note',
    fr: 'FR7',
    description:
      'Leave a review note at a moment, or on a stretch from t to `to` (and optionally an element, several elements, or a track). In place of composition, on puts it on any other library item (kind:name: a reference video, a picture or sound under media/, an asset, a component, a skill, a rule, a code file): t..to are then that item\'s own seconds (a video or a sound; leave t out for the whole item) and region its own pixels. People write here; agents read open notes and fix them. Returns the note with its id: reply_note adds to its thread, resolve_note closes it. verdict "good" or "bad" makes the note a case of the person\'s taste: distill turns good and bad cases into rules.',
    mutates: true,
    input: {
      type: 'object',
      required: ['text'],
      properties: {
        composition: S.composition,
        on: ON,
        t: { ...S.t, description: 'Time in seconds (required with composition; with on, leave out for the whole item)' },
        to: { type: 'number', minimum: 0, description: 'End of the stretch the note is about (seconds); leave out for one moment.' },
        text: { type: 'string', minLength: 1, description: 'What the note says' },
        element: { type: 'string', description: 'The element (or nested composition) the note is about' },
        elements: { type: 'array', items: { type: 'string' }, description: 'The elements it is about, when several were picked together' },
        track: { type: 'string', description: 'The track it is about: an asset name (every element showing it) or an inline element id' },
        region: {
          type: 'object',
          required: ['x', 'y', 'w', 'h'],
          properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number', minimum: 0 }, h: { type: 'number', minimum: 0 } },
          description: "A region drawn on the frame it is about (composition pixels; with on, the picture's or video's own pixels)",
        },
        author: { type: 'string', default: 'human', description: 'Who wrote it' },
        held: { type: 'boolean', description: "A person's note kept for a batch: no agent sees it until hand_feedback hands the batch over" },
        refines: { type: 'string', description: 'The id of a vaguer note or example this one makes precise (an agent naming the asset a person meant)' },
        about: { type: 'string', description: 'The id of the change (commit) this feedback is about: a person writing on a step of the history' },
        verdict: { enum: ['good', 'bad'], description: 'good: keep doing this; bad: never again' },
        mentions: {
          type: 'array',
          items: { type: 'string' },
          description:
            "What else the note points at (a person's @ in the Studio), each kind:id: element:<composition>/<id>, composition:<name>, note:<id>, example:<id>, reference:<path>, media:<path>, asset:<name>",
        },
      },
    },
    run: (ctx, i) => {
      oneSubject(i);
      if (i.on) return noteOnItem(ctx, i);
      if (i.t === undefined) throw new Error('a note on a composition takes t: the moment it is about');
      const c = ctx.project.compiled({ composition: i.composition });
      // its clock: the element's it is about, else the nested composition on screen at t
      const on = i.element ? (MG.layerOf(c, i.element) ?? MG.groupOf(c, i.element)) : MG.groupAtTime(c, i.t);
      if (!on) throw new Error(`element "${i.element}" is not in ${i.composition}`);
      const elements: string[] = [...new Set((i.elements ?? []) as string[])];
      for (const l of elements) if (!MG.layerOf(c, l) && !MG.groupOf(c, l)) throw new Error(`element "${l}" is not in ${i.composition}`);
      if (i.track && !trackElements(ctx.project, i.composition, i.track).length) throw new Error(`no element in ${i.composition} is on track "${i.track}"`);
      const t = +i.t.toFixed(3);
      const to = i.to !== undefined && i.to > i.t ? +i.to.toFixed(3) : undefined;
      const me = whoOf(ctx);
      // where it sits is the composition's it is in, not the film's: it follows that composition when it moves, and
      // knows the version it was said about, so a later change shows it may be out of date
      const e: Example = {
        id: 'n' + Date.now().toString(36) + crypto.randomBytes(1).toString('hex'),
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
        ...(i.mentions?.length ? { mentions: [...new Set(i.mentions as string[])] } : {}),
        ...(i.refines ? { refines: i.refines } : {}),
        ...(i.about ? { about: history.get(ctx.project, i.about).id } : {}),
        createdAt: new Date().toISOString(),
        snapshot: undefined,
        anchor: { offset: +(i.t - on.start).toFixed(3), version: history.checkpoint(ctx.project), ...(i.element ? {} : { in: (on as { id: string }).id }) },
      };
      delete e.snapshot;
      new Library(ctx.project).save(e);
      markRead(ctx.project, me, [e.id]);
      return asNote(e);
    },
  },
];

/** Answering feedback, the person's verdict, and the trail. */
export const NOTE_THREAD_OPERATIONS: Operation[] = [
  {
    name: 'resolve_note',
    idempotent: true,
    fr: 'FR7',
    description:
      "Mark a review note fixed, saying what was changed: the answer joins the note's thread with the change that made the fix (commit; default the latest change), and the note waits for the person's review_note.",
    mutates: true,
    input: {
      type: 'object',
      required: ['id'],
      properties: { composition: S.composition, on: ON, id: { type: 'string' }, resolution: { type: 'string' }, commit: { type: 'string' } },
    },
    run: (ctx, i) =>
      onNote(ctx, i, i.id, (note) => {
        const commit = i.commit ?? history.head(ctx.project)?.id;
        const me = whoOf(ctx);
        note.thread = [...withIds(note.thread), reply(me, i.resolution || '改好了', { ...(commit ? { commit } : {}), status: 'resolved' })];
        // an agent closing what an agent opened (a question, a finding) is done; a fix for a person waits for their review
        const own = me.kind === 'agent' && (note.by?.kind ?? (note.author === 'agent' ? 'agent' : 'person')) === 'agent';
        Object.assign(note, { status: 'resolved', ...(own ? {} : { review: 'waiting' }), ...(i.resolution ? { resolution: i.resolution } : {}) });
      }),
  },
  {
    name: 'set_note_status',
    fr: 'FR7',
    description:
      "A person marks a piece of feedback on a composition (a note or a good / bad mark) handled, or open again: handled ones leave the preview and the timeline unless shown. Handling a note whose fix waits for the person's look accepts that fix, as review_note accepted does.",
    mutates: true,
    input: {
      type: 'object',
      required: ['id', 'status'],
      properties: { composition: S.composition, on: ON, id: { type: 'string' }, status: { enum: ['open', 'resolved'] } },
    },
    run: (ctx, i) =>
      onNote(ctx, i, i.id, (note) => {
        if (statusOf(note) !== i.status) note.thread = [...withIds(note.thread), reply(whoOf(ctx), '', { status: i.status })];
        // handled while its fix waits for a look: the fix is accepted, so its verdict is asked no more
        const accepts = i.status === 'resolved' && note.review === 'waiting';
        Object.assign(note, {
          status: i.status,
          ...(i.status === 'resolved' ? fixOf(note) : {}),
          ...(accepts ? { review: 'accepted', ...(i.composition ? { keep: keepOf(ctx.project, i.composition, note.thread || []) } : {}) } : {}),
        });
      }),
  },
  {
    name: 'note',
    fr: 'FR7',
    description:
      "Write on a review note. Without id: leave a new note at a moment t of a composition, or on a stretch t to `to`, optionally about an element, several elements or a track, with a verdict (good: keep doing this; bad: never again). With id: add text to that note's thread (a follow-up, a question, why something was done); with resolve, mark it fixed, text saying what was changed (it joins the thread with the change that made the fix, commit; default the latest), and the note waits for the person's review. search kind note lists notes; trail reads their threads.",
    mutates: true,
    input: {
      type: 'object',
      properties: {
        composition: S.composition,
        on: ON,
        id: { type: 'string', description: 'A note to answer or resolve; leave out to leave a new one' },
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
        tags: { type: 'array', items: { type: 'string' } },
        refines: { type: 'string', description: 'The id of a vaguer note or example this one makes precise' },
      },
    },
    run: (ctx, i) => {
      oneSubject(i);
      if (i.id && i.resolve) return opNamed('resolve_note').run(ctx, { ...subjectOf(i), id: i.id, resolution: i.text, commit: i.commit });
      if (i.id) {
        if (!i.text) throw new Error('give text: the reply');
        return opNamed('reply_note').run(ctx, { ...subjectOf(i), id: i.id, text: i.text });
      }
      if ((i.t === undefined && !i.on) || !i.text) throw new Error('a new note takes t and text (or give id to answer one)');
      const { id: _id, resolve: _r, commit: _c, ...add } = i;
      return opNamed('add_note').run(ctx, add);
    },
  },
  {
    name: 'reply_note',
    fr: 'FR7',
    description: "Add to a note's thread: a follow-up, a question, or why something was done.",
    mutates: true,
    input: {
      type: 'object',
      required: ['id', 'text'],
      properties: {
        composition: S.composition,
        on: ON,
        id: { type: 'string', description: 'Note id' },
        text: { type: 'string', minLength: 1, description: 'The reply' },
      },
    },
    run: (ctx, i) =>
      onNote(ctx, i, i.id, (note) => {
        note.thread = [...withIds(note.thread), reply(whoOf(ctx), i.text)];
      }),
  },
  {
    name: 'review_note',
    fr: 'FR7',
    description:
      "The person's verdict on a fix. accepted: the note is done, and what its fixes changed is kept (each value with the one it replaced); an agent can no longer set those back. not_fixed: the note opens again, and text says what is still wrong.",
    mutates: true,
    input: {
      type: 'object',
      required: ['id', 'verdict'],
      properties: { composition: S.composition, on: ON, id: { type: 'string' }, verdict: { enum: ['accepted', 'not_fixed'] }, text: { type: 'string' } },
    },
    run: (ctx, i) =>
      onNote(ctx, i, i.id, (note) => {
        note.thread = [...withIds(note.thread), reply(whoOf(ctx), i.text ?? '', { status: i.verdict === 'accepted' ? 'accepted' : 'open' })];
        if (i.verdict === 'accepted')
          Object.assign(note, {
            status: 'resolved',
            review: 'accepted',
            ...(i.composition ? { keep: keepOf(ctx.project, i.composition, note.thread || []) } : {}),
            ...fixOf(note),
          });
        else Object.assign(note, { status: 'open', review: 'rejected' });
      }),
  },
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
