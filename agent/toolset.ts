// Which tools an agent turn sends the model (DP8). MOGA has some 150 operations; their schemas are ~43k tokens, and an
// API model reads every one of them again on every step of a turn, so a turn of ten steps read ~450k tokens of schemas
// alone. A conversation sends the file tools, with which it reads and edits a composition's TSX, and the operations it
// reaches for on almost every turn (CORE); every other operation is one line in load_tools' description, which answers with its schema, and run calls it. The functions sent
// never change within a conversation: they come before the messages, so a change would void the provider's cache of
// everything after them.
// An agent gets only the operations pinned in tools.json (AGENT_OPS); the rest are the person's, in the Studio or on
// the command line, and naming one says what to do instead (notForAgents).
/** A tool as a source lists it (the same shape as api-chat.ts's Tool). */
import { endsWith } from './endlint.ts';
import pinned from './tools.json' with { type: 'json' };
import { HANDOUTS, ORCH_READS, ORCH_TOOLS, orchestratorReads } from './orchestrate.ts';
import { MODE_CAMERA, MODE_TOOLS, modeFunction, type ChatMode } from './modes.ts';

type Tool = { name: string; description?: string; inputSchema: unknown };
/** Asking the person (ask.ts): sent from the start where the turn can ask. */
const ASK_TOOL = 'ask_person';
/** An assignment's report to its orchestrator (assignments.ts): sent whenever the turn has it. */
const REPORT_TOOL = 'report_to_orchestrator';

/** What the agent reaches for on almost every turn besides the file tools: find, look, check, find feedback. A
 * composition is changed as its file, with edit and write (issue #1856), each write answering the compiler's errors. */
export const CORE = ['search', 'lookup', 'look', 'lint', 'describe', 'inbox', 'trail'];
/** What an agent may call, and nothing else (issue #1905): the operations pinned in tools.json, sent from the start or
 * loaded with load_tools, and those an A/B bench showed do better than editing the file (approved, with why). Every
 * other operation is the person's, in the Studio or on the command line: a new one is theirs until it is pinned here. */
export const AGENT_OPS: ReadonlySet<string> = new Set([...pinned.sent, ...pinned.loadable, ...Object.keys(pinned.approved)]);
/** What an agent connected from outside over MCP gets beyond AGENT_OPS: the projects it works on, the jobs it started,
 * waiting on the person's feedback, handing work to assignments, and the app's own reads it reports from. */
export const OUTSIDE_OPS: ReadonlySet<string> = new Set(
  (
    'list_projects working_projects open_project new_project export_project pack_project layer_dependencies pack_layer jobs cancel ci info logs list_skills ' +
    'wait_feedback pending_changes create_assignment send_to_assignment resolve_assignment wait_assignments list_assignments ' +
    'read_assignment chat_context prompt_preview cut_still proxy_demand upload_part add_font list_fonts timeline_rows convert_path'
  ).split(' '),
);
/** What an agent does instead of an operation it does not get, where that is another tool. */
const INSTEAD: Record<string, string> = {
  ...Object.fromEntries(
    (
      'browse list_assets list_compositions list_tokens list_motion list_packages list_styles list_notes list_examples list_references ' +
      'missing_references list_media find_media list_codebases list_sites list_templates list_presets list_features hub_search hub_outdated used_in'
    )
      .split(' ')
      .map((n) => [n, 'search']),
  ),
  ...Object.fromEntries('get_asset get_template get_example read_item recall_feedback'.split(' ').map((n) => [n, 'lookup'])),
  ...Object.fromEntries('still preview sheet reference_frame'.split(' ').map((n) => [n, 'look'])),
  ...Object.fromEntries('add_note reply_note resolve_note'.split(' ').map((n) => [n, 'note'])),
  ...Object.fromEntries('diff changes show pending_changes'.split(' ').map((n) => [n, 'history'])),
  elements_at: 'timeline',
  get_composition: 'read',
  nest_composition: 'read on the TSX files, then import the nested composition and place it as an element in the outer file',
  use_template: 'read on library/templates/<name>.json, then write the matching elements in the composition’s TSX file',
  read_tsx: 'read',
};
/** What an agent is told when it names an operation it does not get. */
export function notForAgents(name: string): string {
  const instead = INSTEAD[name];
  return instead
    ? `${name} is not an agent's tool: use ${instead}`
    : `${name} is the person's, in the Studio or on the command line: change the composition's file instead (read it, edit it, write it; a new file is a new composition)`;
}
export const LOAD = 'load_tools';

