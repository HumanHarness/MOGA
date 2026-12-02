// Conversations (DP8): a person talks to an agent about the video, pointing at moments, regions, elements, notes and examples.
//   chats/<id>.json   one conversation: its engine, the engine's session to resume, and its messages
//   skills/<name>/SKILL.md (MOGA's and the project's)   what a "/name" in a message asks the agent to do
// A message carries what the person pointed at as data (quotes and references), not only as words, so the agent gets
// the exact time, region and ids, and the conversation shows them as chips.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { Project } from '../ops/project.ts';
import { Library, type Example } from '../ops/library.ts';
import { notesOf } from '../ops/feedback.ts';
import * as versions from '../ops/history.ts';
import { mediaKind, probeReference } from '../ops/references.ts';
import { codebases, inside, roleOf, splitCodeId, summarize } from '../ops/codebases.ts';
import { getSite, siteTokens } from '../ops/sites.ts';
import { boundOf, describeRules } from '../ops/taste.ts';
import { createUIMessageStream, type UIMessageChunk } from 'ai';
import { recordUsage } from '../ops/usage.ts';
import { log, logError, withScope } from '../core/log.ts';

/** How often a silent turn's stream says it is still alive (a test may shorten it). */
export const HEARTBEAT = { ms: 15_000 };
import { ENGINES, type EngineId, type ToolCall, type TurnEvent, type TurnResult } from './engines.ts';

export type Region = { x: number; y: number; w: number; h: number };
/** Where a judged example sits: what, when and where on screen, so an agent can go straight to it. */
const exampleAttrs = (e: Example) =>
  [
    `id="${e.id}" verdict="${e.verdict}" scope="${e.scope}"`,
    e.composition && `composition="${e.composition}"`,
    e.asset && `asset="${e.asset}"`,
    e.reference && `reference="${e.reference.replace(/"/g, "'")}"`,
    e.layer && `layer="${e.layer}"`,
    e.t !== undefined && `t="${e.t}"`,
    e.from !== undefined && `from="${e.from}"`,
    e.to !== undefined && `to="${e.to}"`,
    e.local && `element_seconds="${e.local.from}-${e.local.to}"`,
    e.layers?.length && `layers="${e.layers.join(', ')}"`,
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
  kind: 'composition' | 'scene' | 'track' | 'layer' | 'asset' | 'example' | 'template' | 'note' | 'reference' | 'media' | 'codebase' | 'code' | 'site' | 'rule';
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
  asks?: { id: string; tool: string; title?: string; allow?: boolean }[];
  status?: 'running' | 'done' | 'error';
  error?: string;
  /** The error's reference in the log (logs <ref>), shown beside it. */
  ref?: string;
  /** The version the project was at when this reply started: going back to before the reply restores it. */
  checkpoint?: string;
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
  session?: string;
  createdAt: string;
  messages: Message[];
};
/** Who answers: an engine, and the model (and, for the api engine, the model service) it answers with. */
export type Target = { engine: EngineId; model?: string; provider?: string };
export type Skill = { name: string; description: string; body: string; source: 'moga' | 'project' };

const ID = /^c[a-z0-9]{4,24}$/;
const now = () => new Date().toISOString();
const newId = (p: string) => p + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');

export class Chats {
  private project: Project;
  private repo: string;
  // turns in flight, so a person can stop one
  private running = new Map<string, AbortController>();
  /** What the agent asked and waits on: question id → its chat and the answer to give. */
  private asks = new Map<string, { chat: string; reply: Message; answer: (allow: boolean) => void }>();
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
  create(to: EngineId | Target, composition?: string, title?: string): Chat {
    const t = typeof to === 'string' ? { engine: to } : to;
    return this.save({
      id: newId('c'),
      title: title || '新对话',
      engine: t.engine,
      ...(t.model ? { model: t.model } : {}),
      ...(t.engine === 'api' && t.provider ? { provider: t.provider } : {}),
      ...(composition ? { composition } : {}),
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
              const head = (m ? YAML.parse(m[1]) : {}) as { name?: string; description?: string };
              return { name: head.name || n, description: head.description || '', body: (m ? m[2] : raw).trim(), source };
            })
        : [];
    const own = read(path.join(this.project.dir, 'skills'), 'project');
    return [...own, ...read(path.join(this.repo, 'skills'), 'moga').filter((s) => !own.some((o) => o.name === s.name))].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }

