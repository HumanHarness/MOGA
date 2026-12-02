// Which tools an agent turn sends the model (DP8). MOGA has some 150 operations; their schemas are ~43k tokens, and an
// API model reads every one of them again on every step of a turn, so a turn of ten steps read ~450k tokens of schemas
// alone. A turn starts with the operations that editing a composition needs (CORE) and the file tools; every other
// operation is one line in load_tools' description, and its schema joins the turn once the model loads or calls it.
// Operations that belong to the app rather than to the work (chats, engines, beta, analytics, projects) are left out.
/** A tool as a source lists it (the same shape as api-chat.ts's Tool). */
type Tool = { name: string; description?: string; inputSchema: unknown };

/** What the agent reaches for on almost every turn: read, edit, check, look, find feedback. */
export const CORE = [
  'get_composition',
  'layers_at',
  'trail',
  'set_props',
  'set_motion',
  'patch_composition',
  'lint',
  'still',
  'list_assets',
  'list_motion',
  'list_tokens',
];
/** The app's own operations: a conversation inside MOGA has no use for them. */
export const APP_ONLY = new Set(
  (
    'info list_engines list_agent_models list_providers set_provider list_models usage logs export_logs analytics set_analytics track ' +
    'beta beta_redeem beta_apply beta_tags beta_related_tags beta_invites beta_sign_out list_prices set_price ' +
    'list_skills list_chats get_chat new_chat chat_send stop_chat answer_agent rename_chat delete_chat ' +
    'list_projects open_project indexed_folders index_folder export_project pack_project reveal open_pack new_project use_project ' +
    'jobs cancel ci undo_state pending_changes review_change list_plugins clip_height ' +
    // what the person does in the Studio: settling and scoring feedback, the library's dimensions and phrases
    'set_note_status review_note rate_example list_dimensions set_dimension remove_dimension list_phrases set_phrase'
  ).split(' '),
);
/** Operations another one already covers for an agent: browse lists every kind, lookup opens any ref, remove deletes
 * any kind. They stay operations (the Studio, the CLI and a person's own agent use them) and still run when an agent
 * names one, but load_tools does not list them. */
export const REPLACED: Record<string, string> = {
  list_compositions: 'browse',
  list_references: 'browse',
  list_media: 'browse',
  list_codebases: 'browse',
  list_sites: 'browse',
  list_templates: 'browse',
  list_examples: 'browse',
  list_styles: 'taste',
  get_asset: 'lookup',
  get_template: 'lookup',
  get_example: 'lookup',
  read_item: 'lookup',
  delete_composition: 'remove',
  delete_asset: 'remove',
  delete_reference: 'remove',
  unlink_codebase: 'remove',
  delete_site: 'remove',
  remove_folder: 'remove',
  remove_example: 'remove',
  delete_lint_rule: 'remove',
};
/** The file tools (files.ts): read is always sent; the rest when the message points at code or a code rule, or on demand. */
const FILE = new Set(['read', 'write', 'edit', 'ls', 'find', 'grep', 'bash']);
const CODE = /<(mention|looking-at) kind="(code|code-folder|codebase)"|lint\/[\w-]+\.ts|check_lint_rule|kind="code"/;
export const LOAD = 'load_tools';

/** One line on what an operation does: its first sentence, cut short. */
export function gist(description = ''): string {
  const s = description.replace(/\s+/g, ' ').trim();
  const end = s.search(/[.;](\s|$)/);
  const first = end > 0 ? s.slice(0, end) : s;
  return first.length > 56 ? first.slice(0, 53).replace(/\s+\S*$/, '') + '…' : first;
}

export type Toolset = {
  /** The functions to send on the next request. */
  functions(): { type: 'function'; function: { name: string; description?: string; parameters: unknown } }[];
  /** Whether a call names an operation that exists (loaded or not). */
  has(name: string): boolean;
  /** Load operations by name (an unknown name is reported, not fatal); returns what was loaded. */
  load(names: string[]): { loaded: string[]; unknown: string[] };
  /** The names sent now. */
  loaded(): string[];
};

/** The toolset of one turn: CORE, the file tools and any operation the prompt names, the rest on demand. */
export function toolset(all: Tool[], prompt = ''): Toolset {
  const byName = new Map(all.filter((t) => !APP_ONLY.has(t.name)).map((t) => [t.name, t]));
  const on = new Set<string>();
  const code = CODE.test(prompt);
  for (const t of byName.values()) if (CORE.includes(t.name) || t.name === 'read' || (code && FILE.has(t.name))) on.add(t.name);
  // a skill or a message that names an operation will use it: load it from the start
  for (const name of byName.keys()) if (!on.has(name) && name.includes('_') && new RegExp(`\\b${name}\\b`).test(prompt)) on.add(name);
  // written once, so the request's prefix (tools come first) stays the same and the provider's cache keeps hitting
  const rest = [...byName.keys()].filter((n) => !on.has(n) && !(n in REPLACED));
  const loader = {
    name: LOAD,
    description: `Load more of MOGA's operations for this turn, then call them like the others (calling one by name loads it too). The others: ${rest
      .map((n) => `${n} (${gist(byName.get(n)!.description)})`)
      .join('; ')}.`,
    parameters: {
      type: 'object',
      required: ['names'],
      properties: { names: { type: 'array', items: { type: 'string' }, description: 'Operation names from the list' } },
    },
  };
  return {
    functions: () => [
      ...[...on].map((n) => {
        const t = byName.get(n)!;
        return { type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.inputSchema } };
      }),
      ...(rest.length ? [{ type: 'function' as const, function: loader }] : []),
    ],
    has: (name) => byName.has(name),
    load(names) {
      const loaded: string[] = [];
      const unknown: string[] = [];
      for (const n of names) {
        if (!byName.has(n)) unknown.push(n);
        else if (!on.has(n)) {
          on.add(n);
          loaded.push(n);
        }
      }
      return { loaded, unknown };
    },
    loaded: () => [...on],
  };
}
