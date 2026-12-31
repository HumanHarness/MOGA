import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import * as history from '../ops/history.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { REPO, filmProject } from './helpers.ts';
import { AGENT_OPS, OUTSIDE_OPS } from '../agent/toolset.ts';
import { MCP_CORE } from '../mcp/server.ts';

test('MCP lists exactly the allowed operations with their schemas and annotations', async () => {
  const dir = filmProject();
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { ...(process.env as Record<string, string>), MOGA_MCP_TOOLS: 'all' },
    }),
  );
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      ['use_project', ...registry.operations.filter((o) => AGENT_OPS.has(o.name) || OUTSIDE_OPS.has(o.name)).map((o) => o.name)].sort(),
    );
    const hints = (name: string) => tools.find((t) => t.name === name)!.annotations;
    assert.deepEqual(hints('timeline'), { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    assert.equal(hints('history')!.readOnlyHint, true);
    assert.equal(hints('note')!.readOnlyHint, false);
    // writes outside the history (a job, a file in out/) is not read-only either
    assert.equal(hints('jobs')!.readOnlyHint, false);
    assert.equal(hints('export_frame')!.readOnlyHint, false);
    // the element-by-element edits and whole-file writes are the person's: an agent edits the composition's file
    for (const n of ['edit_elements', 'put_composition', 'get_composition', 'new_composition']) assert.ok(!tools.some((t) => t.name === n), n);
    assert.equal(hints('fetch_media')!.openWorldHint, true);
    assert.equal(hints('search')!.readOnlyHint, true);
    // one that another covers answers with that one
    const covered = await client.callTool({ name: 'list_compositions', arguments: {} });
    assert.equal(covered.isError, true);
    assert.match((covered.content as { text: string }[])[0].text, /use search/);
    // the person's own operations are not reachable by name either
    const studio = await client.callTool({ name: 'review_change', arguments: {} });
    assert.equal(studio.isError, true);
    // opening a project is no change to review
    assert.deepEqual(JSON.parse(((await client.callTool({ name: 'pending_changes', arguments: {} })).content as { text: string }[])[0].text), []);
    const lint = await client.callTool({ name: 'lint', arguments: { composition: 'teaser', render: false } });
    assert.equal(JSON.parse((lint.content as { text: string }[])[0].text).errors, 0);
    const bad = await client.callTool({ name: 'search', arguments: { ref: 'asset:missing' } });
    assert.equal(bad.isError, true);
    // what it changes through MOGA waits for review as one batch, named after the program that connected
    const split = await client.callTool({ name: 'split_element', arguments: { composition: 'teaser', element: 'headline', at: 1 } });
    assert.ok(!split.isError, JSON.stringify(split.content));
    const waiting = await client.callTool({ name: 'pending_changes', arguments: {} });
    const history = await client.callTool({ name: 'history', arguments: { pending: true } });
    assert.deepEqual(history.content, waiting.content);
    const [batch] = JSON.parse((waiting.content as { text: string }[])[0].text);
    assert.equal(batch.client, 'moga-test');
    assert.equal(batch.surface, 'mcp');
    assert.ok(batch.pending.length && batch.pending.every((u: { id: string }) => u.id.startsWith('c:teaser/intro')), JSON.stringify(batch.pending));
  } finally {
    await client.close();
  }
});

