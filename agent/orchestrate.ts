// Orchestration (DP8): the person writes to an orchestrator, a chat that reads the project but edits nothing. It hands
// the work to assignments: chats of their own (parent = the orchestrator), each in the mode that fits it (modes.ts),
// all running at once. An assignment started by the orchestrator reports back when its turn ends, and the orchestrator
// answers the person from the reports. The person may also talk to an assignment directly. A follow-up goes to the
// assignment that did the part it follows; one that is done is resolved, and can be reopened. Every change is a
// commit with its chat as author, so overlaps() says where two of them set the same field, and an assignment may claim
// the elements it works on (owns), which the others may then not change while it is open (claims.ts).
import type { Project } from '../ops/project.ts';
import * as history from '../ops/history.ts';
import fs from 'node:fs';
import path from 'node:path';
import { home } from '../ops/projects.ts';
import { writeFileAtomic } from '../ops/write-atomic.ts';
import type { ChatMode } from './modes.ts';
import type { Thinking } from './turn.ts';

/** What each mode is for, as the orchestrator picks one (an A/B on Tobs' Loadouts: the choice is made when the modes
 * and what they do are in the parameter itself). */
export const MODE_INFO: Record<ChatMode | 'design', string> = {
  compose: "places and times the project's motion components (title cards, lower thirds, lists, quotes, end cards) and keys what they expose; few tools, fast",
  edit: 'cuts from footage, pictures and sound: shots, trims, inserts, cutaways, music, voice, subtitles, name straps; no code, shapes or motion; few tools, fast',
  design: 'every operation: new looks, shapes, motion presets, code layers, components, research; slower',
};
export type AssignMode = keyof typeof MODE_INFO;
/** An assignment's mode as its chat keeps it (no mode is design). */
export const modeOfChat = (m?: string): AssignMode => (m === 'compose' || m === 'lite' ? 'compose' : m === 'edit' || m === 'cut' ? 'edit' : 'design');

/** The operations an orchestrator may read the project with, when reads are on (MOGA_ORCHESTRATOR_READS=1, an A/B
 * arm): by default it reads nothing and passes messages on, from the composition's index and its assignments' reports. */
export const ORCH_READS = ['get_composition', 'look', 'search', 'lookup'];
export const orchestratorReads = () => process.env.MOGA_ORCHESTRATOR_READS === '1';

/** The model assignments answer with, and how much it thinks: none is the orchestrator's own (Settings). */
export type AssignModel = { engine?: 'deepseek' | 'api' | 'claude' | 'codex'; model?: string; provider?: string; thinking?: Thinking };
const settingsFile = () => path.join(home(), 'orchestration.json');
/** Settings of orchestration: whether the Studio offers it (an experimental mode, off by default) and the assignments' model. */
export type Orchestration = { on?: boolean; assignments?: AssignModel };
export function readOrchestration(): Orchestration {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    return {};
  }
}
export function writeOrchestration(s: Orchestration) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  writeFileAtomic(settingsFile(), JSON.stringify(s, null, 2) + '\n');
}
/** The orchestrator's own tools, run in the process that runs the conversations (Chats.assignmentTools). */
export const ORCH_TOOLS = ['create_assignment', 'send_to_assignment', 'read_assignment', 'resolve_assignment'];
/** Handing work out: a call that says its reply ends the orchestrator's turn, as an edit's does (api-chat.ts). */
export const HANDOUTS = /^(create_assignment|send_to_assignment)$/;

