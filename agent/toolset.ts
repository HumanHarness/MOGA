// Which tools an agent turn sends the model (DP8). MOGA has some 150 operations; their schemas are ~43k tokens, and an
// API model reads every one of them again on every step of a turn, so a turn of ten steps read ~450k tokens of schemas
// alone. A conversation sends the file tools, with which it reads and edits a composition's TSX, and the operations it
// reaches for on almost every turn (CORE); every other operation is one line in load_tools' description, which answers with its schema, and run calls it. The functions sent
// never change within a conversation: they come before the messages, so a change would void the provider's cache of
// everything after them.
// Operations that belong to the app rather than to the work (chats, engines, beta, analytics, projects) are left out.
/** A tool as a source lists it (the same shape as api-chat.ts's Tool). */
import { endsWith } from './endlint.ts';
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
/** The operations that change a TSX composition's elements, attributes or nodes one by one. An agent edits the
 * composition's file instead (issue #1856), so these are the person's, in the Studio's panels or on the command line,
 * and no agent gets them (STUDIO_ONLY); naming one tells it to edit the file. */
export const FILE_EDITED = new Set([
  'edit_elements',
  'edit_tsx',
  'set_tsx_attr',
  'set_tsx_attrs',
  'write_tsx_nodes',
  'set_props',
  'set_keyframe',
  'set_param',
  'move_element',
]);
/** The app's own operations: a conversation inside MOGA has no use for them. */
export const APP_ONLY = new Set(
  (
    'info list_engines list_agent_models list_providers set_provider add_model remove_model remove_provider list_models usage activity record_activity logs export_logs analytics set_analytics set_feedback_text share_feedback set_cloud_sync live_sync live_sync_status live_sync_restore live_sync_seen live_sync_reconnect presence_set track ' +
    'proxy_demand beta beta_redeem beta_apply beta_tags beta_related_tags beta_invites beta_sign_out list_prices set_price ' +
    'list_skills list_chats get_chat chat_context prompt_preview new_chat chat_send stop_chat withdraw_message answer_agent rename_chat delete_chat ' +
    'create_assignment send_to_assignment wait_assignments list_assignments read_assignment resolve_assignment orchestration set_orchestration ' +
    'list_projects working_projects open_project indexed_folders index_folder memory set_memory export_project pack_project export_feedback reveal open_pack new_project use_project rename_project project_settings duplicate_project forget_project delete_project ' +
    'jobs cancel ci cut_still timeline_rows undo_state pending_changes review_change edit_change list_fonts add_font clip_height upload_part ' +
    // what the person does in the Studio: settling feedback
    'tag_note ' +
    'set_note_status review_note judge_feedback seen_rebuilt ' +
    // what an agent outside MOGA waits on: the Studio's own agent is woken by the person's messages
    'wait_feedback hand_feedback feedback_state'
  ).split(' '),
);
/** What only the person does, in the Studio or on the command line: their beta pass, analytics, prices and model keys,
 * the Studio's own conversations with its agents, and their verdicts on what an agent did. No agent gets these, not
 * even one connected from outside over MCP: an agent does not judge its own work or sign the person in. */
export const STUDIO_ONLY = new Set(
  (
    'beta beta_redeem beta_apply beta_tags beta_related_tags beta_invites beta_sign_out analytics set_analytics set_feedback_text export_feedback share_feedback set_cloud_sync live_sync live_sync_status live_sync_restore live_sync_seen live_sync_reconnect presence_set track ' +
    'list_prices set_price list_engines list_agent_models list_providers set_provider add_model remove_model remove_provider list_models usage activity record_activity ' +
    'list_chats get_chat new_chat chat_send stop_chat withdraw_message answer_agent rename_chat delete_chat orchestration set_orchestration ' +
    'tag_note ' +
    'adopt_branch review_change edit_change review_note judge_feedback set_note_status seen_rebuilt hand_feedback feedback_state reveal undo_state clip_height ' +
    // their MOGA Hub account: signing in, publishing under their name, their profile; and freeing disk space
    // translations: another language is its own composition, laid out for it
    'list_strings put_strings ' +
    'hub_sign_in hub_sign_in_check hub_sign_out hub_me hub_profile hub_mine hub_favorites hub_favorite hub_unfavorite save_curve_preset delete_curve_preset hub_publish hub_update hub_yank hub_unlist hub_relist hub_delete hub_checkout hub_cancel_plan hub_billing_portal hub_test_checkout hub_test_change hub_test_cancel hub_test_portal clean ' +
    // their organizations: who is in them, invitations sent by email, and which space a project is in
    'hub_orgs hub_org hub_org_create hub_org_checkout hub_org_cancel hub_org_rename hub_org_delete hub_org_invite hub_org_revoke hub_org_role hub_org_remove hub_org_leave cloud_move cloud_share_info cloud_share cloud_unshare cloud_share_reset hub_org_share_policy share_open copy_shared ' +
    // their end-to-end encryption key and its recovery key, which no agent should ever read
    'e2ee_status e2ee_setup e2ee_unlock e2ee_project ' +
    // a timeline's ripple and a file's colour interpretation: set in the Studio, or by an agent through the file (issue #1856)
    'close_gaps interpret_media ' +
    // what the person does with their own files and machine: a picture dropped on the Studio, a Hub card's cover, the
    // memory MOGA may use on it, the folders they keep projects in and their projects' covers there, a .moga file they open, a bug report they send
    'read_picture hub_cover indexed_folders index_folder memory set_memory open_pack export_logs rename_project project_settings duplicate_project move_project forget_project delete_project project_cover set_cover'
  )
    .split(' ')
    .concat(...FILE_EDITED),
);
/** Operations another one already covers for an agent: search finds and lists every kind, lookup opens any ref, remove
 * deletes any kind. They stay operations (the Studio, the CLI and a person's own agent use them) and still run when an
 * agent names one, but neither MCP's tool list nor load_tools offers them. */