test("by default MCP lists the core tools, with load_tools and run for the rest, as MOGA's own agent gets them", async () => {
  const client = new Client({ name: 'moga-test', version: '0' });
  const env = { ...(process.env as Record<string, string>) };
  delete env.MOGA_MCP_TOOLS;
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', filmProject()], env }));
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['use_project', ...MCP_CORE, 'load_tools', 'run'].sort());
    // what MOGA's own agent reads before its first step comes with the server's instructions: the composition as an index
    assert.match(client.getInstructions()!, /<composition-now name="teaser"[^\n]*>\nexport const meta/);
    const text = (r: any) => (r.content as { text: string }[])[0].text;
    assert.ok(tools.some((tool) => tool.name === 'element_params'));
    const placement = JSON.parse(text(await client.callTool({ name: 'element_params', arguments: { composition: 'teaser', element: 'cta', t: 6 } })));
    assert.deepEqual([placement.now.x, placement.now.y], [960, 640]);
    assert.ok(placement.params.some((p: { prop: string; keyable: boolean }) => p.prop === 'x' && p.keyable));
    const load = tools.find((t) => t.name === 'load_tools')!;
    assert.match(load.description!, /Versions: history/);
    assert.match(
      text(await client.callTool({ name: 'load_tools', arguments: { names: ['history', 'undo', 'nope'] } })),
      /^history: [\s\S]*input: \{[\s\S]*undo is the person's[\s\S]*no such operation: nope/,
    );
    const history = await client.callTool({ name: 'run', arguments: { name: 'history', input: {} } });
    assert.equal(history.isError, undefined);
    for (const name of [
      'get_composition',
      'put_composition',
      'new_composition',
      'edit_elements',
      'fork_branch',
      'set_branch_attr',
      'read_branch',
      'list_branches',
    ]) {
      const direct = await client.callTool({ name, arguments: {} });
      assert.equal(direct.isError, true);
      assert.match(text(direct), /use read|use search kind branch|change the composition's file/);
      const indirect = await client.callTool({ name: 'run', arguments: { name, input: {} } });
      assert.equal(indirect.isError, true);
      assert.match(text(indirect), /use read|use search kind branch|change the composition's file/);
      const batch = await client.callTool({ name: 'run', arguments: { calls: [{ name: 'info' }, { name, input: {} }] } });
      assert.equal(batch.isError, true);
      assert.match(text(batch), /^2\/2 .*: nothing ran\. .*?(use read|use search kind branch|change the composition's file)/);
    }
    // a listed-later tool still runs when called by its own name
    assert.equal((await client.callTool({ name: 'info', arguments: {} })).isError, undefined);
    assert.equal((await client.callTool({ name: 'run', arguments: { name: 'run', input: {} } })).isError, true);
    // how to work comes first in the instructions, with the guides to read by name
    assert.match(client.getInstructions()!, /Unknown keyframe fields.*path: .*search .*skill:elements/);
    assert.match(client.getInstructions()!, /motionPath=.*motionProgress.*arc length.*damping is a ratio/);
    assert.match(client.getInstructions()!, /^How to work with MOGA[\s\S]*Guides: [\s\S]*\belements\b/);
    // the same advice for every agent: a person points at elements in the Studio, so a page is only for what elements cannot
    // make, with params to tune, and a reusable part is its own component
    assert.match(
      client.getInstructions()!,
      /In the Studio a person points at an element[\s\S]*only for a picture elements cannot make[\s\S]*with params[\s\S]*its own component or asset/,
    );
    // an input wrapped as run takes it, or sent as JSON text, is read as the input itself
    for (const args of [{ input: { kind: 'composition' } }, { input: '{"kind": "composition"}' }]) {
      const found = JSON.parse(text(await client.callTool({ name: 'search', arguments: args as never })));
      assert.ok(found.length > 0);
      assert.ok(found.every((x: any) => x.kind === 'composition'));
    }
    // several operations in one call, in order; the first failure stops the rest
    const batch = await client.callTool({
      name: 'run',
      arguments: {
        calls: [
          { name: 'info', input: {} },
          { name: 'nope', input: {} },
          { name: 'history', input: {} },
        ],
      },
    });
    assert.equal(batch.isError, true);
    const parts = (batch.content as { text: string }[]).map((c) => c.text);
    assert.equal(parts.length, 1);
    assert.match(parts[0], /^2\/3 nope: nothing ran/);
    // A valid request may still fail at runtime, for example on a missing item.
    const runtime = await client.callTool({
      name: 'run',
      arguments: { calls: [{ name: 'info' }, { name: 'camera_rig', input: { composition: 'missing' } }, { name: 'history' }] },
    });
    assert.ok(runtime.isError);
    assert.match(text(runtime), /^1\/3 info: /);
    assert.equal((runtime.content as { text: string }[])[2]!.text, 'stopped: history did not run');
  } finally {
    await client.close();
  }
});

test('one MCP server, set up anywhere, picks a project, makes one and imports into it', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const nowhere = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-nowhere-'));
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp'],
      cwd: nowhere,
      env: { ...(process.env as Record<string, string>), MOGA_HOME: home },
    }),
  );
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0].text;
    return { error: r.isError ? text : undefined, value: r.isError ? undefined : JSON.parse(text) };
  };
  try {
    // no project anywhere yet: it says how to pick one
    assert.match((await call('search', { kind: 'composition' })).error!, /use_project/);
    // what is no project's is found before one is picked: the projects, the files on this computer, the guides
    assert.deepEqual((await call('search', { kind: 'project' })).value, []);
    const desk = path.join(nowhere, 'desk');
    fs.mkdirSync(desk);
    fs.writeFileSync(path.join(desk, 'latte.mov'), 'x');
    const files = (await call('search', { kind: 'computer_file', q: 'latte', filter: { dir: desk } })).value;
    assert.deepEqual(
      files.map((f: any) => f.path),
      [path.join(desk, 'latte.mov')],
    );
    for (const ref of ['skill:elements', ['skill:elements'], '["skill:elements"]'])
      assert.match(JSON.stringify((await call('search', { ref })).value), /skill:elements/, JSON.stringify(ref));
    const still = path.join(desk, 'sign.png');
    assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=64x36', '-frames:v', '1', still]).status, 0);
    const seen = (await client.callTool({ name: 'look', arguments: { file: still } })).content as { type: string }[];
    assert.ok(seen.some((c) => c.type === 'image'));
    assert.match((await call('search', { kind: ['project', 'media'] })).error!, /use_project/);
    assert.match(client.getInstructions()!, /computer_file[\s\S]*look \{ file[\s\S]*import_file/);
    // a project it is pointed at by folder
    const demo = filmProject();
    const used = (await call('use_project', { project: demo })).value;
    assert.ok(used.compositions.includes('teaser'));
    const names = async () => (await call('search', { kind: 'composition' })).value.map((c: any) => c.name ?? c.id);
    assert.ok((await names()).includes('teaser'));
    // a new one, with its main composition: the tools after it work there
    const made = (await call('new_project', { name: 'Promo', dir: path.join(home, 'promo') })).value;
    assert.equal(made.composition, 'main');
    assert.deepEqual(await names(), ['main']);
    // a file on this computer, imported by its path
    const png = path.join(nowhere, 'shot.png');
    fs.writeFileSync(png, Buffer.from('89504e470d0a1a0a', 'hex'));
    await call('import_file', { path: png });
    assert.ok(fs.existsSync(path.join(made.dir, 'media', 'shot.png')));
    // back by id
    const listed = (await call('list_projects')).value;
    const back = listed.find((p: any) => p.dir === demo);
    assert.equal((await call('use_project', { project: back.id })).value.dir, demo);
  } finally {
    await client.close();
  }
});

