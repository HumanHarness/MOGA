// MOGA's operations on a cloud project's files, for the Hub's signed-in MCP server (hub/mcp-projects.ts,
// docs/decisions/sync.md#remote-mcp): the same operations, names and JSON Schemas as `moga mcp` on a computer, run on
// the files the project's room holds now instead of a folder. The project is written into a folder of its own (in the
// Worker, a file system in memory: engine/build.ts bundles this with web/src/node/fs.ts for node:fs), the operation runs
// there as it runs anywhere, and what it changed comes back as changes per property (core/sync-patch.ts), which the
// room applies as one more copy's edit. Nothing stays between calls: each call is a project of its own, gone after it.
//
// What needs a machine is not here: a render, a frame to look at, a download or a job in the background. MOGA in the
// browser does those (open_in_moga gives the link), and so does `moga mcp` on a computer.
import fs from 'node:fs';
import path from 'node:path';
import { registry, OPS } from '../../ops/registry.ts';
import { Project } from '../../ops/project.ts';
import { Renderer } from '../../ops/render.ts';
import { openChats } from '../../ops/open-chats.ts';
import { AGENT_OPS } from '../../agent/toolset.ts';
import { diffFiles, formatFile, isBytes, parseFile, type Change, type Files } from '../../core/sync-patch.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import { parseTsx } from '../../ops/tsx-parse.ts';
import { behind, FORMAT, major, projectFormat } from '../../core/format-version.ts';
import { upgradeProject } from '../../core/project-format.ts';
import { syncedNow } from '../../ops/sync-kinds.ts';
import type { Context } from '../../ops/context.ts';
import { leftInCloud } from '../../ops/media-away.ts';
import { mediaTable } from '../../ops/media-ids.ts';

/** What needs a machine of its own: a browser to draw a frame, ffmpeg, a download, a job that outlives the call. */
const MACHINE = new Set(
  (
    'render export_html look still preview sheet reference_frame jobs cancel bake ci upload_part clip_height import_media import_url fetch_media ' +
    'add_media replace_media trim_media transcribe describe_media hub_import hub_install cloud_open cloud_save cloud_pull export_project pack_project new_project open_project use_project ' +
    // a frame drawn, or a file made in out/ for this computer
    'market_preview compare check_examples pack_folder layer_dependencies folder_bundle pack_layer pack_component pack_project_package pack_media ' +
    // this computer: its folders, its Studio, its cloud sync, its downloads; media bytes, which stay in the cloud here
    'import_file import_package link_codebase show_in_studio doctor link downloads cloud_sync cloud_sync_status cloud_projects cloud_delete ' +
    'missing_media relink_media refetch_media relink_reference ' +
    // the Hub's own staff and a person's Hub account: the Hub's routes, not an operation on a project
    'hub_hot_tags hub_items hub_info hub_request_public hub_creator hub_review hub_trust hub_users hub_plan hub_org_ending hub_payments ' +
    // the project's version history: each call here starts from the room's files with none, so there is nothing to go back to
    'history undo redo revert restore snapshot'
  ).split(' '),
);

/** Inputs an operation takes here unless the agent says otherwise: what would draw a frame, off. */
const HERE: Record<string, Record<string, unknown>> = { lint: { render: false } };

/** What an operation says when it needed a page to draw in (web/src/page-link.ts), in words that say where to go. */
const NO_PAGE = /no page to ask/;

/** The operations an agent gets on a cloud project here, each with the project's id added to its input. It has no
 * files of its own here, so a composition's file is read whole with get_composition and written whole with
 * put_composition (or new_composition), where an agent with files edits it (agent/tools.json). */
export const REMOTE_CORE = [
  'get_composition',
  'timeline',
  'trail',
  'new_composition',
  'put_composition',
  'note',
  'lookup',
  'search',
  'add_code',
  'lint',
].filter((n) => n in OPS);

/** What an agent here gets beyond an agent with files (agent/tools.json): with no files of its own, it reads and changes
 * a cloud project's compositions, assets, library and notes through these operations instead (issue #1905 leaves the
 * cloud as it was until it has file tools of its own). */
const CLOUD_ONLY = new Set(
  (
    'accept_rule add_adjustment add_camera add_elements add_note add_null add_sound add_track apply_preset ' +
    'apply_take apply_tool_console apply_tool_gesture browse changes cloud_render cloud_render_delete ' +
    'cloud_render_link cloud_renders convert_project create_proxy delete_asset delete_composition delete_document ' +
    'delete_elements delete_keyframes delete_lint_rule delete_reference delete_token delete_track ' +
    'diff ease_keyframes elements_at find_media folder freeze_frame get_asset get_example get_template ' +
    'group_elements hub_outdated hub_search link_value list_assets list_codebases list_compositions list_examples ' +
    'list_features list_media list_motion list_notes list_packages list_presets list_references ' +
    'list_styles list_templates list_tokens make_folder mark_example mark_read missing_references move_elements ' +
    'move_keyframes move_media move_to_folder move_track nest_composition package_tags paste_elements paste_keyframes ' +
    'performance_keys place_nodes presence promote_example proxy_settings put_asset put_token read_item read_tsx ' +
    'recall_feedback remove remove_example remove_folder rename_folder reply_note resolve_note ' +
    'separate_compositions set_branch_attr set_format set_group set_label set_layers set_parent set_speed ' +
    'set_track show tag tool_console_target tool_gesture_target transform_elements trim_elements ungroup_elements ' +
    'unlink_codebase use_template used_in '
  )
    .trim()
    .split(' '),
);