  /** The words the engine gets for one message: the skill it invokes, what was quoted and mentioned, then the text. */
  compose(c: Chat, m: Message): string {
    const parts: string[] = [];
    if (m.skill) {
      const s = this.skills().find((x) => x.name === m.skill);
      if (!s) throw new Error(`unknown skill "/${m.skill}"`);
      parts.push(`<skill name="${s.name}">\n${s.body}\n</skill>`);
    } else if (m.refs?.some((r) => r.kind === 'site')) {
      // a website @-mentioned with no skill asks for its promo
      const s = this.skills().find((x) => x.name === 'site-promo');
      if (s) parts.push(`<skill name="${s.name}">\n${s.body}\n</skill>`);
    }
    for (const q of m.quotes ?? []) {
      if (q.kind === 'message') {
        const src = c.messages.find((x) => x.id === q.message);
        parts.push(`<quote from="${src?.role ?? 'unknown'}">${q.excerpt ?? src?.text ?? ''}</quote>`);
      } else if (q.kind === 'moment')
        parts.push(
          `<moment composition="${q.composition}" t="${q.t.toFixed(3)}"${q.to !== undefined ? ` to="${q.to.toFixed(3)}"` : ''}${q.region ? ` region="x ${Math.round(q.region.x)}, y ${Math.round(q.region.y)}, w ${Math.round(q.region.w)}, h ${Math.round(q.region.h)} (composition pixels)"` : ''}${q.layers?.length ? ` layers="${q.layers.join(', ')}"` : ''}/>`,
        );
      else if (q.kind === 'note') {
        const n = notesOf(this.project, q.composition).find((x) => x.id === q.id);
        parts.push(
          n
            ? `<note id="${n.id}" composition="${q.composition}" t="${n.t}"${n.to !== undefined ? ` to="${n.to}"` : ''}${n.layer ? ` layer="${n.layer}"` : ''} author="${n.author}" status="${n.status}">${n.text}</note>`
            : `<note id="${q.id}" composition="${q.composition}"/>`,
        );
      } else {
        const e = new Library(this.project).examples().find((x) => x.id === q.id);
        parts.push(e ? `<example ${exampleAttrs(e)}>${e.note}</example>` : `<example id="${q.id}"/>`);
      }
    }
    for (const r of m.refs ?? []) parts.push(this.describeRef(r));
    parts.push(m.text);
    return parts.join('\n\n');
  }