const modeProp = {
  enum: Object.keys(MODE_INFO),
  description: Object.entries(MODE_INFO)
    .map(([k, v]) => `${k}: ${v}`)
    .join('. '),
};
/** The schemas of the orchestrator's tools. `claims`: create_assignment takes the elements an assignment owns. */
export function orchestratorTools(claims: boolean) {
  return [
    {
      name: 'create_assignment',
      description:
        'Start an assignment: a chat of its own that does one part of the work, in the mode that fits it, at once beside the others. It reports back when its turn ends. Give each part that touches different elements or a different stretch its own assignment; keep one change, or changes to one element, in one.',
      inputSchema: {
        type: 'object',
        required: ['title', 'mode'],
        properties: {
          title: { type: 'string', description: "What it does, 2 to 6 words, in the person's language" },
          brief: { type: 'string', description: 'One sentence on what it sets out to do' },
          mode: modeProp,
          forward: {
            type: 'boolean',
            description:
              "Pass the person's message on as they wrote it, with what they quoted and @-mentioned (default true). Leave it on for a new request; turn it off to write the instructions yourself (a fix after a report, another assignment's result).",
          },
          text: {
            type: 'string',
            description:
              "What it needs beyond the person's message, in their language: which part is its own when the message holds several, what another assignment reported. Without forward, its whole instructions.",
          },
          last: {
            type: 'boolean',
            description:
              "True when this finishes the person's request: nothing they asked for waits on its report (no export, no further step). Its reports then go to the person as they are, without you. Leave it out while anything is still to come: the reports come back to you to hand it out.",
          },
          composition: { type: 'string', description: 'The composition it works on (default: the one the person is on)' },
          ...(claims
            ? {
                owns: {
                  type: 'array',
                  items: { type: 'string' },
                  description:
                    "Element ids it alone may change while it is open: the first word of an element's line in the composition index (url, cta, title), never a path (/elements/3). The others are refused on them. Leave out for new elements it makes. Give each element to one assignment.",
                },
              }
            : {}),
        },
      },
    },
    {
      name: 'send_to_assignment',
      description:
        'Send an assignment its next instructions: a follow-up on what it did, or a fix after its report. A resolved one is reopened first. One still working reads them before its next step, and its report answers both.',
      inputSchema: {
        type: 'object',
        required: ['chat'],
        properties: {
          chat: { type: 'string' },
          forward: { type: 'boolean', description: "Pass the person's message on as they wrote it, with what they quoted and @-mentioned" },
          text: { type: 'string', description: 'What it needs beyond that; without forward, its whole instructions' },
          last: {
            type: 'boolean',
            description:
              "True when this finishes the person's request: nothing they asked for waits on its report (no export, no further step). Its reports then go to the person as they are, without you. Leave it out while anything is still to come: the reports come back to you to hand it out.",
          },
        },
      },
    },
    {
      name: 'read_assignment',
      description: 'One assignment in full: its instructions, its last report, and the fields it changed (where, not the values).',
      inputSchema: { type: 'object', required: ['chat'], properties: { chat: { type: 'string' } } },
    },
    {
      name: 'resolve_assignment',
      description:
        'Resolve an assignment whose part is done (it leaves the list and gives up what it owns), or reopen one (reopen: true). Resolve one once its report shows the part done; keep it open while the person may still follow up on it.',
      inputSchema: { type: 'object', required: ['chat'], properties: { chat: { type: 'string' }, reopen: { type: 'boolean' } } },
    },
  ];
}