/** load_tools lists the operations it does not send by area, as names alone: a name says what it does, and the area
 * says what it is about (an operation in none is listed under Other). */
export const AREAS: [string, string[]][] = [
  [
    'Make and change',
    [
      'cut',
      'find_silence',
      'split_element',
      'slip_elements',
      'separate_audio',
      'nest_elements',
      'convert_text',
      'move_camera',
      'look_at',
      'camera_rig',
      'bake_control',
      'control_bake_target',
      'fork_branch',
      'set_branch_attr',
      'list_branches',
      'read_branch',
      'save_preset',
      'update_original',
      'rename',
      'put_tool_panel',
      'tool_panel',
      'remove_tool_panel',
    ],
  ],
  ['Read a composition', ['timeline', 'element_params']],
  [
    'Feedback, taste and checks',
    [
      'note',
      'list_feedback_tags',
      'taste',
      'features',
      'cases',
      'distill',
      'mark_example',
      'promote_example',
      'accept_rule',
      'guard_example',
      'check_lint_rule',
      'motion',
      'compare',
      'profile',
    ],
  ],
  ['Versions', ['history', 'link', 'pin']],
  ['Current participants', ['presence']],
  [
    'Files, references, library',
    [
      'put_token',
      'import_file',
      'import_item',
      'import_tokens',
      'link_reference',
      'relink_reference',
      'source_uses',
      'missing_media',
      'relink_media',
      'refetch_media',
      'fetch_media',
      'media_state',
      'media_credits',
      'set_media_info',
      'downloads',
      'add_site',
      'link_codebase',
      'read_document',
      'curve_presets',
      'show_in_studio',
    ],
  ],
  ['Output', ['render', 'export_html', 'export_frame', 'export_item']],
  ['MOGA Hub', ['hub_import', 'market_preview']],
  // an agent connected from outside over MCP (OUTSIDE_OPS)
  [
    'Projects, jobs and assignments',
    [
      'list_projects',
      'working_projects',
      'open_project',
      'new_project',
      'export_project',
      'pack_project',
      'layer_dependencies',
      'pack_layer',
      'jobs',
      'cancel',
      'ci',
      'wait_feedback',
      'pending_changes',
      'create_assignment',
      'send_to_assignment',
      'resolve_assignment',
      'wait_assignments',
      'list_assignments',
      'read_assignment',
    ],
  ],
  [
    'The app',
    ['info', 'logs', 'list_skills', 'chat_context', 'prompt_preview', 'cut_still', 'proxy_demand', 'upload_part', 'add_font', 'list_fonts', 'timeline_rows'],
  ],
];

/** The names, by area. */
export function catalog(names: string[]): string {
  const left = new Set(names);
  const lines = AREAS.map(([area, ns]) => {
    const here = ns.filter((n) => left.delete(n));
    return here.length ? `${area}: ${here.join(', ')}` : '';
  }).filter(Boolean);
  if (left.size) lines.push(`Other: ${[...left].join(', ')}`);
  return lines.join('; ');
}

export const RUN = 'run';

/** Taken by every edit (and run): the reply, said with the call that finishes the request, ends the turn when the
 * call lands and the lint of the turn is clean (api-chat.ts), so no request is spent only on saying it. */
export const REPLY = 'reply';
const replyField = {
  type: 'string',
  description: 'When this call finishes the request: your reply, a line or two: what you changed where, and the idea behind it',
};
const withReply = (schema: unknown) => {
  const o = schema as { properties?: Record<string, unknown> };
  return o && typeof o === 'object' ? { ...o, properties: { ...o.properties, [REPLY]: replyField } } : schema;
};

