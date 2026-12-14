import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { control, gestureSets, PANEL_FILE, target, type Gesture, type ToolPanel } from '../../core/tool-panel.ts';
import { exclusive } from '../history.ts';
import { mayWrite } from '../live-sync.ts';
import { readTsx, writeTsxAttrs } from '../tsx-nodes.ts';
import { writeFileAtomic } from '../write-atomic.ts';
import type { Operation } from '../operation.ts';

// Only explicit publication evaluates source. A project on disk supplies inert data.
export async function compilePanel(source: string) {
  if (Buffer.byteLength(source) > 65536) throw Error('Tool TSX exceeds 64 KiB');
  const [{ transform }, { newQuickJSWASMModuleFromVariant }, variant] = await Promise.all([
    import('esbuild'),
    import('quickjs-emscripten-core'),
    import('@jitl/quickjs-singlefile-mjs-release-sync'),
  ]);
  const code = (await transform(source, { loader: 'tsx', jsxFactory: 'jsx', format: 'esm', logLevel: 'silent' })).code;
  const module = await newQuickJSWASMModuleFromVariant(variant.default);
  const vm = module.newContext();
  try {
    vm.runtime.setMemoryLimit(8 * 1024 * 1024);
    vm.runtime.setMaxStackSize(256 * 1024);
    const until = performance.now() + 200;
    vm.runtime.setInterruptHandler(() => performance.now() > until);
    const result = vm.evalCode(
      `"use strict";
      function GesturePad(props) {return props}
      function jsx(type,props,...children){if(type!==GesturePad||children.length) throw Error(); return type(props)}
      ${code}
      JSON.stringify(panel())`,
      'tool.tsx',
      { type: 'global' },
    );
    if (result.error) {
      result.error.dispose();
      throw Error('Tool TSX failed or exceeded its budget. Define function panel() without imports.');
    }
    try {
      if (vm.typeof(result.value) !== 'string') throw Error('Tool must return a GesturePad');
      const raw = vm.getString(result.value);
      if (raw.length > 1024) throw Error('Tool description exceeds 1024 characters');
      return control(JSON.parse(raw));
    } finally {
      result.value.dispose();
    }
  } finally {
    vm.dispose();
  }
}

function current(dir: string): ToolPanel | null {
  const file = path.join(dir, PANEL_FILE);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.size > 2048) throw Error('Invalid tool panel file');
  const text = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(text);
  if (!data || typeof data.id !== 'string' || Object.keys(data).length !== 2) throw Error('Invalid tool panel file');
  return { ...control(data.control), revision: createHash('sha256').update(dir).update('\0').update(text).digest('hex') };
}

const revision = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const unit = { type: 'number', minimum: 0, maximum: 1 };
const pathInput = { type: 'string', pattern: '^compositions/[^/\\\\]+\\.tsx$' };
export const TOOL_PANELS: Operation[] = [
  {
    name: 'put_tool_panel',
    fr: 'FR6.2',
    writes: true,
    description:
      'Replace the project tool panel with one native gesture pad. Tool TSX runs once in isolated QuickJS with no imports or host calls. Example: function panel() { return <GesturePad version={1} title="Orbit" mapping="position" /> }. Use turn for rotation and scale. Keep source separately. Only validated data persists. A failed replacement keeps the last working panel.',
    input: { type: 'object', required: ['toolSource'], properties: { toolSource: { type: 'string', maxLength: 65536 } } },
    async run({ project }, i) {
      mayWrite(project);
      const spec = await compilePanel(i.toolSource);
      return exclusive(project, () => {
        mayWrite(project);
        writeFileAtomic(path.join(project.dir, PANEL_FILE), JSON.stringify({ id: randomUUID(), control: spec }));
        return current(project.dir);
      });
    },
  },
  {
    name: 'tool_panel',
    fr: 'FR6.2',
    description: 'Read the current project tool panel and revision, or null when absent. No tool code runs.',
    input: { type: 'object', properties: {} },
    run: ({ project }) => current(project.dir),
  },
  {
    name: 'remove_tool_panel',
    fr: 'FR6.2',
    writes: true,
    destructive: true,
    description: 'Remove this revision of the project tool panel, preserving all composition edits.',
    input: { type: 'object', required: ['revision'], properties: { revision } },
    run: ({ project }, i) =>
      exclusive(project, () => {
        mayWrite(project);
        if (current(project.dir)?.revision !== i.revision) throw Error('Tool panel changed');
        fs.unlinkSync(path.join(project.dir, PANEL_FILE));
        return { removed: true };
      }),
  },
  {
    name: 'apply_tool_gesture',
    fr: 'FR6.2',
    mutates: true,
    description:
      'Replace both position or rotation and scale curves on one top-level Layer from its start in one undoable edit. Pass tool_panel revision and the target snapshot from tool_gesture_target. Points are normalized, ordered and start at 0 ms.',
    input: {
      type: 'object',
      required: ['path', 'element', 'revision', 'before', 'points'],
      properties: {
        path: pathInput,
        element: { type: 'string', minLength: 1 },
        revision,
        before: { type: 'string' },
        points: {
          type: 'array',
          minItems: 2,
          maxItems: 1024,
          items: {
            type: 'object',
            required: ['ms', 'x', 'y'],
            additionalProperties: false,
            properties: { ms: { type: 'integer', minimum: 0, maximum: 3000 }, x: unit, y: unit },
          },
        },
      },
    },
    run: ({ project }, i) => {
      const panel = current(project.dir);
      if (!panel || panel.revision !== i.revision) throw Error('Tool panel changed');
      const at = target(i.path, readTsx(project.dir, i.path).tree, i.element, panel.mapping);
      if (!at || at.before !== i.before) throw Error('Gesture target changed');
      return writeTsxAttrs(project.dir, i.path, gestureSets(at, i as Gesture));
    },
  },
  {
    name: 'tool_gesture_target',
    fr: 'FR6.2',
    description: 'Read the selected Layer and mapping snapshot for apply_tool_gesture without changing the composition.',
    input: { type: 'object', required: ['path', 'element'], properties: { path: pathInput, element: { type: 'string', minLength: 1 } } },
    run: ({ project }, i) => {
      const panel = current(project.dir);
      if (!panel) throw Error('No tool panel');
      const at = target(i.path, readTsx(project.dir, i.path).tree, i.element, panel.mapping);
      if (!at) throw Error('Pick a top-level Layer');
      return { revision: panel.revision, element: i.element, path: i.path, ...at };
    },
  },
];