/** Whether an operation runs here: one an agent may call (agent/tools.json, REMOTE_CORE or CLOUD_ONLY), on a project,
 * needing no machine. */
export const runsHere = (name: string) => name in OPS && !MACHINE.has(name) && (AGENT_OPS.has(name) || REMOTE_CORE.includes(name) || CLOUD_ONLY.has(name));

/** The operations load_tools offers beyond REMOTE_CORE. */
export const offered = () => registry.operations.filter((o) => runsHere(o.name) && !REMOTE_CORE.includes(o.name)).map((o) => o.name);

export const describeOp = (name: string) => {
  const o = OPS[name]!;
  const input = structuredClone(o.input) as { properties?: Record<string, { default?: unknown }> };
  for (const [k, v] of Object.entries(HERE[name] ?? {})) if (input.properties?.[k]) input.properties[k].default = v;
  return { name: o.name, description: o.description, input, mutates: !!o.mutates || !!o.writes };
};

/** Where each call's project is written: a folder of its own under it. MOGA_ENGINE_ROOT in a test. */
const root = () => process.env.MOGA_ENGINE_ROOT ?? '/moga/calls';
let calls = 0;

function writeFiles(dir: string, files: Files) {
  for (const [rel, v] of Object.entries(files)) {
    // media's bytes stay in the cloud: an operation here reads the media index (library/media.json), not the bytes
    if (!syncedNow(rel) || isBytes(v)) continue;
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, formatFile(rel, v));
  }
  for (const d of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(dir, d), { recursive: true });
}

function readFiles(dir: string): Files {
  const out: Files = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      const rel = path.relative(dir, abs).split(path.sep).join('/');
      if (e.isDirectory()) walk(abs);
      else if (syncedNow(rel)) out[rel] = parseFile(rel, fs.readFileSync(abs, 'utf8'));
    }
  };
  walk(dir);
  return out;
}

function inFolder<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = path.join(root(), `c${Date.now().toString(36)}${(calls++).toString(36)}`);
  fs.mkdirSync(dir, { recursive: true });
  return fn(dir).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

function contextIn(dir: string, client: string): Context {
  const project = new Project(dir);
  return { project, renderer: new Renderer(project), chats: openChats(project), outDir: path.join(dir, 'out'), surface: 'mcp', client };
}

export type Ran = { result: unknown; changes: Change[] };

/** The pages of a project in the cloud, as text: all but their pictures and fonts are. */
const pagesOf = (files: Files) => ({
  paths: Object.keys(files),
  read: (f: string) => (typeof files[f] === 'string' ? files[f] : undefined),
});

/** A project as an operation here takes it: its TSX in today's format, as opening it on a computer writes it
 * (ops/registry/convert-project.ts). One still in JSON stays so; one of a newer format is not for this version. */
function inToday(files: Files): Files {
  const said = projectFormat(files);
  if (major(said) > major(FORMAT))
    throw new Error(`this project is in format ${said}, newer than this version of MOGA reads (${FORMAT}): open it in MOGA's newest version`);
  return behind(said) && Object.keys(files).some((f) => f.endsWith('.tsx')) ? upgradeProject(files, [], pagesOf(files)).files : files;
}

/** Runs one operation on a project's files; what it answered, and what it changed in them. A change to a project of an
 * older format carries its conversion, in the same change; a read converts only what it reads. */
export function runOn(files: Files, op: string, input: unknown, client = 'mcp'): Promise<Ran> {
  if (!runsHere(op)) throw new Error(`${op} needs MOGA on a computer or in the browser: open_in_moga gives the link`);
  return inFolder(async (dir) => {
    const today = inToday(files);
    const changes = !!OPS[op]!.mutates || !!OPS[op]!.writes;
    writeFiles(dir, changes ? files : today);
    const before = readFiles(dir);
    if (changes) writeFiles(dir, today);
    const given = { ...HERE[op], ...(input && typeof input === 'object' ? input : {}) };
    const back = leftInCloud(dir, Object.fromEntries(Object.values(mediaTable(dir)).map((e) => [e.path, e.bytes])));
    const result = await registry
      .run(op, given, contextIn(dir, client))
      .catch((e: Error) => {
        throw NO_PAGE.test(e.message)
          ? new Error(`${op} drew a frame for this, which needs MOGA in a browser: open_in_moga gives the link (lint: render false; timeline: without t)`)
          : e;
      })
      .finally(back);
    return { result, changes: diffFiles(before, readFiles(dir)) };
  });
}

export function treeOf(text: string): TsxTree | undefined {
  try {
    return parseTsx(text);
  } catch {
    return undefined;
  }
}

/** A new project's files, as new_project makes them on a computer: moga.json and its main composition. */
export function newProjectFiles(name: string, lang = 'en'): Promise<Files> {
  return inFolder(async (dir) => {
    // new_project works in no project: it makes one
    await registry.run('new_project', { name, dir: path.join(dir, 'p'), lang }, { surface: 'mcp', client: 'mcp' } as Context);
    return readFiles(path.join(dir, 'p'));
  });
}