export const REPLACED: Record<string, string> = {
  elements_at: 'timeline',
  // the preview's way up a level; list_compositions says what each composition nests
  used_in: 'list_compositions',
  diff: 'history',
  changes: 'history',
  show: 'history',
  pending_changes: 'history',
  add_note: 'note',
  reply_note: 'note',
  resolve_note: 'note',
  make_folder: 'folder',
  move_to_folder: 'folder',
  rename_folder: 'folder',
  cancel: 'jobs',
  still: 'look',
  preview: 'look',
  sheet: 'look',
  reference_frame: 'look',
  ...Object.fromEntries(
    (
      'browse list_assets list_compositions list_tokens list_motion list_packages list_styles list_notes list_examples ' +
      'list_references missing_references list_media find_media list_codebases list_sites list_templates ' +
      'list_skills list_projects list_features hub_search hub_outdated'
    )
      .split(' ')
      .map((n) => [n, 'search']),
  ),
  get_asset: 'lookup',
  get_template: 'lookup',
  get_example: 'lookup',
  read_item: 'lookup',
  delete_composition: 'remove',
  delete_asset: 'remove',
  delete_reference: 'remove',
  unlink_codebase: 'remove',
  delete_site: 'remove',
  delete_document: 'remove',
  remove_folder: 'remove',
  remove_example: 'remove',
  delete_lint_rule: 'remove',
};
/** The file tools (files.ts): those that read and change a composition are always sent; find and bash when the
 * message points at code or a code rule, or on demand. */
const FILE = new Set(['read', 'write', 'edit', 'ls', 'find', 'grep', 'bash']);
const FILE_ALWAYS = new Set(['read', 'edit', 'write', 'grep', 'ls']);
const CODE = /<(mention|looking-at) kind="(code|code-folder|codebase)"|lint\/[\w-]+\.ts|check_lint_rule|kind="code"/;
export const LOAD = 'load_tools';

/** load_tools lists the operations it does not send by area, as names alone: a name says what it does, and the area
 * says what it is about (an operation in none is listed under Other). */
