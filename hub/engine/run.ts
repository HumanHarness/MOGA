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
import { Project, REPO } from '../../ops/project.ts';
import { Renderer } from '../../ops/render.ts';
import { Chats } from '../../agent/chat.ts';
import { APP_ONLY, REPLACED, STUDIO_ONLY } from '../../agent/toolset.ts';
import { diffFiles, formatFile, isBytes, parseFile, type Change, type Files } from '../../core/sync-patch.ts';
import { syncedNow } from '../../ops/sync-kinds.ts';
import type { Context } from '../../ops/context.ts';

/** What needs a machine of its own: a browser to draw a frame, ffmpeg, a download, a job that outlives the call. */
const MACHINE = new Set(
  (
    'render export_html look still preview sheet reference_frame jobs cancel bake ci upload_part clip_height import_media import_url fetch_media ' +
    'add_media replace_media trim_media transcribe describe_media hub_import hub_install cloud_open cloud_save cloud_pull export_project pack_project new_project open_project use_project ' +
    // a frame drawn, or a file made in out/ for this computer
    'preview_component component_stage market_preview compare check_examples pack_folder folder_bundle pack_component pack_project_package pack_media ' +
    // this computer: its folders, its Studio, its cloud sync, its downloads; media bytes, which stay in the cloud here
    'import_file import_package link_codebase add_site show_in_studio doctor link downloads cloud_sync cloud_sync_status cloud_projects cloud_delete ' +
    'missing_media relink_media refetch_media relink_reference ' +
    // the Hub's own staff and a person's Hub account: the Hub's routes, not an operation on a project
    'hub_hot_tags hub_items hub_info hub_request_public hub_creator hub_review hub_trust hub_users hub_plan ' +
    // the project's version history: each call here starts from the room's files with none, so there is nothing to go back to
    'history undo redo revert restore snapshot'
  ).split(' '),
);

/** Inputs an operation takes here unless the agent says otherwise: what would draw a frame, off. */
const HERE: Record<string, Record<string, unknown>> = { lint: { render: false } };

/** What an operation says when it needed a page to draw in (web/src/page-link.ts), in words that say where to go. */
const NO_PAGE = /no page to ask/;

/** The operations an agent gets on a cloud project here, each with the project's id added to its input. */
export const REMOTE_CORE = [
  'get_composition',
  'timeline',
  'trail',
  'edit_elements',
  'patch_composition',
  'new_composition',
  'put_composition',
  'note',
  'lookup',
  'search',
  'add_code',
  'lint',
].filter((n) => n in OPS);

/** Whether an operation runs here: one an outside agent may call (not the person's own, not the app's), on a project,
 * needing no machine. */
export const runsHere = (name: string) => name in OPS && !MACHINE.has(name) && !APP_ONLY.has(name) && !STUDIO_ONLY.has(name);

/** The operations load_tools offers beyond REMOTE_CORE: those that run here and no other one covers. */
export const offered = () => registry.operations.filter((o) => runsHere(o.name) && !(o.name in REPLACED)).map((o) => o.name);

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
  return { project, renderer: new Renderer(project), chats: new Chats(project, REPO), outDir: path.join(dir, 'out'), surface: 'mcp', client };
}

export type Ran = { result: unknown; changes: Change[] };

/** Runs one operation on a project's files; what it answered, and what it changed in them. */
export function runOn(files: Files, op: string, input: unknown, client = 'mcp'): Promise<Ran> {
  if (!runsHere(op)) throw new Error(`${op} needs MOGA on a computer or in the browser: open_in_moga gives the link`);
  return inFolder(async (dir) => {
    writeFiles(dir, files);
    const before = readFiles(dir);
    const given = { ...HERE[op], ...(input && typeof input === 'object' ? input : {}) };
    const result = await registry.run(op, given, contextIn(dir, client)).catch((e: Error) => {
      throw NO_PAGE.test(e.message)
        ? new Error(`${op} drew a frame for this, which needs MOGA in a browser: open_in_moga gives the link (lint: render false; timeline: without t)`)
        : e;
    });
    return { result, changes: diffFiles(before, readFiles(dir)) };
  });
}

/** A new project's files, as new_project makes them on a computer: moga.json and its main composition. */
export function newProjectFiles(name: string, lang = 'en'): Promise<Files> {
  return inFolder(async (dir) => {
    // new_project works in no project: it makes one
    await registry.run('new_project', { name, dir: path.join(dir, 'p'), lang }, { surface: 'mcp', client: 'mcp' } as Context);
    return readFiles(path.join(dir, 'p'));
  });
}
