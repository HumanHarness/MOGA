// What the web version's agent is told on top of the system prompt (DP8, for the web version in DP9): what is different in a tab, so the agent
// does not reach for what is not there. Here, not in web/, so a live measurement in Node (pnpm bench:empty --web) sends
// the same words.
export const WEB_NOTE = `
This is MOGA's web version: everything runs in the person's browser. Rendering video (render) and linking a video where it lies on a computer (references) are not available here. look works as on the desktop: look at a list of times (t: [0.5, 2, 4]) or a stretch in one call, and check with lint, motion and timeline (t, a list of times, or t and to for a stretch such as a transition: which layer ids are on screen and where). There is no shell and MOGA's own source is not here: what a transition type does is in taste, and a code rule (lint/<id>.ts) is plain JavaScript. The person exports the video themselves with the Export button. When the person gives a website address, take it first with add_site (it opens on this site's browsers and keeps its screens and design values under sites/), then build in its style from those values and its own words. When a <repository> block is given, it is the project the video is about: tell its story truthfully, use its own words and the pictures imported into media/ (image layers, src "/media/<file>"), and never invent features. To make a new video, write compositions/<name>.tsx (skill:elements has the shape; a composition for each stretch with its own background, camera or transition); search (kind component or preset) and taste say what there is to use: read one when the film needs it, not as a first step.`;

/** What a tab cannot do, by operation, with why in words for the model: the one place that says so. The web version's
 * agent is not given these (webTool), a call that names one anyway is answered with the reason (webRefusal), and the
 * Studio greys out what calls them (需要桌面版). */
export const DESKTOP_ONLY: Record<string, string> = {
  preview: 'a draft video of a stretch is made with ffmpeg. To see a stretch, call look with from/to or a list of times',
  compare: 'measuring against a reference decodes both with ffmpeg',
  reveal: "it shows a file in the computer's file manager",
  link_reference: 'it links a video where it lies on the computer; bring the file in with import_file instead',
  relink_reference: 'it links a video where it lies on the computer; bring the file in with import_file instead',
  find_media: "it looks through the computer's folders; the person drops or picks files to bring them in",
};

/** Inputs of an operation that work everywhere else that a tab cannot run: a field, or some of its values. */
export const DESKTOP_ONLY_INPUTS: Record<string, Record<string, { why: string; values?: string[] }>> = {
  link_codebase: { url: { why: 'cloning a Git repository runs git, which a tab cannot' } },
  search: { kind: { values: ['computer_file'], why: "the computer's folders are not reachable from a tab" } },
};

/** Operations the web version's agent is not given though a tab runs them: they are the person's to do in the Studio. */
const PERSON_ONLY = new Set([
  // the person exports the video with the Export button
  'render',
  'export_html',
  'jobs',
  'cancel',
  'list_projects',
  'open_project',
  'indexed_folders',
  'index_folder',
  'memory',
  'set_memory',
  'export_project',
  'new_project',
  'rename_project',
  'duplicate_project',
  'forget_project',
  'delete_project',
  'import_item',
  'update_original',
  'export_item',
  'show_in_studio',
  // the conversation is this engine's own
  'new_chat',
  'chat_send',
  'stop_chat',
  'delete_chat',
  'rename_chat',
  'list_chats',
  'get_chat',
  'list_engines',
  'list_agent_models',
  // keys are the person's to give, in Settings
  'list_providers',
  'list_models',
  'set_provider',
  'add_model',
  'remove_model',
  'remove_provider',
  // what an extension may do is the person's to say
  'extensions',
  'install_extension',
  'enable_extension',
  'disable_extension',
  'uninstall_extension',
  'open_panel',
  'panel_event',
  'close_panel',
  'open_view',
  'view_event',
  'view_call',
  'close_view',
]);

type Schema = { properties?: Record<string, Record<string, unknown>> } & Record<string, unknown>;
/** An operation's input schema as the web version's agent gets it: without what a tab cannot run; null for an operation
 * it is not given at all. */
export function webTool<S>(name: string, schema: S): S | null {
  if (name in DESKTOP_ONLY || PERSON_ONLY.has(name)) return null;
  const cut = DESKTOP_ONLY_INPUTS[name];
  const props = (schema as Schema)?.properties;
  if (!cut || !props) return schema;
  const out: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(props)) {
    const c = cut[k];
    if (c && !c.values) continue;
    out[k] = c?.values ? withoutValues(p, c.values) : p;
  }
  return { ...(schema as Schema), properties: out } as S;
}
/** A schema with some enum values left out, wherever its enums are (a list's items, a choice of forms). */
function withoutValues(v: unknown, drop: string[]): unknown {
  if (Array.isArray(v)) return v.map((x) => withoutValues(x, drop));
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [k, k === 'enum' && Array.isArray(x) ? x.filter((e) => !drop.includes(e as string)) : withoutValues(x, drop)]),
  );
}
/** Why a call cannot run in a tab, in words for the model, or undefined when it can. */
export function webRefusal(name: string, input: unknown): string | undefined {
  if (name in DESKTOP_ONLY) return `${name} is not available in MOGA's web version: ${DESKTOP_ONLY[name]}`;
  if (PERSON_ONLY.has(name)) return `${name} is not available to you in MOGA's web version: it is the person's to do in the Studio`;
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  for (const [k, c] of Object.entries(DESKTOP_ONLY_INPUTS[name] ?? {})) {
    const v = i[k];
    if (v === undefined) continue;
    const hit = c.values ? [v].flat().some((x) => c.values!.includes(x as string)) : true;
    if (hit) return `${name} with ${c.values ? `${k} ${c.values.join(', ')}` : k} is not available in MOGA's web version: ${c.why}`;
  }
  return undefined;
}