test('the CLI makes a new project from a folder that is not one', () => {
  const nowhere = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-cli-'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const env = { ...process.env, MOGA_HOME: home };
  const made = JSON.parse(
    execFileSync(process.execPath, [path.join(REPO, 'cli/moga.ts'), 'new-project', 'fresh', '--dir', path.join(nowhere, 'fresh')], {
      cwd: nowhere,
      env,
    }).toString(),
  );
  assert.ok(fs.existsSync(path.join(made.dir, 'moga.json')));
  // an operation on one project still needs one
  assert.throws(() => execFileSync(process.execPath, [path.join(REPO, 'cli/moga.ts'), 'info'], { cwd: nowhere, env, stdio: 'pipe' }));
});

test('an edit answers an outside agent with ok and what it needs next, never the composition or its elements', async () => {
  const { compactEdit } = await import('../mcp/compact.ts');
  const page = '<canvas></canvas>'.repeat(200);
  const error = { element: 'c', rule: 'layout/collision', severity: 'error', message: 'c overlaps a' };
  const lint = { errors: 1, warnings: 2, reviews: 0, issues: [error, { element: 'a', rule: 'token/raw-color', severity: 'warn', message: 'raw' }] };
  assert.deepEqual(compactEdit({ text: page, lint }, 'film'), {
    ok: true,
    composition: 'film',
    lint: { errors: 1, warnings: 2, issues: [error], more: 'lint { composition } lists the warnings' },
  });
  // edit_elements' echo of the elements goes; a new element's id and a name stay
  assert.deepEqual(compactEdit({ elements: [{ element: 'b', props: { html: page } }], lint: { errors: 0, issues: [] } }, 'film'), {
    ok: true,
    composition: 'film',
    lint: { errors: 0 },
  });
  assert.deepEqual(compactEdit({ composition: 'film', element: 'cx', box: { x: 0, y: 0, w: 1, h: 1 }, bytes: 12 }, 'film'), {
    ok: true,
    composition: 'film',
    element: 'cx',
    bytes: 12,
  });

  // the versions an edit made: the last as commit, all of them when there were several
  assert.deepEqual(compactEdit({ element: 'cx' }, 'film', ['v1']), { ok: true, commit: 'v1', composition: 'film', element: 'cx' });
  assert.deepEqual(compactEdit(undefined, undefined, ['v1', 'v2']), { ok: true, commit: 'v2', commits: ['v1', 'v2'] });

  // through the server: success is short, a failure says why
  const project = filmProject();
  history.checkpoint(new Project(project));
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', project],
      env: { ...(process.env as Record<string, string>), MOGA_MCP_TOOLS: 'all' },
    }),
  );
  try {
    const text = (r: Record<string, unknown>) => (r.content as { text: string }[])[0].text;
    await client.callTool({ name: 'lint', arguments: { composition: 'teaser', render: false } });
    const file = path.join(project, 'compositions/teaser.tsx');
    const refused = { name: 'convert_path', arguments: { path: 'compositions/teaser.tsx', element: 'nothing' } };
    type Made = { op: string; author: { kind: string; session?: string }; beside?: { client?: string }[] };
    // what it writes with its own file tools MOGA sees only as a changed file: made outside, though its call is the
    // next one (it was taken for the caller's)
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Tobs teaser', 'Tobs teaser!'));
    assert.equal((await client.callTool(refused)).isError, true);
    const [outside] = JSON.parse(text(await client.callTool({ name: 'history', arguments: {} }))) as Made[];
    assert.deepEqual([outside!.op, outside!.author.kind, outside!.author.session], ['outside', 'person', undefined]);
    // one recorded that does not parse is said to each connection, once
    const good = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, good.slice(0, 80));
    await client.callTool(refused);
    const lint = async () => JSON.parse(text(await client.callTool({ name: 'lint', arguments: { composition: 'teaser', render: false } })));
    assert.deepEqual((await lint()).broken, ['compositions/teaser.tsx']);
    assert.equal((await lint()).broken, undefined);
    fs.writeFileSync(file, good);
    // a file that does not compile: lint says what to fix
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('width={1920}', 'width={1921}'));
    const odd = JSON.parse(text(await client.callTool({ name: 'lint', arguments: { composition: 'teaser', render: false } })));
    assert.equal(odd.errors, 1);
    assert.match(JSON.stringify(odd.issues), /odd-size/);
  } finally {
    await client.close();
  }
});

