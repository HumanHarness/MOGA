// Conversations (DP8): a person talks to an agent about the video, pointing at moments, regions, elements, notes and examples.
//   chats/<id>.json   one conversation: its engine, the engine's session to resume, and its messages
//   skills/<name>/SKILL.md (MOGA's and the project's)   what a "/name" in a message asks the agent to do
// A message carries what the person pointed at as data (quotes and references), not only as words, so the agent gets
// the exact time, region and ids, and the conversation shows them as chips.
import { MEDIA_REF } from '../ops/media-ids.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { Project } from '../ops/project.ts';
import { Library, type Example } from '../ops/library.ts';
import { elementsAbout, notesOf } from '../ops/feedback.ts';
import { trail } from '../ops/trail.ts';
import { motionPresets } from '../ops/motion-presets.ts';
import * as versions from '../ops/history.ts';
import { mediaKind, probeReference } from '../ops/references.ts';
import { describedLine, descriptionOf, readDescriptions, shownIn } from '../ops/descriptions.ts';
import { codebases, inside, roleOf, splitCodeId, summarize } from '../ops/codebases.ts';
import { getSite, siteTokens } from '../ops/sites.ts';
import { at, pathOf, readOwn, usesOf } from '../ops/tokens.ts';
import { boundOf, describeRules } from '../ops/taste.ts';
import { createUIMessageStream, type UIMessageChunk } from 'ai';
import { recordUsage } from '../ops/usage.ts';
import { log, logError, withScope } from '../core/log.ts';
import { docLayers, findElement, flattenTokens, groupAtTime, isGroup, layersOf, migrate, toFrames } from '../core/core.ts';
import type { Doc, Layer, Time } from '../core/types.ts';

/** How often a silent turn's stream says it is still alive (a test may shorten it). */
export const HEARTBEAT = { ms: 15_000 };
import { ENGINES, type EngineId, type ToolCall, type TurnEvent, type TurnResult } from './engines.ts';
import type { Answers, Question, Transcript } from './turn.ts';
import { modeSystem, type ChatMode, modeOf } from './modes.ts';
import { modeOfChat, orchestratorSystem, orchestratorTools, reportText, type Report } from './orchestrate.ts';
import type { Tools } from './api-chat.ts';

export type Region = { x: number; y: number; w: number; h: number };
/** Where a judged example sits: what, when and where on screen, so an agent can go straight to it. */
const exampleAttrs = (e: Example) =>
  [
    `id="${e.id}" verdict="${e.verdict}" scope="${e.scope}"`,
    e.composition && `composition="${e.composition}"`,
    e.asset && `asset="${e.asset}"`,
    e.reference && `reference="${e.reference.replace(/"/g, "'")}"`,
    e.layer && `element="${e.layer}"`,
    e.t !== undefined && `t="${e.t}"`,
    e.from !== undefined && `from="${e.from}"`,
    e.to !== undefined && `to="${e.to}"`,
    e.local && `element_seconds="${e.local.from}-${e.local.to}"`,
    e.layers?.length && `elements="${e.layers.join(', ')}"`,
    e.scores &&
      `scores="${Object.entries(e.scores)
        .map(([k, v]) => `${k} ${v}/5`)
        .join(', ')}"`,
    e.region &&
      `region="x ${Math.round(e.region.x)}, y ${Math.round(e.region.y)}, w ${Math.round(e.region.w)}, h ${Math.round(e.region.h)} (${e.reference ? 'its own' : 'composition'} pixels)"`,
    e.mentions?.length && `mentions="${e.mentions.join(', ')}"`,
  ]
    .filter(Boolean)
    .join(' ');
/** Something the person @-mentioned, or (focus) the tab they had open when they wrote. */
export type Ref = {
  kind:
    | 'composition'
    | 'scene'
    | 'track'
    | 'layer'
    | 'asset'
    | 'example'
    | 'template'
    | 'note'
    | 'reference'
    | 'media'
    | 'codebase'
    | 'code'
    | 'site'
    | 'token'
    | 'rule';
  /** A codebase by its name; a code file as "<codebase>/<path>"; a site by its name. */
  id: string;
  scene?: string;
  /** The composition a note belongs to. */
  composition?: string;
  label?: string;
  focus?: boolean;
};
/** Something the person quoted: an earlier message, a moment of the video (optionally a circled region), or an example. */
export type Quote =
  | { kind: 'message'; message: string; excerpt?: string }
  | { kind: 'moment'; composition: string; t: number; to?: number; region?: Region; layers?: string[] }
  | { kind: 'example'; id: string }
  | { kind: 'note'; composition: string; id: string };
export type Message = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  at: string;
  refs?: Ref[];
  quotes?: Quote[];
  skill?: string;
  engine?: EngineId;
  model?: string;
  /** The api engine's model service that answered (OpenRouter, OpenCode Go …). */
  provider?: string;
  tools?: ToolCall[];
  /** What the model thought, each at the length of the text and the number of tools that came before it. */
  thinking?: { text: string; at: number; tools: number }[];
  /** Once done: tokens in and out, and how long the reply took (ms). */
  usage?: { input?: number; output?: number; ms?: number };
  /** What the agent asked the person before doing something their settings do not allow by themselves; `allow` once answered. */
  asks?: { id: string; tool: string; title?: string; allow?: boolean; questions?: Question[]; answers?: Answers }[];
  status?: 'running' | 'done' | 'error';
  error?: string;
  /** The error's reference in the log (logs <ref>), shown beside it. */
  ref?: string;
  /** The version the project was at when this reply started: going back to before the reply restores it. */
  checkpoint?: string;
  /** Who sent a user message that the person did not write: an orchestrator (to its assignment), or the reports of
   * its assignments (to the orchestrator). */
  from?: 'orchestrator' | 'report';
  /** A report message: the assignments it reports on. */
  reports?: { chat: string; title: string; status: 'done' | 'error' }[];
  /** An assignment's reply its orchestrator has had as a report. */
  reported?: boolean;
  /** What the person said to an assignment directly, once its orchestrator has been told on its next turn. */
  relayed?: boolean;
};
/** A conversation, and who answers in it: an engine, the model it answers with (the engine's default without one), and
 * for the api engine the model service (the one Settings made active without one). */
export type Chat = {
  id: string;
  title: string;
  engine: EngineId;
  model?: string;
  provider?: string;
  composition?: string;
  /** compose or edit: a small model's conversation, with a few tools and a short system prompt (modes.ts). */
  mode?: ChatMode;
  /** An orchestrator: it reads the project and edits nothing; it hands the work to assignments (orchestrate.ts). */
  orchestrator?: boolean;
  /** An assignment: the orchestrator that started it, what it sets out to do, the elements it alone may change while
   * open (claims.ts), and when it was resolved. */
  parent?: string;
  brief?: string;
  owns?: string[];
  resolved?: string;
  session?: string;
  createdAt: string;
  messages: Message[];
};
/** Who answers: an engine, and the model (and, for the api engine, the model service) it answers with. */
export type Target = { engine: EngineId; model?: string; provider?: string; mode?: ChatMode; orchestrator?: boolean };
export type AssignmentStatus = 'working' | 'idle' | 'error' | 'resolved';
/** Reports an orchestrator gets in a row with no word from the person, before they wait for one. */
const REPORTS_IN_A_ROW = 4;
/** A value as an assignment's changes show it: short. */
const short = (v: unknown) => (v === undefined ? null : JSON.stringify(v).slice(0, 160));
/** A skill: what "/name" asks for. A guide (front matter `kind: guide`) is also listed to the agent on every turn, so it
 * reads the one that fits a film before building it (lookup skill:<name>), without anyone typing "/name". */
export type Skill = { name: string; description: string; body: string; source: 'moga' | 'project'; kind?: 'guide' };

const ID = /^c[a-z0-9]{4,24}$/;
/** The engines that run the API loop (api-chat.ts): their conversation is kept here, message for message. */
const APPEND_ONLY = new Set<EngineId>(['deepseek', 'api']);
/** A conversation the model reads more than this many tokens of is compacted before the next turn. */
const COMPACT_AT = Number(process.env.MOGA_COMPACT_AT) || 48_000;
/** How many elements a pointed moment or note brings in full; the rest are named. */
const POINTED_MAX = 10;
/** An api conversation as the model last read it, how big it was, and the composition's index the agent last had. */
type Context = { transcript: Transcript; tokens: number; seen?: { composition: string; index: string } };
const now = () => new Date().toISOString();
const newId = (p: string) => p + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');

/** How to treat a kind of thing once the person points at one. */
const GUIDE = {
  reference: `Reference videos carry marks: the seconds and region worth copying (good) or to avoid (bad); look with reference_frame, and recreate exactly the marked stretch and region.`,
  site: `A <mention kind="site"> is a website to make a promo of (the site-promo skill), rebuilt from its own elements (an html element takes a <part> or <element> html) and words, its fonts usable by name when <fonts loaded="true">; only when the message names another product does the site just lend its look. Its colours are already project tokens ({site.<name>.*}, light and dark): colour with those refs (a colour is one string; there is no {light, dark} object).`,
  rule: `A <mention kind="rule"> is one of the project's lint rules (taste/<id>): to change it, accept_rule with the same id (it must still agree with its cases). One from lint/<id>.ts is code: edit it at its path, then check_lint_rule.`,
};

// turns in flight in this process, by project folder: the start screen marks the projects the AI is still working in
const working = new Map<string, number>();
const folderKey = (dir: string) => path.resolve(dir);
/** True while a chat turn runs in this project in this process (a window left for the start screen goes on with it). */
export function workingIn(dir: string): boolean {
  return (working.get(folderKey(dir)) ?? 0) > 0;
}
/** The folders of the projects a chat turn runs in, in this process. */
export function workingFolders(): string[] {
  return [...working.keys()];
}