/** The same words for the parameters every edit takes, said once in the system prompt instead of in each schema. */
const SHARED: Record<string, string> = {
  message: 'One line on why',
  feedback: 'Ids of the feedback this change answers',
  basis: 'Refs a tool answer gave you that shaped this change',
};
/** A schema as the agent reads it: the operation checks the full one, so patterns and repeated words can go. */
export function lean(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.map((x) => lean(x));
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k === 'pattern' || k === 'additionalProperties' || k === 'maxItems') continue;
    if (k === 'description' && SHARED[key]) out[k] = SHARED[key];
    else if (k === 'properties' && x && typeof x === 'object')
      out[k] = Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([p, y]) => [p, lean(y, p)]));
    else out[k] = lean(x);
  }
  // a batch (elements: [{ …same fields }]) names the fields the single form already describes instead of repeating them
  const props = out.properties as Record<string, Record<string, any>> | undefined;
  const each = props?.elements?.items?.properties as Record<string, unknown> | undefined;
  if (props && each)
    for (const [f, y] of Object.entries(each))
      if (f in props && JSON.stringify(props[f]) === JSON.stringify(y) && JSON.stringify(y).length > 40) each[f] = { description: `as ${f} above` };
  // fields alike (from and to as t) say so instead of repeating the first one's description
  if (props) {
    const first = new Map<string, string>();
    for (const [f, y] of Object.entries(props)) {
      const d = y?.description;
      if (typeof d !== 'string' || d.length < 40) continue;
      const same = JSON.stringify({ ...y, description: '' });
      const had = first.get(d + same);
      if (had) props[f] = { ...y, description: `as ${had}` };
      else first.set(d + same, f);
    }
  }
  return out;
}

export type Toolset = {
  /** The functions to send: the same on every request of a conversation, so its cached prefix holds (tools come
   * before the messages: a tool added later would make the provider read the whole conversation again). */
  functions(): { type: 'function'; function: { name: string; description?: string; parameters: unknown } }[];
  /** Whether a call names an operation that exists (sent or not). */
  has(name: string): boolean;
  /** A mode on desktop requests schemas from its own MCP server. */
  remoteLoad?: boolean;
  /** What load_tools answers: each operation's description and input schema, for run (an unknown name is reported). */
  load(names: string[]): string;
  /** The names sent, to send the same ones on the conversation's next turn. */
  loaded(): string[];
  /** A call's input as its operation takes it (a mode fills in what its schemas leave out). */
  input(name: string, input: unknown): unknown;
};

/** The toolset of a conversation: CORE, the file tools and any operation its first message names, the rest through
 * load_tools (which answers with their schemas) and run. Given the names an earlier turn sent, exactly those. */
export function toolset(all: Tool[], prompt = '', sent?: string[], mode?: ChatMode | 'orchestrate'): Toolset {
  if (mode === 'orchestrate') return orchestratorToolset(all);
  const usable = all.filter((t) => AGENT_OPS.has(t.name) || t.name === ASK_TOOL || t.name === REPORT_TOOL);
  const exists = new Set(all.map((t) => t.name));
  if (mode) return modeToolset(new Map(usable.map((t) => [t.name, t])));
  const byName = new Map(usable.map((t) => [t.name, t]));
  const on = new Set<string>();
  if (sent) {
    for (const n of sent) if (byName.has(n)) on.add(n);
  } else {
    for (const t of byName.values()) if (pinned.sent.includes(t.name) || t.name === ASK_TOOL || t.name === REPORT_TOOL) on.add(t.name);
    // a skill or a message that names an operation will use it: send it from the start
    for (const name of byName.keys()) if (!on.has(name) && name.includes('_') && new RegExp(`\\b${name}\\b`).test(prompt)) on.add(name);
  }
  // written from the full list, so the text is the same whatever was sent
  const rest = [...byName.keys()].filter((n) => !on.has(n));
  const loader = {
    name: LOAD,
    description: `Read the input schemas of more of MOGA's operations, then call them with ${RUN}. The others, by area: ${catalog(rest)}.`,
    parameters: {
      type: 'object',
      required: ['names'],
      properties: { names: { type: 'array', items: { type: 'string' }, description: 'Operation names from the list' } },
    },
  };
  const runner = {
    name: RUN,
    description: `Call any operation in ${LOAD}'s list by name with its input. When you know its input (e.g. timeline { composition }) call it directly; otherwise read its schema with ${LOAD} first (a wrong input answers with the schema).`,
    parameters: {
      type: 'object',
      required: ['name', 'input'],
      properties: { name: { type: 'string' }, input: { type: 'object' }, [REPLY]: replyField },
    },
  };
  return {
    functions: () => [
      ...[...on].map((n) => {
        const t = byName.get(n)!;
        const parameters = lean(t.inputSchema);
        return {
          type: 'function' as const,
          function: { name: t.name, description: t.description, parameters: endsWith(t.name) ? withReply(parameters) : parameters },
        };
      }),
      ...(rest.length
        ? [
            { type: 'function' as const, function: loader },
            { type: 'function' as const, function: runner },
          ]
        : []),
    ],
    has: (name) => byName.has(name),
    load(names) {
      const known = names.filter((n) => byName.has(n));
      const theirs = names.filter((n) => !byName.has(n) && exists.has(n));
      const unknown = names.filter((n) => !byName.has(n) && !exists.has(n));
      return [
        ...known.map((n) => {
          const t = byName.get(n)!;
          return `${n}${on.has(n) ? ' (one of your functions: call it directly)' : ''}: ${t.description ?? ''}\ninput: ${JSON.stringify(lean(t.inputSchema))}`;
        }),
        ...theirs.map(notForAgents),
        ...(unknown.length ? [`no such operation: ${unknown.join(', ')}. Edit compositions/<name>.tsx to change a composition.`] : []),
      ].join('\n\n');
    },
    loaded: () => [...on],
    input: (_, input) => input,
  };
}