test('the CLI keeps the project vocabulary and an agent can only suggest new tags', async () => {
  const dir = filmProject();
  const cli = (...args: string[]) =>
    JSON.parse(execFileSync(process.execPath, [path.join(REPO, 'cli/moga.ts'), ...args, '--json', '--project', dir], { encoding: 'utf8' }));
  const n = cli('add_note', '--composition', 'teaser', '--t', '1', '--text', 'Earlier');
  assert.equal(n.author, 'agent');
  cli('tag_note', '--composition', 'teaser', '--id', n.id, '--tag', 'Keep  Space');
  assert.deepEqual(cli('list_feedback_tags'), ['Keep  Space']);
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { ...(process.env as Record<string, string>) },
    }),
  );
  try {
    const call = (name: string, input: Record<string, unknown>) => client.callTool({ name: 'run', arguments: { name, input } });
    const tags = await call('list_feedback_tags', {});
    assert.equal(tags.isError, true);
    const ref = { composition: 'teaser', id: n.id };
    assert.equal((await call('tag_note', { ...ref, tag: '👍' })).isError, true);
    assert.equal((await call('note', { composition: 'teaser', t: 1, text: 'New', tags: ['👍'] })).isError, true);
    assert.equal((await call('note', { ...ref, text: 'Suggested tag: faster' })).isError, undefined);
    const [read] = cli('list_notes', '--tag', 'Keep  Space');
    assert.equal(read.thread.at(-1).by.kind, 'agent');
    assert.deepEqual(read.tags, ['Keep  Space']);
    assert.equal(read.verdict, undefined);
  } finally {
    await client.close();
  }
});