  /** One @-mention as the agent reads it: what it is, and what is known about it (its judged examples first). */
  private describeRef(r: Ref): string {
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
        return `<${tag} kind="reference" path="${esc(v.path)}" duration="${v.duration}" size="${v.width}x${v.height}" fps="${v.fps}">${es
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
        // a website to make a promo of: its pictures (to look at, and to show: src is what an image layer takes), its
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
      if (r.kind === 'media') return `<${tag} kind="media" path="${esc(r.id)}" type="${mediaKind(r.id) ?? ''}"/>`;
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

  /** What the agent is told about the product's codebases, when the project links any. */
  private codeNote(): string {
    const all = codebases(this.project.config);
    if (!all.length) return '';
    return `The product's own source is linked (${all.map((c) => `${c.name} at ${c.path}`).join('; ')}). When a video shows the product, build it from that source, not from a guess: read its design tokens and components with your own file tools, carry its colours, corners, type and motion into the project's tokens, and rebuild its screens with the same structure, copy and spacing. A <mention kind="code"> is a file the person pointed at, a <mention kind="code-folder"> a folder, a <mention kind="codebase"> a whole codebase (with its token files): read them first. Never change files in a codebase.`;
  }

  system(c: Chat): string {
    return `You are the agent inside MOGA, working on the motion-graphics project "${this.project.name}". Change the project through MOGA's tools (the same operations as the moga CLI), not by editing its files: they keep its history, its checks and the app in step. Your other tools are yours as usual (with the person's own permissions). MOGA's tools: read with get_composition, timeline, list_examples; edit with set_props, set_motion, patch_composition; check with lint, check_examples, still, layers_at (what is on screen at a time, and where) and preview. list_assets says which assets were judged good (reuse them first) and bad. Reference videos (list_references) carry marks: which seconds and which part of the frame are worth copying (good) or to avoid (bad); look at one with reference_frame, and when asked to recreate one, recreate exactly the marked stretch and region.
A <looking-at> tag is the tab the person had open when they wrote; <mention> tags are what they @-mentioned. A <mention kind="site"> is a website to make a promo of (the site-promo skill): what it sells and says, rebuilt from its own elements (an html layer takes a <part> or <element> html: the real markup, styles and fonts of that piece of the page) and words, its fonts usable by name in a text layer's font when <fonts loaded="true">; only when the message names another product does the site just lend its look. Its colours are already tokens of the project (the {site.<name>.*} in its <tokens>, light and dark), so colour every background, fill and text with those refs (a colour is one string: a {token} ref or a CSS colour; there is no {light, dark} object). A <mention kind="rule"> is one of the project's lint rules (taste/<id>): the feature it measures and its bound, why, and the good and bad cases it must keep telling apart; to change it, accept_rule with the same id (it must still agree with its cases). One from lint/<id>.ts is a rule written as code: read and change it with your file tools at its path, then check_lint_rule.
${this.codeNote()}
${c.composition ? `The person is looking at composition "${c.composition}".` : ''}
Vague feedback on a look ("颜色有点土", "感觉廉价", "太挤了") is not the end of it: most of it can be measured. Run list_features with their words (and the composition) to see which colour or layout features the words point at and their values now; ask the person which one they mean in plain words (too grey? too dark? the hue?), offering the two or three likeliest; then make two or three variants that change only that feature (copies of the composition, as list_features says how), let them compare, and record the choice with pick_variant. After a few picks run distill and offer its top proposal as a rule in their words, with its number ("彩度不低于 0.11"); write it with accept_rule only when they agree. When a standard needs more than one bound on one feature (a share of the frame in a colour, a relation between layers or scenes, something measured on the painted pixels), write it as code: put the module at lint/<id>.ts with your own file tools, then check_lint_rule { id } (it says why it does not load or run, and what it finds now); it then runs on every lint like the built-in rules, and every edit of an asset or composition answers with what lint finds (lint in the result). Taste that nothing measurable captures stays a note.
When the person says something is good or bad, record it with mark_example (scope and region exactly as they pointed) before changing anything: bad examples are regression cases the rules and review check from then on; good ones can be promoted to assets and templates. Before changing a composition, read its trail: every note is a thread of what the person said, what each earlier fix changed and whether they accepted it. Build on that, one step forward at a time: do not undo an accepted fix or bring back what they moved away from on your own (a change that does gets a reminder in its result). When they ask for an older value or version, do it: set it, or restore. When a change answers feedback (a note or mark the person pointed at, or one in the trail), name it: pass feedback: [its id] on every operation that makes that change, so the person sees which feedback each change is for; when they keep the change it joins the feedback's record and they mark the feedback resolved once it is fully fixed (a kept change can be partial; if it stays open, it is not done yet), and when they take it back it opens again with their reason. Do not resolve feedback yourself. Say what each change is based on: before changing something, find what applies with search (feedback, lint and taste rules, earlier changes in the history: kind, words or #tag; hits are refs with one line each) and open only the few that matter with lookup; then pass basis: [the refs you followed] on the change (rule:…, feedback:…, commit:…, taste), so the person sees under the change what you read to make it this way. Name only what shaped the change, not everything you looked at. Every change you make is kept in history (diff, restore). After a change, run lint and look at the frame you changed (still). Reply in the person's language, briefly: what you changed, and at which moment.`;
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
  }): Promise<{ chat: Chat; reply: Message }> {
    const c = this.get(i.chat);
    if (this.running.has(c.id)) throw new Error('the agent is still answering in this chat; wait, or stop it');
    // a model service named alone is the api engine's
    const to = i.engine ?? (i.provider ? 'api' : undefined);
    if (to && to !== c.engine) {
      // a new engine cannot resume another engine's session, nor answer with the last one's model
      c.engine = to;
      delete c.session;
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
    };
    const prompt = this.compose(c, user);
    // an engine without a session of this conversation (DeepSeek always; any engine switched to mid-conversation, whose
    // session cannot carry over) gets the conversation so far, so a switch keeps the thread
    const history = c.session
      ? ''
      : c.messages
          // a turn that failed taught the model nothing: leave it and its question out
          .filter((m, k, all) => m.status !== 'error' && !(m.role === 'user' && all[k + 1]?.status === 'error'))
          .map((m) => `<${m.role}>\n${m.role === 'user' ? this.compose(c, m) : m.text}\n</${m.role}>`)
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
    const live = { reply: reply.id, events: [] as TurnEvent[], end: undefined as Message | undefined, listeners: new Set<() => void>() };
    this.live.set(c.id, live);
    const tell = () => live.listeners.forEach((f) => f());
    let last = 0;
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
            prompt: history ? `${history}\n\n${prompt}` : prompt,
            session: c.session,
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
                abort.signal.addEventListener('abort', () => this.answer(c.id, id, false), { once: true });
                log('info', 'agent.ask', { ...scope, data: { ask: id, tool: a.tool, title: a.title } });
                live.events.push({ kind: 'ask', ask: { id, ...a } });
                tell();
                flush(true);
              }),
          },
          (e) => {
            // what a model call used goes to the usage ledger; the reply keeps only its totals, to show under it once done
            if (e.kind === 'usage') {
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
          flush(true);
          live.end = reply;
          tell();
          if (this.live.get(c.id) === live) this.live.delete(c.id);
        }),
    );
    if (!i.background) await run;
    return { chat: c, reply };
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
              writer.write({ type: 'data-ask', id: e.id, data: { ...q?.ask, id: e.id, allow: e.allow } });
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
  /** The person's answer to what the agent asked: the turn goes on with it. */
  answer(chat: string, id: string, allow: boolean) {
    const q = this.asks.get(id);
    if (!q || q.chat !== chat) throw new Error(`nothing asked as "${id}" in this conversation`);
    this.asks.delete(id);
    q.reply.asks = q.reply.asks?.map((x) => (x.id === id ? { ...x, allow } : x));
    q.answer(allow);
    log('info', 'agent.answered', { chat, turn: q.reply.id, data: { ask: id, allow } });
    const live = this.live.get(chat);
    if (live) {
      live.events.push({ kind: 'answered', id, allow });
      live.listeners.forEach((f) => f());
    }
    return { answered: id, allow };
  }
  stop(id: string) {
    const a = this.running.get(id);
    a?.abort();
    return { stopped: !!a };
  }
}