/** The same small discovery surface for native MCP clients and API models. */
export function cameraDiscovery(names: string[], batch: boolean) {
  return [
    {
      name: LOAD,
      description: 'Read input schemas for ' + names.join(', ') + '.',
      inputSchema: { type: 'object', required: ['names'], properties: { names: { type: 'array', minItems: 1, items: { type: 'string' } } } },
    },
    {
      name: RUN,
      description:
        'Call a listed operation by name and input.' +
        (batch ? ' Or give calls in order. Permissions and schemas are checked before any write. A runtime error stops the remaining steps.' : ''),
      inputSchema: {
        type: 'object',
        ...(batch ? {} : { required: ['name', 'input'] }),
        properties: { name: { type: 'string' }, input: { type: 'object' }, ...(batch ? { calls: batchSchema } : {}) },
      },
    },
  ];
}

export const batchSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 20,
  items: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, input: { type: 'object' } } },
};

function modeToolset(byName: Map<string, Tool>): Toolset {
  const on = [...MODE_TOOLS, REPORT_TOOL].filter((n) => byName.has(n));
  // The desktop MCP server lists only the discovery pair. A local registry (web) lists operations directly.
  const remote = byName.has(LOAD) && byName.has(RUN);
  const available = MODE_CAMERA.filter((n) => AGENT_OPS.has(n) && (remote || byName.has(n)));
  const extra = available.length ? cameraDiscovery(available, false) : [];
  return {
    remoteLoad: remote,
    functions: () => [
      ...on.map((name) => {
        const f = modeFunction(name) ?? { description: byName.get(name)!.description ?? '', parameters: byName.get(name)!.inputSchema };
        return {
          type: 'function' as const,
          function: { name, description: f.description, parameters: endsWith(name) ? withReply(f.parameters) : f.parameters },
        };
      }),
      ...extra.map(({ name, description, inputSchema }) => ({
        type: 'function' as const,
        function: { name, description, parameters: name === RUN ? withReply(inputSchema) : inputSchema },
      })),
    ],
    has: (name) => on.includes(name) || available.includes(name),
    load: (names) =>
      names
        .map((name) => {
          const t = byName.get(name);
          return t && available.includes(name) ? `${name}: ${t.description}\ninput: ${JSON.stringify(t.inputSchema)}` : `no such operation: ${name}`;
        })
        .join('\n\n'),
    loaded: () => on,
    input: (_, input) => input,
  };
}

/** An orchestrator's toolset (orchestrate.ts): its assignment tools, the few reads it needs, and asking the person; it
 * edits nothing. Its assignment tools share names with app operations, so they are taken from the list as they are. */
function orchestratorToolset(all: Tool[]): Toolset {
  const names = [...ORCH_TOOLS, ...(orchestratorReads() ? ORCH_READS : []), ASK_TOOL];
  const on = names.filter((n) => all.some((t) => t.name === n));
  return {
    functions: () =>
      on.map((name) => {
        const t = all.find((x) => x.name === name)!;
        return {
          type: 'function' as const,
          function: { name, description: t.description, parameters: HANDOUTS.test(name) ? withReply(t.inputSchema) : t.inputSchema },
        };
      }),
    has: (name) => on.includes(name),
    load: (names) => `an orchestrator has only ${on.join(', ')}${names.length ? `: no ${names.join(', ')}` : ''}`,
    loaded: () => on,
    input: (_, input) => input,
  };
}