/** An orchestrator's standing instructions: the same on every turn. */
export function orchestratorSystem(project: string, claims: boolean, reads = orchestratorReads()): string {
  return `You are the orchestrator of the MOGA motion-graphics project "${project}". You edit nothing yourself: you pass the person's messages to assignments, chats that each do one part in the mode that fits it, all at once, and you answer the person from their reports.
- Hand out at once, from the composition's index in the message (each element with its id and times).${reads ? ' Read (get_composition, look, search, lookup) only when the index lacks something a split needs: every read delays every assignment.' : ' The assignments read and look; you do not.'}
- Forward the person's message (forward, the default): it reaches the assignment as they wrote it, with what they quoted and mentioned. Add text only for what it cannot see: which part is its own when the message holds several, or what another assignment reported.
- Each assignment keeps what it has read: send a request about a composition or an element an open assignment already works on to that one (send_to_assignment), and carry what one reported to another that should follow it (forward off, in your words).
- Split a request into parts that touch different elements or different stretches, one assignment each (create_assignment, all in one step). One change, or changes to one element, is one part. A request with one part gets one assignment.
- A follow-up on what an assignment did goes to that assignment (send_to_assignment): the message lists your open assignments.${claims ? '\n- Give each assignment the existing elements it changes (owns), each element to one assignment. A part that needs an element another open one owns goes to that one, or waits for it.' : ''}
- A new film or a new composition: one assignment builds it first; split the rest once its elements exist.
- Pick the mode by what the part touches: a plain text, picture, video or sound is edit; a motion component is compose; anything new or unusual is design.
- Reports (<assignment-report>) come to you like this: one that failed, is blocked or asks you (expects-reply) at once; finished ones together once the others are done too, unless your handouts were the last (last); progress with your next message. Hand out at once the parts that were waiting on them (the next step: the voice-over once the cut is in, the export at the end); answer an assignment that asks (send_to_assignment); send a fix where a report shows a mistake. Once every part of the person's request is done, tell them in a few sentences what was done and anything that failed or still needs them. Keep assignments open after their report: the next request about the same composition or element goes to the one that did it (send_to_assignment), which keeps what it read. Resolve one only when its work will not come up again.
- A question about the film that needs no change, answer yourself.
- Do what the person asked and no more: no checks, fixes or additions they did not ask for, in your handouts or after a report.
- Say your line to the person with the handout (reply on create_assignment or send_to_assignment): one short sentence of what goes where. That call ends your turn. Set last only when the handouts of this turn finish everything the person asked for, the files they asked for included: their reports then go to the person as they are, and you read them with the next message. Otherwise the reports bring you back: check what the person asked for against what is done, and hand out what is missing (the voice-over once the cut is in, the export to the file they asked for once everything else is in).
Write to the person in their language, briefly.`;
}

export type Report = { chat: string; title: string; status: 'done' | 'error'; text: string; error?: string; state?: string; expectsReply?: boolean };
/** Reports as the orchestrator reads them, one block each. */
export const reportText = (rs: Report[]) =>
  rs
    .map(
      (r) =>
        `<assignment-report chat="${r.chat}" title="${r.title.replace(/"/g, "'")}" status="${r.state ?? r.status}"${r.expectsReply ? ' expects-reply="true"' : ''}>\n${r.status === 'error' ? `failed: ${r.error ?? ''}\n` : ''}${r.text.trim() || '(said nothing)'}\n</assignment-report>`,
    )
    .join('\n');

/** What a composition is made of: its element kinds and how many of each. */
export function makeup(doc: { elements?: { type?: string; elements?: unknown[] }[] }): string {
  const n = new Map<string, number>();
  const walk = (els: { type?: string; elements?: unknown[] }[] = []) =>
    els.forEach((e) => {
      n.set(e.type ?? '?', (n.get(e.type ?? '?') ?? 0) + 1);
      walk(e.elements as typeof els);
    });
  walk(doc.elements);
  return `The composition holds: ${[...n].map(([k, v]) => `${k} ×${v}`).join(', ') || 'nothing yet'}.`;
}

export type Overlap = { file: string; path: string; chats: string[]; commits: string[]; now: unknown };

/** Fields that two or more conversations changed since `base`: the later write stands; each commit can be reverted. */
export function overlaps(p: Project, base: string): Overlap[] {
  const all = history.commits(p);
  const from = all.findIndex((c) => c.id === base);
  const touched = new Map<string, { chats: Set<string>; commits: string[]; now: unknown }>();
  for (const c of all.slice(from + 1)) {
    const chat = c.author.by?.chat;
    if (!chat || !c.parent || c.reverts || c.undoes) continue;
    for (const f of history.diff(p, c.parent, c.id).files)
      for (const ch of f.changes) {
        const k = `${f.path}\u0000${ch.path}`;
        const t = touched.get(k) ?? { chats: new Set<string>(), commits: [], now: ch.after };
        t.chats.add(chat);
        t.commits.push(c.id);
        t.now = ch.after;
        touched.set(k, t);
      }
  }
  return [...touched]
    .filter(([, t]) => t.chats.size > 1)
    .map(([k, t]) => {
      const [file, path] = k.split('\u0000') as [string, string];
      return { file, path, chats: [...t.chats], commits: t.commits, now: t.now };
    });
}