export class Chats {
  private project: Project;
  private repo: string;
  // turns in flight, so a person can stop one
  private running = new Map<string, AbortController>();
  /** Each turn in flight, to wait on (an orchestrator waits on its assignments). */
  private turns = new Map<string, Promise<unknown>>();
  /** What the agent asked and waits on: question id → its chat and the answer to give. */
  private asks = new Map<string, { chat: string; reply: Message; answer: (allow: boolean, answers?: Answers) => void }>();
  // what each turn in flight has said so far, and who is listening: a stream that joins late replays it
  private live = new Map<string, { reply: string; events: TurnEvent[]; end?: Message; listeners: Set<() => void> }>();
  constructor(project: Project, repo: string) {
    this.project = project;
    this.repo = repo;
  }
  private file(id: string) {
    if (!ID.test(id)) throw new Error(`invalid chat id "${id}"`);
    return path.join(this.project.dir, 'chats', id + '.json');
  }
  /** An api conversation's context (chats/<id>.context), if it has one. */
  private context(id: string): Context | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.file(id).replace(/\.json$/, '.context'), 'utf8'));
    } catch {
      return undefined;
    }
  }
  private keep(id: string, x: Context) {
    fs.writeFileSync(this.file(id).replace(/\.json$/, '.context'), JSON.stringify(x));
  }
  /** A conversation grown too long, made short: the turns before the last one become a summary of what was asked,
   * done and said (the tool calls name every change), the last turn stays as it was, and the next message carries the
   * composition's whole index again. The provider's cache starts over once, from the system prompt. */
  private compact(c: Chat, x: Context): Context {
    const msgs = x.transcript.messages as { role: string; content: string | null }[];
    const starts = msgs.flatMap((m, k) => (m.role === 'user' ? [k] : []));
    const keep = starts.length > 1 ? starts.at(-1)! : msgs.length;
    const done = c.messages.filter((m, k, all) => m.role === 'agent' && m.status === 'done' && all[k - 1]?.role === 'user');
    const turns = (keep < msgs.length ? done.slice(0, -1) : done).map((r) => {
      const asked = c.messages[c.messages.indexOf(r) - 1].text.replace(/\s+/g, ' ').slice(0, 200);
      const did = (r.tools ?? []).map((t) => `${t.name}${t.ok === false ? ' (failed)' : ''} ${JSON.stringify(t.input ?? {}).slice(0, 120)}`);
      return `- asked: ${asked}\n  you called: ${did.join('; ') || 'nothing'}\n  you said: ${r.text.replace(/\s+/g, ' ').slice(0, 240)}`;
    });
    const summary = `<earlier-in-this-chat compacted="true">\n${turns.join('\n')}\n</earlier-in-this-chat>`;
    const rest = msgs.slice(keep);
    log('info', 'agent.compact', { chat: c.id, data: { tokens: x.tokens, turns: turns.length, kept: rest.length } });
    return {
      tokens: 0,
      transcript: {
        tools: x.transcript.tools,
        messages: [
          { role: 'system', content: this.system(c) },
          ...(rest.length
            ? [{ ...rest[0], content: `${summary}\n\n${rest[0].content ?? ''}` }, ...rest.slice(1)]
            : [
                { role: 'user', content: summary },
                { role: 'assistant', content: 'OK.' },
              ]),
        ],
      },
    };
  }
  /** What changed in a composition's index since the agent last had it: each line gone (-) and new (+), a changed
   * layer's two lines together. '' when nothing did. */
  private changed(name: string, before: string): string {
    const now = this.current(name);
    if (now === before) return '';
    const a = before.split('\n');
    const b = now.split('\n');
    const key = (l: string) => l.trim().split(' ')[0];
    const gone = a.filter((l) => !b.includes(l));
    const out: string[] = [];
    for (const l of b.filter((x) => !a.includes(x))) {
      const was = gone.findIndex((g) => key(g) === key(l));
      if (was >= 0) out.push('- ' + gone.splice(was, 1)[0].trim());
      out.push('+ ' + l.trim());
    }
    out.push(...gone.map((g) => '- ' + g.trim()));
    return `<composition-changed name="${name}" since="your last turn">\n${out.join('\n')}\n</composition-changed>`;
  }
  /** Most recently active first, each with how many messages it has, when it last moved, whether the agent is still answering,
   * and the start of its last message: what a list of sessions shows. */
  list(): (Omit<Chat, 'messages'> & { count: number; last: string; status: 'running' | 'done' | 'error' | 'empty'; preview: string })[] {
    const d = path.join(this.project.dir, 'chats');
    if (!fs.existsSync(d)) return [];
    return (
      fs
        .readdirSync(d)
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) as Chat)
        .map(({ messages, ...c }) => {
          const m = messages.at(-1);
          return {
            ...c,
            count: messages.length,
            last: m?.at ?? c.createdAt,
            status: m ? (m.status ?? 'done') : ('empty' as const),
            preview: (m?.error || m?.text || '')
              .replace(/[*`#>_~]+/g, '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 80),
          };
        })
        // the conversation that moved last comes first
        .sort((a, b) => b.last.localeCompare(a.last))
    );
  }
  get(id: string): Chat {
    const f = this.file(id);
    if (!fs.existsSync(f)) throw new Error(`chat ${id} not found`);
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  private save(c: Chat) {
    fs.mkdirSync(path.dirname(this.file(c.id)), { recursive: true });
    fs.writeFileSync(this.file(c.id), JSON.stringify(c, null, 2) + '\n');
    return c;
  }
  create(to: EngineId | Target, composition?: string, title?: string, as?: { parent: string; brief?: string; owns?: string[] }): Chat {
    const t = typeof to === 'string' ? { engine: to } : to;
    return this.save({
      id: newId('c'),
      title: title || '新对话',
      engine: t.engine,
      ...(t.model ? { model: t.model } : {}),
      ...(t.engine === 'api' && t.provider ? { provider: t.provider } : {}),
      ...(composition ? { composition } : {}),
      ...(t.mode ? { mode: t.mode } : {}),
      ...(t.orchestrator ? { orchestrator: true } : {}),
      ...as,
      createdAt: now(),
      messages: [],
    });
  }
  rename(id: string, title: string): Chat {
    const c = this.get(id);
    c.title = title.trim() || c.title;
    return this.save(c);
  }
  remove(id: string) {
    fs.rmSync(this.file(id));
    fs.rmSync(this.file(id).replace(/\.json$/, '.context'), { force: true });
  }

  skills(): Skill[] {
    const read = (dir: string, source: Skill['source']) =>
      fs.existsSync(dir)
        ? fs
            .readdirSync(dir)
            .filter((n) => fs.existsSync(path.join(dir, n, 'SKILL.md')))
            .map((n) => {
              const raw = fs.readFileSync(path.join(dir, n, 'SKILL.md'), 'utf8');
              const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
              const head = (m ? YAML.parse(m[1]) : {}) as { name?: string; description?: string; kind?: string };
              const s: Skill = { name: head.name || n, description: head.description || '', body: (m ? m[2] : raw).trim(), source };
              return head.kind === 'guide' ? { ...s, kind: 'guide' as const } : s;
            })
        : [];
    const own = read(path.join(this.project.dir, 'skills'), 'project');
    return [...own, ...read(path.join(this.repo, 'skills'), 'moga').filter((s) => !own.some((o) => o.name === s.name))].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }

  /** The words the engine gets for one message: the skill it invokes, what was quoted and mentioned, then the text.
   * brief: an earlier message replayed as history, where a skill, a site or a layer's fields once said are only named
   * (they were for that turn; the model reads what is current from the latest message and its tools).
   * now: what to say of the composition the person is on instead of its whole index (an api conversation that has
   * the index already gets only what changed since; '' says nothing). */
  compose(c: Chat, m: Message, brief = false, now?: string): string {
    const parts: string[] = [];
    const skill = m.skill ?? (m.refs?.some((r) => r.kind === 'site') ? 'site-promo' : undefined);
    if (skill) {
      const s = this.skills().find((x) => x.name === skill);
      if (!s && m.skill) throw new Error(`unknown skill "/${m.skill}"`);
      // a website @-mentioned with no skill asks for its promo
      if (s) parts.push(brief ? `<skill name="${s.name}"/>` : `<skill name="${s.name}">\n${s.body}\n</skill>`);
    }
    if (!brief) parts.push(...this.guide(c, m));
    for (const q of m.quotes ?? []) {
      if (q.kind === 'message') {
        const src = c.messages.find((x) => x.id === q.message);
        parts.push(`<quote from="${src?.role ?? 'unknown'}">${q.excerpt ?? src?.text ?? ''}</quote>`);
      } else if (q.kind === 'moment') {
        const attrs = `composition="${q.composition}" t="${q.t.toFixed(3)}"${q.to !== undefined ? ` to="${q.to.toFixed(3)}"` : ''}${q.region ? ` region="x ${Math.round(q.region.x)}, y ${Math.round(q.region.y)}, w ${Math.round(q.region.w)}, h ${Math.round(q.region.h)} (composition pixels)"` : ''}`;
        parts.push(
          brief
            ? `<moment ${attrs}${q.layers?.length ? ` elements="${q.layers.join(', ')}"` : ''}/>`
            : this.pointed('moment', attrs, q.composition, { t: q.t, to: q.to, layers: q.layers }),
        );
      } else if (q.kind === 'note') {
        const n = notesOf(this.project, q.composition).find((x) => x.id === q.id);
        if (!n) parts.push(`<note id="${q.id}" composition="${q.composition}"/>`);
        else {
          const attrs = `id="${n.id}" composition="${q.composition}" t="${n.t}"${n.to !== undefined ? ` to="${n.to}"` : ''}${n.layer ? ` element="${n.layer}"` : ''}${n.layers?.length ? ` elements="${n.layers.join(', ')}"` : ''}${n.track ? ` track="${n.track}"` : ''} author="${n.author}" status="${n.status}"${n.review ? ` review="${n.review}"` : ''}${n.attempts?.length ? ` attempts="${n.attempts.length}"` : ''}`;
          parts.push(brief ? `<note ${attrs}>${n.text}</note>` : this.pointed('note', attrs, q.composition, n, n.text, n.id));
        }
      } else {
        const e = new Library(this.project).examples().find((x) => x.id === q.id);
        parts.push(e ? `<example ${exampleAttrs(e)}>${e.note}</example>` : `<example id="${q.id}"/>`);
      }
    }
    for (const r of m.refs ?? [])
      parts.push(brief ? `<mention kind="${r.kind}" id="${r.scene ? r.scene + '/' : ''}${r.id}"/>` : this.describeRef(r, c.composition));
    // the composition the person is on, as it is now, so a turn starts editing instead of reading it
    const on = m.refs?.find((r) => r.kind === 'composition' && r.focus)?.id ?? c.composition;
    if (!brief && on) parts.push(now ?? this.current(on) + (APPEND_ONLY.has(c.engine) && !c.mode && !c.orchestrator ? '\n' + this.catalog() : ''));
    // an orchestrator sees its open assignments on every message, to send a follow-up to the one it follows, and what
    // the person said to any of them directly since its last turn (told then, never waking it by itself)
    if (!brief && c.orchestrator) parts.push(this.openAssignments(c.id), this.relay(c.id));
    parts.push(m.text);
    return parts.join('\n\n');
  }

  private current(name: string): string {
    return compositionNow(this.project, name);
  }

  private catalog(): string {
    return pickLists(this.project);
  }

  /** A moment or note with where it is in the document and everything it is about as it is now, so the agent can
   * change it at once instead of reading first: the nested composition on screen then; each element picked (several,
   * a track's) or else each element on screen at that moment or in that stretch, in full with its JSON Patch path and
   * its time in the film (the first POINTED_MAX; the rest by id); and the trail of earlier feedback on them (each
   * note's fixes and verdicts, and the values accepted fixes keep), or trail="none" when there is none; and what the
   * pictures and clips among them show there, as described (shownIn). */
  private pointed(
    tag: string,
    attrs: string,
    composition: string,
    about: { t: number; to?: number; layer?: string; layers?: string[]; track?: string },
    text = '',
    self?: string,
  ): string {
    let where = '';
    let body = '';
    try {
      const doc = this.project.get('compositions', composition);
      const c = this.project.compiled({ composition });
      // on its whole frame: 5.333 is frame 160, where the next nested composition starts
      const fps = c.meta.fps ?? 30;
      const g = groupAtTime(c, Math.round(about.t * fps) / fps);
      if (g.id) where = ` in="${g.id}" time-in-it="${Math.max(0, about.t - g.start).toFixed(3)}"`;
      const { ids, picked } = elementsAbout(this.project, composition, about);
      const shown = ids.slice(0, POINTED_MAX);
      const times = new Map(layersOf(c).map((l) => [l.id, `${+l.start.toFixed(3)}–${+l.end.toFixed(3)}s`]));
      const found = this.layerBlocks(doc, shown, times);
      body = found.map((b) => '\n  ' + b).join('');
      if (!picked) where += ` elements-here="${[...ids].reverse().join(', ')}"`;
      else if (found.length < ids.length) where += ` elements="${ids.join(', ')}"`;
      const motion = this.motionOf(found.join('\n'));
      if (motion) body += '\n  ' + motion;
      // what the pictures and clips about it show there, as described: no look needed to know
      for (const line of shownIn(this.project, composition, ids, about.t, about.to)) body += '\n  ' + line;
      const story = this.trailOf(composition, ids, self);
      if (story) body += '\n  ' + story;
      else where += ' trail="none"';
    } catch {
      const ls = [...(about.layer ? [about.layer] : []), ...(about.layers ?? [])];
      if (ls.length) where = ` elements="${ls.join(', ')}"`;
    }
    return body || text ? `<${tag} ${attrs}${where}>${text}${body}${body ? '\n' : ''}</${tag}>` : `<${tag} ${attrs}${where}/>`;
  }

  /** The motion presets the pointed elements use, each step measured (what list_motion says of them), so a change to
   * their timing needs no listing first. Only those: every preset of their role by settle time made the model weigh
   * them all and think longer than the read it saved (live A/B). '' when they use none. */
  private motionOf(text: string): string {
    const all = motionPresets(this.project);
    const named = new Set([...text.matchAll(/"use":"([\w-]+)"/g)].map((m) => m[1]));
    const used = all.filter((m) => named.has(m.name));
    if (!used.length) return '';
    const round = (x: unknown) => (typeof x === 'number' ? +x.toFixed(3) : x);
    const lines = used.map(
      (m) =>
        `${m.name} (${m.role}): ${JSON.stringify(
          m.steps.map((s) => {
            const st = s as Record<string, unknown>;
            return Object.fromEntries(
              ['prop', 'from', 'to', 'by', 'ease', 'at', 'overshoot', 'settle'].filter((k) => st[k] !== undefined).map((k) => [k, round(st[k])]),
            );
          }),
        )}`,
    );
    return `<motion-used>\n    ${lines.join('\n    ')}\n  </motion-used>`;
  }

  /** The trail of the feedback on some elements (and the note pointed at), what trail answers for them: each note
   * with a thread, a verdict or kept values, compactly. '' when none has any. */
  private trailOf(composition: string, ids: string[], self?: string): string {
    const on = new Set(ids);
    const notes = trail(this.project, composition).notes.filter(
      (n) =>
        (n.id === self || (n.layer && on.has(n.layer)) || n.layers?.some((l) => on.has(l))) &&
        (n.thread.length || n.review || n.keep?.length || n.attempts?.length),
    );
    if (!notes.length) return '';
    const brief = notes.map((n) => ({
      id: n.id,
      text: n.text,
      status: n.status,
      ...(n.layer ? { layer: n.layer } : {}),
      ...(n.review ? { review: n.review } : {}),
      ...(n.thread.length
        ? {
            thread: n.thread.map((r) => ({
              author: r.author,
              text: r.text,
              ...('change' in r && r.change ? { changed: r.change.fields.map((f) => ({ path: f.path, before: f.before, after: f.after })) } : {}),
            })),
          }
        : {}),
      ...(n.keep?.length ? { keep: n.keep } : {}),
    }));
    let json = JSON.stringify(brief);
    if (json.length > 3000) json = json.slice(0, 3000) + '…';
    return `<trail>${json}</trail>`;
  }

  /** Each named layer of a composition as it is now: its scene, JSON Patch path and fields, and what it takes from its
   * asset (which set_props merges over). Layers not in the composition are left out. */
  private layerBlocks(doc: Doc, ids: string[], times?: Map<string, string>): string[] {
    const d = migrate(doc);
    return ids.flatMap((want) => {
      const f = findElement(d, want);
      if (!f) return [];
      const { id, ...fields } = f.el as Layer & Record<string, unknown>;
      let json = JSON.stringify(fields);
      if (json.length > 1500) json = json.slice(0, 1500) + '…';
      let asset = '';
      if (typeof fields.use === 'string')
        try {
          const a = this.project.get('assets', fields.use) as { type?: string; props?: unknown; motion?: unknown };
          const own = JSON.stringify({ props: a.props, ...(a.motion ? { motion: a.motion } : {}) });
          asset = `\n    <asset name="${fields.use}" type="${a.type ?? ''}">${own.length > 600 ? own.slice(0, 600) + '…' : own}</asset>\n  `;
        } catch {
          // a component or a missing asset: the element says what it uses
        }
      const time = times?.get(id);
      return [`<element id="${id}" path="${f.path}"${time ? ` time="${time}"` : ''}>${json}${asset}</element>`];
    });
  }

  /** One @-mention as the agent reads it: what it is, and what is known about it (its judged examples first). */
  private describeRef(r: Ref, composition?: string): string {
    const tag = r.focus ? 'looking-at' : 'mention';
    const esc = (x: string) => x.replace(/"/g, "'");
    const lib = new Library(this.project);
    const verdicts = (es: { id: string; verdict?: string; note: string }[]) =>
      es.map((e) => `\n  <example id="${e.id}" verdict="${e.verdict}">${e.note}</example>`).join('');
    try {
      if (r.kind === 'asset') {
        const a = this.project.get('assets', r.id) as { type?: string; description?: string };
        const es = lib.examples({ asset: r.id });
        return `<${tag} kind="asset" name="${r.id}" type="${a.type ?? ''}" description="${esc(a.description ?? '')}">${verdicts(es)}\n</${tag}>`;
      }
      if (r.kind === 'composition') {
        const raw = this.project.get('compositions', r.id) as { meta?: { title?: string } };
        const open = notesOf(this.project, r.id).filter((n) => !n.mark && n.status === 'open').length;
        return `<${tag} kind="composition" name="${r.id}" title="${esc(raw.meta?.title ?? r.id)}" open-notes="${open}"/>`;
      }
      if (r.kind === 'example') {
        const e = lib.examples().find((x) => x.id === r.id);
        return e ? `<${tag} kind="example" ${exampleAttrs(e)}>${e.note}</${tag}>` : `<${tag} kind="example" id="${r.id}"/>`;
      }
      if (r.kind === 'reference') {
        const v = probeReference(this.project.dir, r.id);
        const es = lib.examples({ reference: v.path });
        const d = v.path.startsWith('media/') ? descriptionOf(this.project, v.path) : undefined;
        return `<${tag} kind="reference" path="${esc(v.path)}" duration="${v.duration}" size="${v.width}x${v.height}" fps="${v.fps}">${d ? '\n  ' + describedLine(d) : ''}${es
          .map((e) => `\n  <example ${exampleAttrs(e)}>${e.note}</example>`)
          .join('')}\n</${tag}>`;
      }
      if (r.kind === 'codebase') {
        const c = summarize(splitCodeId(codebases(this.project.config), r.id).codebase);
        return `<${tag} kind="codebase" name="${c.name}" folder="${esc(c.path)}" files="${c.files}" components="${c.components}" styles="${c.styles}">${c.tokens
          .map((t) => `\n  <tokens path="${esc(path.join(c.path, t))}"/>`)
          .join('')}\n</${tag}>`;
      }
      if (r.kind === 'code') {
        // a file or a folder of the product's source, where it is on disk: the agent reads it with its own tools
        const { codebase, path: rel } = splitCodeId(codebases(this.project.config), r.id);
        const f = inside(codebase, rel);
        const folder = fs.statSync(f).isDirectory();
        return `<${tag} kind="${folder ? 'code-folder' : 'code'}" codebase="${codebase.name}" path="${esc(f)}"${folder ? '' : ` role="${roleOf(rel)}"`}/>`;
      }
      if (r.kind === 'site') {
        // a website to make a promo of: its pictures (to look at, and to show: src is what an image element takes), its
        // parts with their words, and the values it uses, so the film shows what it says in its own look
        const w = getSite(this.project.dir, r.id);
        const st = w.style;
        const tokens = siteTokens(w) as Record<string, { $value: string; $extensions?: { dark: string } }>;
        const size = (k: string) => (k === 'full' && w.full ? ` w="${w.full.w}" h="${w.full.h}"` : k === 'full' ? '' : ' w="1440" h="900"');
        // with the page's own elements kept, the pictures are only to look at: the film is built from the elements
        const live = (w.parts ?? []).length > 0;
        const shots = Object.entries(w.shots).map(
          ([k, v]) => `\n  <picture theme="${k}" path="${esc(path.join(this.project.dir, v))}"${live ? '' : ` src="/${esc(v)}"`}${size(k)}/>`,
        );
        const sections = live
          ? (w.parts ?? []).map(
              (x) =>
                `\n  <part html="${esc(x.html)}" w="${x.w}" h="${x.h}" heading="${esc(x.heading)}">${esc(x.text.slice(0, 300))}${x.elements
                  .map(
                    (e) =>
                      `\n    <element kind="${e.kind}" html="${esc(e.html)}" x="${e.x}" y="${e.y}" w="${e.w}" h="${e.h}">${esc(e.text.slice(0, 120))}</element>`,
                  )
                  .join('')}\n  </part>`,
            )
          : (w.sections ?? []).map(
              (x) => `\n  <section src="/${esc(x.shot)}" y="${x.y}" w="${x.w}" h="${x.h}" heading="${esc(x.heading)}">${esc(x.text)}</section>`,
            );
        return `<${tag} kind="site" name="${w.name}" url="${esc(w.url)}" title="${esc(w.title)}">
  <description>${esc(st.description)}</description>${shots.join('')}${sections.join('')}
  <colors>${st.colors.map((c) => `${c.as} ${c.color} ${Math.round(c.share * 100)}%`).join('; ')}</colors>
  <fonts${w.fonts ? ' loaded="true"' : ''}>${st.fonts.map((f) => `${f.family} ${Math.round(f.share * 100)}%`).join('; ')}</fonts>
  <radii>${st.radii.map((x) => `${x.radius} ×${x.count}`).join('; ')}</radii>${
    Object.keys(tokens).length
      ? `\n  <tokens>${Object.entries(tokens)
          .slice(0, 60)
          .map(([k, t]) => `{site.${w.name}.${k}} ${t.$value}${t.$extensions ? ` / dark ${t.$extensions.dark}` : ''}`)
          .join('; ')}</tokens>`
      : ''
  }
  <headings>${esc(st.headings.join(' | '))}</headings>
  <buttons>${esc(st.buttons.join(' | '))}</buttons>
</${tag}>`;
      }
      if (r.kind === 'token') {
        // one of the project's own design tokens: layers take it by its ref, and changing it changes every one of them
        const n = at(readOwn(this.project), pathOf(r.id));
        const v = (x: unknown) => (typeof x === 'string' ? x : JSON.stringify(x));
        const dark = (n?.$extensions as { dark?: unknown } | undefined)?.dark;
        const uses = usesOf(this.project, `{${pathOf(r.id).join('.')}}`).reduce((s, u) => s + u.count, 0);
        return n
          ? `<${tag} kind="token" ref="{${esc(r.id)}}" type="${String(n.$type ?? '')}" value="${esc(v(n.$value))}"${dark !== undefined ? ` dark="${esc(v(dark))}"` : ''} uses="${uses}"${typeof (n.$extensions as { name?: unknown } | undefined)?.name === 'string' ? ` name="${esc(String((n.$extensions as { name: string }).name))}"` : ''}${typeof n.$description === 'string' ? ` description="${esc(n.$description)}"` : ''}/>`
          : `<${tag} kind="token" ref="{${esc(r.id)}}" gone="true"/>`;
      }
      if (r.kind === 'rule') {
        // a lint rule of the project's taste: what it measures and bounds, why, and the cases it must keep telling apart
        const taste = this.project.taste();
        const x = taste.rules.find((k) => k.id === r.id);
        if (x)
          return `<${tag} kind="rule" id="${x.id}" from="${taste.ruleFrom[x.id] === 'style' ? `style ${taste.style.name}` : 'TASTE.md'}" lint="taste/${x.id}" severity="${x.severity}" bound="${esc(boundOf(x))}">${x.because ? `\n  <because>${x.because}</because>` : ''}${(
            x.cases ?? []
          )
            .map((k) => `\n  <case id="${esc(k.id)}" verdict="${k.verdict}" value="${esc(String(k.value))}"/>`)
            .join('')}\n</${tag}>`;
        const code = describeRules(this.project).find((k) => k.id === r.id);
        if (code)
          return `<${tag} kind="rule" id="${code.id}" from="lint/${code.id}.ts" lint="project/${code.id}" path="${esc(code.file)}">${code.description}</${tag}>`;
      }
      if (r.kind === 'layer' && (r.composition ?? composition)) {
        // a layer the person pointed at, as it is now, so it can be changed straight away
        const of = (r.composition ?? composition)!;
        const [block] = this.layerBlocks(this.project.get('compositions', of), [r.id]);
        if (block) return `<${tag} kind="element" composition="${of}">\n  ${block}\n</${tag}>`;
      }
      if (r.kind === 'media') {
        const d = descriptionOf(this.project, r.id);
        return d
          ? `<${tag} kind="media" path="${esc(r.id)}" type="${mediaKind(r.id) ?? ''}">${describedLine(d)}</${tag}>`
          : `<${tag} kind="media" path="${esc(r.id)}" type="${mediaKind(r.id) ?? ''}" described="no"/>`;
      }
      if (r.kind === 'note' && r.composition) {
        const n = notesOf(this.project, r.composition).find((x) => x.id === r.id);
        if (n)
          return `<${tag} kind="note" id="${n.id}" composition="${r.composition}" t="${n.t}"${n.to !== undefined ? ` to="${n.to}"` : ''} status="${n.status}">${n.text}</${tag}>`;
      }
    } catch {
      // a mention of something since deleted still says what it was
    }
    return `<${tag} kind="${r.kind}" id="${r.scene ? r.scene + '/' : ''}${r.id}"/>`;
  }

  /** The guides every project has (MOGA's, and the project's own): how to make a kind of film, one line each. */
  private guidesNote(): string {
    const guides = this.skills().filter((s) => s.kind === 'guide');
    if (!guides.length) return '';
    return `Guides. Before you build a new film or a new part of one, read the one or two guides that fit it, in one call (run lookup { ref: ["skill:<name>", …] }), and follow them. Skip them for an edit to what is there.\n${guides.map((g) => `- ${g.name}: ${g.description}`).join('\n')}`;
  }

  /** The files under media/, one line each: path, length, and what it shows where someone described it. */
  private mediaLines(): string {
    const root = path.join(this.project.dir, 'media');
    const out: string[] = [];
    const all = readDescriptions(this.project);
    const walk = (d: string) => {
      for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (mediaKind(e.name)) {
          const ref = path.relative(this.project.dir, f).split(path.sep).join('/');
          let len = '';
          try {
            len = mediaKind(e.name) === 'image' ? '' : ` ${+probeReference(this.project.dir, ref).duration.toFixed(1)} s`;
          } catch {
            // not a file ffprobe reads: no length
          }
          const said = describedLine(descriptionOf(this.project, ref, all));
          out.push(`- ${ref} (${mediaKind(e.name)}${len})${said ? `: ${said}` : ''}`);
        }
      }
    };
    walk(root);
    return out.join('\n');
  }

  /** What the agent is told about the product's codebases, when the project links any. */
  private codeNote(): string {
    const all = codebases(this.project.config);
    if (!all.length) return '';
    return `The product's own source is linked (${all.map((c) => `${c.name} at ${c.path}`).join('; ')}). When a video shows the product, build it from that source: read its tokens and components with your file tools, carry its colours, corners, type and motion into the project's tokens, and rebuild its screens with the same structure, copy and spacing. A <mention kind="code">, "code-folder" or "codebase" is what the person pointed at: read it first. Never change files in a codebase.`;
  }

  /** The standing instructions of a conversation: how to work, kept short, the same on every turn (it opens every
   * request, so a change would void the provider's cache of all that follows). What depends on the turn goes in
   * the message: the composition the person is on, and how to treat a kind of thing once they point at it. */
  system(c?: Chat): string {
    if (c?.orchestrator) return orchestratorSystem(this.project.name, this.claims);
    // a conversation saved before the rename names its mode lite or cut
    const mode = modeOf(c?.mode);
    if (mode) return modeSystem(mode, this.project.name, { components: () => this.project.components(), media: () => this.mediaLines() });
    const parts = [
      `You are the agent inside MOGA, working on the motion-graphics project "${this.project.name}". Read and change the project only through MOGA's tools (they keep its history, its checks and the app in step): search finds or lists anything it holds by kind (compositions, assets, templates, media, references, feedback, rules, tokens, presets, components…), lookup opens one, remove deletes one. Your file tools are for code: the product's codebase and lint/<id>.ts. To change a text file in the project (TASTE.md, a skill, a note), use edit or write, never a shell command: they go ahead without asking, a command that writes waits for the person. Not every MOGA operation is loaded: load_tools lists the others.`,
      `Work quickly, in few steps. Most requests are one or two edits:
1. Find it. <composition-now> indexes the composition as it is now: the compositions nested in it with their times (each is an element of this composition: pass composition = this one, element = its id), one line per element as a tree, front to back (id, asset, patch path, when it shows, text, own props, motion, keyed props, open feedback), then <assets-used> and <tokens-used> values. Trust it, and read a part in full only for what it leaves out (get_composition { name, element }: keyframes, long props; timeline { composition, t }: what is on screen at a time, each element with its box, center, corners and place in the frame, at a list of times, or over a stretch with t and to, such as a transition). <moment>, <note> and <mention> tags say where the person pointed, with each pointed layer in full. <motion-presets> and <color-roles> list what you can pick from: call search (kind preset or token) only for a preset's steps or another kind of token. Do not call search, taste or features unless the request needs them. To find a picture, clip, sound or component by what it shows, search with words first: one someone looked at before says what it shows (and what happens when, for a clip), and <media-used> says it for those in the composition; look only at what is not described yet, then describe it in the same step as your next call (spans for a clip), so no one looks at it again. Call reads that do not depend on each other together, in one step.
2. Change it. One edit_elements call for every element you change: props (it sets props an element takes from its asset too), start and end, motion presets, keyframes, order; align and distribute line elements up instead of computing pixels. Anything else (adding, removing, transitions): patch_composition, every change in one call; something new reuses an asset judged good (search kind asset). When your turn ends, lint renders what you changed (overflow, overlap, safe area) and sends back any errors: fix them; no separate lint call.
3. Check. Lint is the check. Do not check again with timeline or look unless the person asked about placement or the change moved something lint cannot see. Then reply in the person's language in a line or two: what you changed where (and at which moment), and the idea behind the change. When the edit finishes the request, pass that reply with the call (reply): if the edit succeeds and lint finds nothing the turn ends there, otherwise you see why and go on.`,
      `Feedback. When the index shows feedback on what you change (feedback:N), read the trail first (every note's thread, each earlier fix and whether it was accepted); with none, skip it. A <note> or <moment> brings the trail of what it points at (<trail>, or trail="none" when there is nothing to read): do not call trail for those elements. Build on it: do not undo an accepted fix or bring back what the person moved away from (an edit that does gets a reminder in its result); when they ask for an older value or version, set it or restore. When a change answers a note or mark, pass feedback: [its id] on every operation that makes it. Pass confidence on every change: high when the person asked for exactly this or you measured it, medium when you inferred it from the taste, a rule or earlier feedback, low when you are guessing or change something they did not mention. Changes below the person's threshold wait for them, so say it honestly rather than high by habit. Never resolve feedback yourself. When the person says something is good or bad, record it with mark_example (scope and region exactly as pointed) before changing anything. Leave basis out of most edits. Only when a ref a tool answer gave you (a rule:, feedback: or commit: from search, lookup or the trail, or taste) shaped the change, pass basis: [those refs]; a made-up ref fails the edit. Search for them only when the request is about taste or earlier feedback.`,
      `Vague taste ("颜色有点土", "太挤了") can be measured: search kind feature with their words, ask which feature they mean (offer the two or three likeliest), make two or three variants that change only it, record their choice with pick_variant; after a few picks offer distill's top proposal as a rule in their words, and accept_rule only when they agree. A standard one bound cannot say is code: write lint/<id>.ts, then check_lint_rule { id }.`,
      `Asking. When a request to make something is a sentence or two and leaves open what would change the whole film (length, aspect, look, language, a voice or music) and the project, its taste and its references do not tell you, ask before you build: one question call (AskUserQuestion in Claude Code, ask_person otherwise) with up to four questions, each two to four options with the one you recommend first. Decide everything else yourself (palette, easing, layout, timing) and say what you chose. Do not ask when the request already says it, or about an edit to something that exists; when they skip, decide and go on.`,
      this.guidesNote(),
      this.codeNote(),
    ];
    return parts.filter(Boolean).join('\n');
  }
  /** How to treat a kind of thing the person points at, said with the first message that points at one. */
  private guide(c: Chat, m: Message): string[] {
    const before = new Set(c.messages.filter((x) => x.id !== m.id && x.at <= m.at).flatMap((x) => (x.refs ?? []).map((r) => r.kind)));
    const now = new Set((m.refs ?? []).map((r) => r.kind));
    return (Object.keys(GUIDE) as (keyof typeof GUIDE)[]).filter((k) => now.has(k) && !before.has(k)).map((k) => `<how-to kind="${k}">${GUIDE[k]}</how-to>`);
  }
  /** Add the person's message and run the agent's turn. With background, return at once; the chat file updates as the turn goes. */
  async send(i: {
    chat: string;
    text: string;
    refs?: Ref[];
    quotes?: Quote[];
    skill?: string;
    engine?: EngineId;
    /** The model to answer with from here on; with engine, that engine's (none: its default). */
    model?: string;
    /** The api engine's model service to answer with from here on. */
    provider?: string;
    background?: boolean;
    /** A message the person did not write (Message.from). */
    from?: Message['from'];
    reports?: Message['reports'];
  }): Promise<{ chat: Chat; reply: Message }> {
    // an orchestrator takes one message at a time: the next waits for the turn in flight (it is short: it hands out)
    const wait = this.turns.get(i.chat);
    if (wait && this.get(i.chat).orchestrator) {
      await wait.catch(() => {});
      return this.send(i);
    }
    const c = this.get(i.chat);
    if (this.running.has(c.id)) throw new Error('the agent is still answering in this chat; wait, or stop it');
    // a model service named alone is the api engine's
    const to = i.engine ?? (i.provider ? 'api' : undefined);
    if (to && to !== c.engine) {
      // a new engine cannot resume another engine's session, nor answer with the last one's model
      c.engine = to;
      delete c.session;
      fs.rmSync(this.file(c.id).replace(/\.json$/, '.context'), { force: true });
      delete c.model;
      delete c.provider;
    }
    if (i.model) c.model = i.model;
    if (i.provider && c.engine === 'api') c.provider = i.provider;
    const engine = ENGINES[c.engine];
    const ok = engine.available(c.provider);
    if (!ok.ok) throw new Error(`${engine.label} is not available: ${ok.detail}`);
    const user: Message = {
      id: newId('m'),
      role: 'user',
      text: i.text,
      at: now(),
      ...(i.refs?.length ? { refs: i.refs } : {}),
      ...(i.quotes?.length ? { quotes: i.quotes } : {}),
      ...(i.skill ? { skill: i.skill } : {}),
      ...(i.from ? { from: i.from } : {}),
      ...(i.reports ? { reports: i.reports } : {}),
    };
    const on = user.refs?.find((r) => r.kind === 'composition' && r.focus)?.id ?? c.composition;
    // an api engine goes on from the conversation as the model last read it (prefix cached): the composition's index
    // once, then only what changed since the agent last looked (the agent knows its own edits from its tool calls)
    const api = APPEND_ONLY.has(c.engine);
    let context = api ? this.context(c.id) : undefined;
    if (context && context.tokens > COMPACT_AT) context = this.compact(c, context);
    const seen = context?.seen;
    const prompt = this.compose(c, user, false, on && seen?.composition === on ? this.changed(on, seen.index) : undefined);
    // an engine without a session of this conversation (DeepSeek before this, any engine switched to mid-conversation,
    // whose session cannot carry over) gets the conversation so far, so a switch keeps the thread
    const history =
      c.session || context
        ? ''
        : c.messages
            // a turn that failed taught the model nothing: leave it and its question out
            .filter((m, k, all) => m.status !== 'error' && !(m.role === 'user' && all[k + 1]?.status === 'error'))
            .map((m) => `<${m.role}>\n${m.role === 'user' ? this.compose(c, m, true) : m.text}\n</${m.role}>`)
            .join('\n');
    const reply: Message = {
      id: newId('m'),
      role: 'agent',
      text: '',
      at: now(),
      engine: c.engine,
      ...(c.model ? { model: c.model } : {}),
      ...(c.provider ? { provider: c.provider } : {}),
      tools: [],
      status: 'running',
      checkpoint: versions.checkpoint(this.project),
    };
    if (!c.messages.length && c.title === '新对话') c.title = i.text.slice(0, 24) || (i.skill ? '/' + i.skill : c.title);
    c.messages.push(user, reply);
    this.save(c);
    const abort = new AbortController();
    this.running.set(c.id, abort);
    const here = folderKey(this.project.dir);
    working.set(here, (working.get(here) ?? 0) + 1);
    const live = { reply: reply.id, events: [] as TurnEvent[], end: undefined as Message | undefined, listeners: new Set<() => void>() };
    this.live.set(c.id, live);
    const tell = () => live.listeners.forEach((f) => f());
    let last = 0;
    // how much the model read on the turn's last request: how big the conversation has grown
    let read = 0;
    const flush = (force = false) => {
      if (!force && Date.now() - last < 250) return;
      last = Date.now();
      this.save(c);
    };
    // every step of the turn, and every operation it runs in this process, carries the turn in the log (FR11)
    const scope = { chat: c.id, turn: reply.id };
    log('info', 'agent.turn', { ...scope, data: { engine: c.engine, skill: i.skill ?? null, chars: i.text.length } });
    const run = withScope(scope, () =>
      engine
        .turn(
          {
            system: this.system(c),
            ...(c.orchestrator ? { mode: 'orchestrate' as const, tools: this.assignmentTools(c) } : modeOf(c.mode) ? { mode: modeOf(c.mode) } : {}),
            prompt: history ? `${history}\n\n${prompt}` : prompt,
            session: c.session,
            ...(context ? { transcript: context.transcript } : {}),
            conversation: c.id,
            turn: reply.id,
            projectDir: this.project.dir,
            dirs: codebases(this.project.config).map((x) => x.path),
            repo: this.repo,
            signal: abort.signal,
            ...(c.model ? { model: c.model } : {}),
            ...(c.provider ? { provider: c.provider } : {}),
            ask: (a) =>
              new Promise<boolean>((answer) => {
                const id = newId('q');
                this.asks.set(id, { chat: c.id, reply, answer });
                reply.asks = [...(reply.asks ?? []), { id, tool: a.tool, ...(a.title ? { title: a.title } : {}) }];
                abort.signal.addEventListener('abort', () => this.asks.has(id) && this.answer(c.id, id, false), { once: true });
                log('info', 'agent.ask', { ...scope, data: { ask: id, tool: a.tool, title: a.title } });
                live.events.push({ kind: 'ask', ask: { id, ...a } });
                tell();
                flush(true);
              }),
            // what the agent asks the person before it goes on: the turn waits on their picks (none once it is stopped)
            question: (questions) =>
              new Promise<Answers>((resolve) => {
                const id = newId('q');
                this.asks.set(id, { chat: c.id, reply, answer: (_, answers) => resolve(answers ?? {}) });
                reply.asks = [...(reply.asks ?? []), { id, tool: 'ask_person', questions }];
                abort.signal.addEventListener('abort', () => this.asks.has(id) && this.answer(c.id, id, false), { once: true });
                log('info', 'agent.ask', { ...scope, data: { ask: id, tool: 'ask_person', questions: questions.length } });
                live.events.push({ kind: 'ask', ask: { id, tool: 'ask_person', questions } });
                tell();
                flush(true);
              }),
          },
          (e) => {
            // what a model call used goes to the usage ledger; the reply keeps only its totals, to show under it once done
            if (e.kind === 'usage') {
              read = e.usage.input + e.usage.cacheRead + e.usage.cacheWrite;
              const u = reply.usage ?? {};
              reply.usage = { input: (u.input ?? 0) + e.usage.input + e.usage.cacheRead + e.usage.cacheWrite, output: (u.output ?? 0) + e.usage.output };
              return recordUsage({ ...e.usage, engine: c.engine, purpose: 'chat', billing: e.billing, project: this.project.name, chat: c.id });
            }
            if (e.kind === 'tool')
              log(e.call.ok === false ? 'warn' : 'info', 'agent.tool', { ...scope, ok: e.call.ok !== false, data: { tool: e.call.name, input: e.call.input } });
            if (e.kind === 'text') reply.text += (reply.text ? '\n\n' : '') + e.text;
            else if (e.kind === 'thinking') reply.thinking = [...(reply.thinking ?? []), { text: e.text, at: reply.text.length, tools: reply.tools!.length }];
            else if (e.kind === 'tool') reply.tools!.push({ ...e.call, at: reply.text.length });
            live.events.push(e);
            tell();
            flush();
          },
        )
        .then((r: TurnResult) => {
          reply.text = r.text || reply.text;
          // where each call fell in the text, as it streamed (the engine's list is the same calls, in the same order)
          reply.tools = r.tools.map((t, k) => ({ ...t, at: t.at ?? reply.tools?.[k]?.at }));
          reply.status = 'done';
          reply.usage = { ...reply.usage, ms: Date.now() - Date.parse(reply.at) };
          if (r.model) reply.model = r.model;
          if (r.session) c.session = r.session;
          if (api && r.transcript)
            this.keep(c.id, { transcript: r.transcript, tokens: read, ...(on ? { seen: { composition: on, index: this.current(on) } } : {}) });
          log('info', 'agent.turn_end', { ...scope, ok: true, ms: reply.usage.ms, data: { model: r.model, tools: r.tools.length, ...reply.usage } });
        })
        .catch((e: Error) => {
          reply.status = 'error';
          reply.error = e.message;
          reply.ref = logError('agent.turn_end', e, {
            ...scope,
            ms: Date.now() - Date.parse(reply.at),
            data: { engine: c.engine, tools: reply.tools?.length ?? 0 },
          });
        })
        .finally(() => {
          // files the agent changed with its own tools after its last MOGA operation are this turn's change too
          try {
            versions.settle(this.project, { kind: 'agent', surface: 'mcp', by: { chat: c.id, message: reply.id } });
          } catch {
            // history that cannot be written does not end the turn badly; the next change records it
          }
          this.running.delete(c.id);
          if ((working.get(here) ?? 0) > 1) working.set(here, working.get(here)! - 1);
          else working.delete(here);
          flush(true);
          live.end = reply;
          tell();
          if (this.live.get(c.id) === live) this.live.delete(c.id);
        }),
    );
    this.turns.set(c.id, run);
    void run.finally(() => {
      if (this.turns.get(c.id) === run) this.turns.delete(c.id);
      // an assignment's turn that its orchestrator started reports back; an orchestrator's own turn takes the reports
      // that came in while it worked
      if (c.parent && i.from === 'orchestrator') void this.report(c.parent);
      if (c.orchestrator) void this.report(c.id);
    });
    if (!i.background) await run;
    return { chat: c, reply };
  }

  /** Whether assignments own the elements they change (claims.ts); MOGA_ASSIGN_CLAIMS=0 turns it off (the A/B). */
  claims = process.env.MOGA_ASSIGN_CLAIMS !== '0';
  private orchestratorOf(id: string): Chat {
    const o = this.get(id);
    if (!o.orchestrator) throw new Error(`chat ${id} is not an orchestrator`);
    return o;
  }
  private assignmentOf(orchestrator: string, chat: string): Chat {
    const c = this.get(chat);
    if (c.parent !== orchestrator) throw new Error(`chat ${chat} is not an assignment of this orchestrator (list_assignments lists them)`);
    return c;
  }
  private statusOf(c: Chat): AssignmentStatus {
    if (c.resolved) return 'resolved';
    if (this.running.has(c.id)) return 'working';
    return c.messages.at(-1)?.status === 'error' ? 'error' : 'idle';
  }
  /** An orchestrator's assignments, most recently active first (every one not resolved, unless a status is asked). */
  assignments(orchestrator: string, f: { status?: AssignmentStatus | 'open' | 'all'; mode?: string; composition?: string; q?: string } = {}) {
    this.orchestratorOf(orchestrator);
    const q = f.q?.trim().toLowerCase();
    return this.list()
      .filter((x) => x.parent === orchestrator)
      .map((x) => this.get(x.id))
      .map((c) => ({ c, status: this.statusOf(c) }))
      .filter(({ status }) => (!f.status || f.status === 'open' ? status !== 'resolved' : f.status === 'all' || status === f.status))
      .filter(({ c }) => !f.mode || modeOfChat(c.mode) === f.mode)
      .filter(({ c }) => !f.composition || c.composition === f.composition)
      .filter(({ c }) => !q || [c.title, c.brief ?? '', ...c.messages.map((m) => m.text)].some((t) => t.toLowerCase().includes(q)))
      .map(({ c, status }) => {
        const last = [...c.messages].reverse().find((m) => m.role === 'agent');
        return {
          chat: c.id,
          title: c.title,
          ...(c.brief ? { brief: c.brief } : {}),
          mode: modeOfChat(c.mode),
          ...(c.composition ? { composition: c.composition } : {}),
          status,
          ...(c.owns?.length ? { owns: c.owns } : {}),
          report: (last?.error || last?.text || '').replace(/\s+/g, ' ').slice(0, 160),
        };
      });
  }
  /** What the person said to an orchestrator's assignments directly since it was last told, with each reply so far;
   * marked as told. '' when nothing. */
  private relay(orchestrator: string): string {
    const out: string[] = [];
    for (const x of this.list().filter((k) => k.parent === orchestrator)) {
      const c = this.get(x.id);
      let told = false;
      c.messages.forEach((m, k) => {
        if (m.role !== 'user' || m.from || m.relayed) return;
        const r = c.messages[k + 1];
        const answer = r?.status === 'running' ? '(still answering)' : (r?.error ? `failed: ${r.error}` : (r?.text ?? '')).replace(/\s+/g, ' ').slice(0, 300);
        out.push(
          `<person-to-assignment chat="${c.id}" title="${c.title.replace(/"/g, "'")}">\nperson: ${m.text}\nassignment: ${answer}\n</person-to-assignment>`,
        );
        m.relayed = told = true;
      });
      if (told) this.save(c);
    }
    return out.join('\n');
  }
  /** An orchestrator's open assignments, one line each, as its messages carry them. */
  private openAssignments(orchestrator: string): string {
    const open = this.assignments(orchestrator).slice(0, 12);
    if (!open.length) return '<assignments open="0"/>';
    return `<assignments open="${open.length}">\n${open
      .map((a) => `- ${a.chat} [${a.mode}] ${a.status} "${a.title}"${a.owns ? ` owns:${a.owns.join(',')}` : ''}${a.composition ? ` on:${a.composition}` : ''}`)
      .join('\n')}\n</assignments>`;
  }
  /** Starts an assignment for an orchestrator: a chat of its own in the mode given, sent its instructions at once. */
  async createAssignment(
    orchestrator: string,
    a: { title: string; mode?: string; text: string; brief?: string; composition?: string; owns?: string[] },
    from: 'orchestrator' | 'person' = 'orchestrator',
  ) {
    const o = this.orchestratorOf(orchestrator);
    const mode = modeOfChat(a.mode);
    const owns = this.claims ? [...new Set(a.owns ?? [])] : [];
    // an element goes to one open assignment: a second claim on it is refused, naming the owner
    if (owns.length) {
      const on = a.composition || o.composition;
      const ids = new Set<string>();
      const walk = (els: Layer[] = []) => els.forEach((e) => (ids.add(e.id), walk((e as { elements?: Layer[] }).elements)));
      try {
        if (on) walk(migrate(this.project.get('compositions', on)).elements as Layer[]);
      } catch {
        // a composition not made yet has nothing to own
      }
      const unknown = owns.filter((e) => !ids.has(e));
      if (unknown.length)
        throw new Error(
          `no element ${unknown.join(', ')} in ${on ?? 'the composition'}: owns takes element ids from the index (the first word of a line), not paths`,
        );
      const taken = this.assignments(orchestrator).flatMap((x) => (x.owns ?? []).filter((e) => owns.includes(e)).map((e) => `${e} (${x.title}, ${x.chat})`));
      if (taken.length) throw new Error(`already owned by an open assignment: ${taken.join(', ')}. Send the part to that one, or resolve it first`);
    }
    const c = this.create(
      { engine: o.engine, model: o.model, provider: o.provider, ...(mode === 'design' ? {} : { mode }) },
      a.composition || o.composition,
      a.title,
      { parent: o.id, ...(a.brief ? { brief: a.brief } : {}), ...(owns.length ? { owns } : {}) },
    );
    await this.send({ chat: c.id, text: a.text, background: true, ...(from === 'orchestrator' ? { from } : {}) });
    return { chat: c.id, title: c.title, mode, status: 'working' as const, ...(owns.length ? { owns } : {}) };
  }
  /** The next instructions to an assignment: a resolved one is reopened, one still working refuses. */
  async sendToAssignment(orchestrator: string, chat: string, text: string, from: 'orchestrator' | 'person' = 'orchestrator') {
    const c = this.assignmentOf(orchestrator, chat);
    if (this.running.has(c.id)) throw new Error(`"${c.title}" is still working: wait for its report`);
    if (c.resolved) this.resolveAssignment(orchestrator, chat, true);
    await this.send({ chat, text, background: true, ...(from === 'orchestrator' ? { from } : {}) });
    return { chat, title: c.title, status: 'working' as const, ...(c.resolved ? { reopened: true } : {}) };
  }
  /** One assignment in full: what it was asked, its last report, and every field its changes set. */
  readAssignment(orchestrator: string, chat: string) {
    const c = this.assignmentOf(orchestrator, chat);
    const asked = c.messages.filter((m) => m.role === 'user').map((m) => m.text);
    const last = [...c.messages].reverse().find((m) => m.role === 'agent');
    const mine = versions.commits(this.project).filter((x) => x.author.by?.chat === c.id && x.parent && !x.reverts && !x.undoes);
    const changes = mine.flatMap((x) =>
      versions
        .diff(this.project, x.parent!, x.id)
        .files.flatMap((f) => f.changes.slice(0, 40).map((ch) => ({ file: f.path, path: ch.path, before: short(ch.before), after: short(ch.after) }))),
    );
    return {
      chat: c.id,
      title: c.title,
      ...(c.brief ? { brief: c.brief } : {}),
      mode: modeOfChat(c.mode),
      status: this.statusOf(c),
      ...(c.owns?.length ? { owns: c.owns } : {}),
      asked,
      report: last ? { text: last.text, status: last.status, ...(last.error ? { error: last.error } : {}) } : null,
      changes: changes.slice(0, 80),
    };
  }
  /** Resolves an assignment (it leaves the list and gives up what it owns), or reopens one. */
  resolveAssignment(orchestrator: string, chat: string, reopen = false) {
    const c = this.assignmentOf(orchestrator, chat);
    if (!reopen && this.running.has(c.id)) throw new Error(`"${c.title}" is still working: stop it or wait for its report`);
    if (reopen) delete c.resolved;
    else c.resolved = now();
    this.save(c);
    return { chat, title: c.title, status: this.statusOf(c) };
  }
  /** The orchestrator's own tools, run here (they start and follow conversations of this process). */
  private assignmentTools(o: Chat): Tools {
    const json = (v: unknown) => JSON.stringify(v);
    return {
      list: async () => orchestratorTools(this.claims),
      call: async (name, input) => {
        const i = (input ?? {}) as Record<string, any>;
        try {
          if (name === 'create_assignment') return { ok: true, text: json(await this.createAssignment(o.id, i as never)) };
          if (name === 'send_to_assignment') return { ok: true, text: json(await this.sendToAssignment(o.id, i.chat, i.text)) };
          if (name === 'list_assignments') return { ok: true, text: json(this.assignments(o.id, i)) };
          if (name === 'read_assignment') return { ok: true, text: json(this.readAssignment(o.id, i.chat)) };
          if (name === 'resolve_assignment') return { ok: true, text: json(this.resolveAssignment(o.id, i.chat, !!i.reopen)) };
          return { ok: false, text: `unknown tool ${name}` };
        } catch (e) {
          return { ok: false, text: (e as Error).message };
        }
      },
      close() {},
    };
  }
  /** Once every turn an orchestrator started has ended, it gets their reports as one message and answers the person.
   * Reports in a row are capped, so an orchestrator and its assignments never keep each other going. */
  private async report(orchestrator: string) {
    let o: Chat;
    try {
      o = this.orchestratorOf(orchestrator);
    } catch {
      return;
    }
    // the orchestrator still at work reports when its own turn ends
    if (this.turns.has(o.id)) return;
    const kids = this.list()
      .filter((x) => x.parent === o.id)
      .map((x) => this.get(x.id));
    const asked = (c: Chat) => c.messages.at(-2)?.role === 'user' && c.messages.at(-2)?.from === 'orchestrator';
    if (kids.some((c) => this.running.has(c.id) && asked(c))) return;
    const due = kids.filter((c) => asked(c) && c.messages.at(-1)?.role === 'agent' && c.messages.at(-1)?.status !== 'running' && !c.messages.at(-1)?.reported);
    if (!due.length) return;
    let inRow = 0;
    for (const m of [...o.messages].reverse()) {
      if (m.role === 'user' && m.from !== 'report') break;
      if (m.from === 'report') inRow++;
    }
    const reports: Report[] = due.map((c) => {
      const m = c.messages.at(-1)!;
      m.reported = true;
      this.save(c);
      return { chat: c.id, title: c.title, status: m.status === 'error' ? 'error' : 'done', text: m.text, ...(m.error ? { error: m.error } : {}) };
    });
    if (inRow >= REPORTS_IN_A_ROW) return log('warn', 'agent.report_capped', { chat: o.id, data: { reports: reports.length } });
    await this.send({
      chat: o.id,
      text: reportText(reports),
      from: 'report',
      reports: reports.map(({ chat, title, status }) => ({ chat, title, status })),
      background: true,
    }).catch((e: Error) => logError('agent.report', e, { chat: o.id }));
  }
  /** The turn in flight in a chat as an AI SDK UI message stream (text parts, and each MOGA operation the agent ran
   * as a tool part), ending when the turn does. Empty when nothing is running. */
  stream(id: string): ReadableStream<UIMessageChunk> {
    const live = this.live.get(id);
    return createUIMessageStream({
      execute: async ({ writer }) => {
        if (!live) return;
        writer.write({ type: 'start', messageId: live.reply });
        let sent = 0;
        let n = 0;
        for (;;) {
          for (; sent < live.events.length; sent++) {
            const e = live.events[sent];
            if (e.kind === 'text') {
              const tid = `${live.reply}-t${n++}`;
              writer.write({ type: 'text-start', id: tid });
              writer.write({ type: 'text-delta', id: tid, delta: e.text });
              writer.write({ type: 'text-end', id: tid });
            } else if (e.kind === 'thinking') {
              const rid = `${live.reply}-r${n++}`;
              writer.write({ type: 'reasoning-start', id: rid });
              writer.write({ type: 'reasoning-delta', id: rid, delta: e.text });
              writer.write({ type: 'reasoning-end', id: rid });
            } else if (e.kind === 'ask') {
              writer.write({ type: 'data-ask', id: e.ask.id, data: e.ask });
            } else if (e.kind === 'answered') {
              const q = live.events.find((x): x is Extract<TurnEvent, { kind: 'ask' }> => x.kind === 'ask' && x.ask.id === e.id);
              writer.write({ type: 'data-ask', id: e.id, data: { ...q?.ask, id: e.id, allow: e.allow, ...(e.answers ? { answers: e.answers } : {}) } });
            } else if (e.kind === 'tool') {
              const cid = `${live.reply}-c${n++}`;
              writer.write({ type: 'tool-input-available', toolCallId: cid, toolName: e.call.name, input: e.call.input ?? {}, dynamic: true });
              if (e.call.ok === false) writer.write({ type: 'tool-output-error', toolCallId: cid, errorText: 'failed', dynamic: true });
              else writer.write({ type: 'tool-output-available', toolCallId: cid, output: { ok: e.call.ok ?? true }, dynamic: true });
            }
          }
          if (live.end) break;
          // a long silence (a render, a slow tool) still says the turn is alive: something between here and the App
          // may close a stream that sends nothing for a minute, and the App would wait on it for ever
          await new Promise<void>((r) => {
            const f = () => {
              clearTimeout(beat);
              live.listeners.delete(f);
              r();
            };
            const beat = setTimeout(() => {
              writer.write({ type: 'data-alive', data: { at: Date.now() }, transient: true });
              f();
            }, HEARTBEAT.ms);
            live.listeners.add(f);
          });
        }
        if (live.end?.status === 'error') writer.write({ type: 'error', errorText: live.end.error ?? 'error' });
        else writer.write({ type: 'finish' });
      },
    });
  }
  /** The person's answer to what the agent asked: allow or not, or for questions the answers (none: they skipped them).
   * The turn goes on with it. */
  answer(chat: string, id: string, allow: boolean, answers?: Answers) {
    const q = this.asks.get(id);
    if (!q || q.chat !== chat) throw new Error(`nothing asked as "${id}" in this conversation`);
    this.asks.delete(id);
    const said = answers && Object.keys(answers).length ? answers : undefined;
    q.reply.asks = q.reply.asks?.map((x) => (x.id === id ? { ...x, allow, ...(said ? { answers: said } : {}) } : x));
    q.answer(allow, said);
    log('info', 'agent.answered', { chat, turn: q.reply.id, data: { ask: id, allow, answers: said ? Object.keys(said).length : 0 } });
    const live = this.live.get(chat);
    if (live) {
      live.events.push({ kind: 'answered', id, allow, ...(said ? { answers: said } : {}) });
      live.listeners.forEach((f) => f());
    }
    return { answered: id, allow, ...(said ? { answers: said } : {}) };
  }
  stop(id: string) {
    const a = this.running.get(id);
    a?.abort();
    // an orchestrator stops with every assignment of its that is still answering
    const kids = this.list().filter((x) => x.parent === id && this.running.has(x.id));
    for (const k of kids) this.running.get(k.id)?.abort();
    return { stopped: !!a || kids.length > 0 };
  }
}

/** The composition the person is on, as it is at this message: an index, not the document. Each nested
 * composition with its time and transition, and each element on one line (id, what it uses, its JSON Patch path, its text, its own props
 * in brief, motion presets, keyed props, open feedback); then the assets they use and the values of the tokens they
 * name. A pointed layer comes in full with its tag; get_composition { name, element } reads any part in full. */
export function compositionNow(project: Project, name: string): string {
  try {
    const doc = migrate(project.get('compositions', name));
    const fps = doc.meta?.fps ?? 30;
    const sec = (v: Time) => +(toFrames(v, fps, doc.meta?.bpm) / fps).toFixed(3);
    // feedback on each layer (or scene): all of it, since a resolved note keeps the fixes the person accepted
    const said = new Map<string, { all: number; open: number }>();
    for (const n of notesOf(project, name))
      for (const k of new Set(n.layers?.length ? n.layers : [n.layer ?? ''])) {
        const c = said.get(k) ?? { all: 0, open: 0 };
        said.set(k, { all: c.all + 1, open: c.open + (n.status === 'open' ? 1 : 0) });
      }
    const feedback = (k: string) => {
      const c = said.get(k);
      return c ? ` feedback:${c.all}${c.open ? ` (${c.open} open)` : ''}` : '';
    };
    const brief = (v: unknown, max: number) => {
      const j = JSON.stringify(v);
      return j.length > max ? j.slice(0, max) + '…' : j;
    };
    const m = doc.meta ?? {};
    const lines = [
      `<composition-now name="${name}" size="${m.width}x${m.height}" fps="${fps}"${m.theme ? ` theme="${m.theme}"` : ''}${m.seed ? ` seed="${m.seed}"` : ''}${m.background ? ` background="${m.background}"` : ''}${doc.sequence ? ' sequence="true"' : ''}>`,
    ];
    // a tree, as an editor's timeline shows it: each element on one line with when it shows on this composition's
    // clock, a nested composition with the elements it holds under it, each level front to back (the first line is on
    // top, unlike the array, where the last is drawn on top; the path is its place in the array)
    lines.push(
      "  (front to back: the first line of each level is drawn on top; times in seconds on this composition's clock; x and y are an element's centre)",
    );
    const span = new Map<string, string>();
    try {
      const c = project.compiled({ composition: name });
      const fix = (v: number) => +v.toFixed(3);
      for (const g of c.groups) if (g.id) span.set(g.id, `${fix(g.start)}–${fix(g.end)}s`);
      for (const l of layersOf(c)) span.set(l.id, `${fix(l.start)}–${fix(l.end)}s`);
    } catch {
      // a composition that does not compile still gets its index, with the times it states
    }
    const walk = (els: Layer[], base: string, depth: number) =>
      [...els.entries()].reverse().forEach(([li, l]) => {
        const pad = '  '.repeat(depth + 1);
        const at = `${base}/${li}`;
        const stated = l.start !== undefined || l.end !== undefined ? `${sec(l.start ?? 0)}–${l.end !== undefined ? sec(l.end) : 'end'}s` : '';
        // in a sequence: how long a part lasts, or which part an element sits over (its times follow from these)
        const seq = `${l.dur !== undefined ? ` dur:${sec(l.dur)}s` : ''}${l.attach ? ` on:${l.attach.to}${l.attach.at !== undefined ? `+${sec(l.attach.at)}s` : ''}` : ''}${l.sequence ? ' sequence' : ''}`;
        const when = `${(span.get(l.id) ?? stated) ? ` ${span.get(l.id) ?? stated}` : ''}${seq}`;
        if (isGroup(l)) {
          const tr = l.transition as { type?: string; dur?: number } | undefined;
          lines.push(
            `${pad}${l.id} (composition) ${at}${when}${tr?.type ? ` in:${tr.type}${tr.dur ? ' ' + tr.dur + 's' : ''}` : ''}${l.background ? ` background=${l.background}` : ''}${feedback(l.id)}`,
          );
          walk(l.elements ?? [], `${at}/elements`, depth + 1);
          return;
        }
        const { text, ...props } = (l.props ?? {}) as Record<string, unknown>;
        const keys = [...new Set((l.anim ?? []).map((k) => (k as { prop?: string }).prop).filter(Boolean))];
        lines.push(
          `${pad}${l.id} (${l.use ?? l.type ?? ''}) ${at}${when}` +
            (typeof text === 'string' ? ` "${text.slice(0, 40)}${text.length > 40 ? '…' : ''}"` : '') +
            (Object.keys(props).length ? ` ${brief(props, 160)}` : '') +
            (l.motion?.length ? ` motion:${l.motion.map((x) => `${(x as { use?: string }).use}@${(x as { at?: unknown }).at ?? 0}`).join(',')}` : '') +
            (keys.length ? ` keyed:${keys.join(',')}` : '') +
            feedback(l.id),
        );
      });
    walk(doc.elements ?? [], '/elements', 0);
    lines.push('</composition-now>');
    // the assets its layers use (what set_props merges over), and the values of the tokens all of it names
    const used = [
      ...new Set(
        docLayers(doc)
          .map(({ layer: l }) => l.use)
          .filter((u): u is string => typeof u === 'string'),
      ),
    ];
    const assets = used.flatMap((u) => {
      try {
        const a = project.get('assets', u) as { type?: string; props?: unknown; motion?: unknown };
        return [`${u} (${a.type ?? ''}): ${brief({ props: a.props, ...(a.motion ? { motion: a.motion } : {}) }, 300)}`];
      } catch {
        return [];
      }
    });
    if (assets.length) lines.push('<assets-used>', ...assets.slice(0, 30), '</assets-used>');
    // what the pictures, clips and sounds it uses show, as described once someone looked: no look needed to know
    const described = readDescriptions(project);
    const srcs = [
      ...new Set(
        docLayers(doc)
          .map(({ layer: l }) => (l.props as { src?: unknown } | undefined)?.src)
          .filter((x): x is string => typeof x === 'string' && (/^\/?media\//.test(x) || MEDIA_REF.test(x))),
      ),
    ];
    const media = srcs.map((src) => {
      const d = descriptionOf(project, src, described);
      return `${src}: ${d ? describedLine(d) : 'not described yet'}`;
    });
    if (media.length) lines.push('<media-used>', ...media.slice(0, 30), '</media-used>');
    const flat = flattenTokens(project.tokens(), { seed: m.seed, variant: m.variant });
    const named = [...new Set(lines.join('\n').match(/\{[a-z][\w.-]*\}/g) ?? [])];
    const values = named.flatMap((r) => {
      const t = flat[r.slice(1, -1)];
      if (!t) return [];
      const v = (x: unknown) => (typeof x === 'object' ? JSON.stringify(x) : String(x));
      return [`${r} ${v(t.value)}${t.dark !== undefined && v(t.dark) !== v(t.value) ? ` / dark ${v(t.dark)}` : ''}`];
    });
    if (values.length) lines.push('<tokens-used>', ...values.slice(0, 40), '</tokens-used>');
    return lines.join('\n');
  } catch {
    return '';
  }
}

/** What a request picks from, so it need not ask: the project's motion presets by role, with what each does, and
 * its colour roles with their values. Sent with the whole index (once in an api conversation). */
export function pickLists(project: Project): string {
  try {
    const byRole = new Map<string, string[]>();
    for (const [name, p] of Object.entries(project.taste().motion)) {
      const first = (p.description ?? '').split(/\.\s/)[0].slice(0, 60);
      byRole.set(p.role, [...(byRole.get(p.role) ?? []), `${name} (${first})`]);
    }
    const flat = flattenTokens(project.tokens());
    const v = (x: unknown) => (typeof x === 'object' ? JSON.stringify(x) : String(x));
    const colors = Object.entries(flat)
      .filter(([k]) => k.startsWith('md.sys.color.'))
      .map(([k, t]) => `${k.slice('md.sys.color.'.length)} ${v(t.value)}${t.dark !== undefined && v(t.dark) !== v(t.value) ? '/' + v(t.dark) : ''}`);
    return [
      '<motion-presets>',
      ...[...byRole].map(([role, ps]) => `${role}: ${ps.join('; ')}`),
      '</motion-presets>',
      ...(colors.length ? ['<color-roles prefix="md.sys.color.">', colors.join('; '), '</color-roles>'] : []),
    ].join('\n');
  } catch {
    return '';
  }
}