export const AREAS: [string, string[]][] = [
  [
    'Make and change',
    [
      'new_composition',
      'put_composition',
      'convert_project',
      'read_tsx',
      'fork_branch',
      'list_branches',
      'read_branch',
      'set_branch_attr',
      'write_tsx_nodes',
      'set_tsx_attr',
      'set_tsx_attrs',
      'edit_tsx',
      'convert_text',
      'place_nodes',
      'list_presets',
      'save_preset',
      'apply_preset',
      'performance_keys',
      'put_tool_panel',
      'tool_panel',
      'tool_gesture_target',
      'apply_tool_gesture',
      'control_bake_target',
      'bake_control',
      'tool_console_target',
      'apply_tool_console',
      'remove_tool_panel',
      'apply_take',
      'separate_compositions',
      'put_asset',
      'set_format',
      'set_label',
      'nest_composition',
      'nest_elements',
      'trim_elements',
      'set_layers',
      'set_track',
      'add_track',
      'move_track',
      'delete_track',
      'close_gaps',
      'group_elements',
      'ungroup_elements',
      'set_group',
      'paste_elements',
      'add_elements',
      'transform_elements',
      'slip_elements',
      'separate_audio',
      'cut',
      'find_silence',
      'split_element',
      'delete_elements',
      'move_elements',
      'move_keyframes',
      'paste_keyframes',
      'delete_keyframes',
      'ease_keyframes',
      'add_code',
      'add_adjustment',
      'add_sound',
      'add_camera',
      'add_null',
      'link_value',
      'set_parent',
      'move_camera',
      'look_at',
      'camera_rig',
      'set_speed',
      'freeze_frame',
      'use_template',
    ],
  ],
  ['Read a composition', ['get_composition', 'element_params', 'timeline']],
  ['Design tokens', ['put_token', 'delete_token', 'import_tokens', 'curve_presets']],
  [
    'Feedback and examples',
    ['note', 'list_feedback_tags', 'recall_feedback', 'mark_read', 'mark_example', 'promote_example', 'guard_example', 'check_examples'],
  ],
  ['Taste and checks', ['taste', 'features', 'cases', 'distill', 'accept_rule', 'lint', 'check_lint_rule', 'motion', 'compare', 'profile']],
  ['Current participants', ['presence']],
  ['Versions', ['history', 'snapshot', 'restore', 'undo', 'redo', 'revert', 'link']],
  [
    'Files, references, library',
    [
      'import_file',
      'proxy_settings',
      'create_proxy',
      'link_reference',
      'relink_reference',
      'source_uses',
      'missing_media',
      'relink_media',
      'refetch_media',
      'move_media',
      'interpret_media',
      'rename',
      'add_site',
      'link_codebase',
      'lookup',
      'read_document',
      'transcribe',
      'transcript',
      'remove',
      'folder',
      'tag',
      'import_item',
      'export_item',
      'update_original',
      'clean',
      'show_in_studio',
    ],
  ],
  ['Output', ['render', 'export_html', 'export_frame', 'pin', 'doctor']],
  ['Files on disk', ['write', 'edit', 'ls', 'find', 'grep', 'bash']],
  [
    'Packages and MOGA Hub',
    [
      'pack_component',
      'pack_folder',
      'folder_bundle',
      'pack_project_package',
      'pack_media',
      'set_media_info',
      'media_credits',
      'market_preview',
      'package_tags',
      'import_package',
      'downloads',
      'fetch_media',
      'media_state',
    ],
  ],
];

/** The names, by area; hub_ and cloud_ operations go with the packages. */
export function catalog(names: string[]): string {
  const left = new Set(names);
  const lines = AREAS.map(([area, ns]) => {
    const here = ns.filter((n) => left.delete(n));
    if (area.includes('Hub'))
      for (const n of left)
        if (n.startsWith('hub_') || n.startsWith('cloud_')) {
          here.push(n);
          left.delete(n);
        }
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
  const usable = all.filter((t) => !APP_ONLY.has(t.name) && !STUDIO_ONLY.has(t.name));
  if (mode) return modeToolset(new Map(usable.map((t) => [t.name, t])));
  const byName = new Map(usable.map((t) => [t.name, t]));
  const on = new Set<string>();
  if (sent) {
    for (const n of sent) if (byName.has(n)) on.add(n);
  } else {
    const code = CODE.test(prompt);
    for (const t of byName.values())
      if (CORE.includes(t.name) || FILE_ALWAYS.has(t.name) || t.name === ASK_TOOL || t.name === REPORT_TOOL || (code && FILE.has(t.name))) on.add(t.name);
    // a skill or a message that names an operation will use it: send it from the start
    for (const name of byName.keys()) if (!on.has(name) && !(name in REPLACED) && name.includes('_') && new RegExp(`\\b${name}\\b`).test(prompt)) on.add(name);
  }
  // written from the full list, so the text is the same whatever was sent
  const rest = [...byName.keys()].filter((n) => !on.has(n) && !(n in REPLACED));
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
    description: `Call any operation in ${LOAD}'s list by name with its input. When you know its input (e.g. remove { kind, id }, undo {}) call it directly; otherwise read its schema with ${LOAD} first (a wrong input answers with the schema).`,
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
      const file = names.filter((n) => FILE_EDITED.has(n));
      const known = names.filter((n) => byName.has(n));
      const unknown = names.filter((n) => !byName.has(n) && !FILE_EDITED.has(n));
      return [
        ...known.map((n) => {
          const t = byName.get(n)!;
          return `${n}${on.has(n) ? ' (one of your functions: call it directly)' : ''}: ${t.description ?? ''}\ninput: ${JSON.stringify(lean(t.inputSchema))}`;
        }),
        ...(file.length ? [`${file.join(', ')}: change the composition's file with edit instead`] : []),
        ...(unknown.length ? [`no such operation: ${unknown.join(', ')}`] : []),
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
  const available = MODE_CAMERA.filter((n) => remote || byName.has(n));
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
