import { bakeExpressionPlan, bakePlan } from './bake-control.ts';
import { consoleLayout, consolePlan, consoleSets, originOf } from '../../core/tool-console.ts';
import { hasMidi, timed } from '../../core/tool-sources.ts';
import { musicOf, sourcePoints, type MidiEvent, type AudioSamples } from '../../core/tool-sources.ts';
import { samplesOf } from '../media-read.ts';
import { MAX_RECORD_MS, MAX_RECORD_POINTS } from '../../core/tool-recording.ts';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { control, inlineTarget, gestureSets, PANEL_FILE, pullBack, target, type Gesture, type PadTarget, type ToolPanel } from '../../core/tool-panel.ts';
import { exclusive } from '../history.ts';
import { heard, mayWrite } from '../live-sync.ts';
import { compileTsx } from '../tsx-compile.ts';
import { readTsx, writeTsxAttrs, prepareTsxAttrs } from '../tsx-nodes.ts';
import { atomicWrites, writeFileAtomic } from '../write-atomic.ts';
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

async function inputPoints(dir: string, at: PadTarget, events: MidiEvent[], cache = new Map<string, AudioSamples>()) {
  const s = at.sources;
  if (!s) throw Error('Declare a source in meta.controls to sample it');
  const audio = musicOf(s);
  let samples: AudioSamples | undefined;
  if (audio) {
    const start = Math.max(at.start, audio.start);
    const end = Math.min(at.start + at.recordMs / 1000, audio.end);
    if (end <= start) throw Error('Audio must overlap the recording window');
    let file = dir;
    for (const part of audio.file.split('/')) {
      file = path.join(file, part);
      if (fs.lstatSync(file).isSymbolicLink()) throw Error('Use a project audio file without symbolic links');
    }
    if (!fs.statSync(file).isFile()) throw Error('Expected a project audio file');
    const rate = 16000,
      from = audio.offset + start - audio.start;
    const key = JSON.stringify([file, from, start, end]);
    samples = cache.get(key);
    if (!samples) {
      const pcm = await samplesOf(file, { rate, channels: 1, from, seconds: end - start + 0.02 });
      if (!pcm.length) throw Error('No sound in this part of the audio element');
      samples = { pcm, rate, start };
      cache.set(key, samples);
    }
  }
  return sourcePoints(s, at.start, at.recordMs, at.binding?.fps ?? 60, at.binding?.home ?? 0.5, events, samples);
}

const revision = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const controlIndex = { type: 'integer', minimum: 0, maximum: 63, description: 'Zero-based index in meta.controls, for multiple bindings on the same element.' };
const unit = { type: 'number', minimum: 0, maximum: 1 };
const pathInput = { type: 'string', pattern: '^compositions/[^/\\\\]+\\.tsx$' };
const sampleList = {
  type: 'array',
  minItems: 1,
  maxItems: MAX_RECORD_POINTS,
  items: {
    type: 'object',
    required: ['ms', 'x', 'y'],
    additionalProperties: false,
    properties: { ms: { type: 'integer', minimum: 0, maximum: MAX_RECORD_MS }, x: unit, y: unit },
  },
};
const midiList = {
  type: 'array',
  maxItems: MAX_RECORD_POINTS,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['ms', 'channel', 'cc', 'value'],
    properties: {
      ms: { type: 'integer', minimum: 0, maximum: MAX_RECORD_MS },
      channel: { type: 'integer', minimum: 1, maximum: 16 },
      cc: { type: 'integer', minimum: 0, maximum: 127 },
      value: { type: 'integer', minimum: 0, maximum: 127 },
    },
  },
};
async function applySets(dir: string, file: string, expected: string, sets: Parameters<typeof writeTsxAttrs>[2], check = true) {
  const edit = prepareTsxAttrs(dir, file, (_, base) => {
    if (base !== expected) throw Error('Gesture target changed');
    return sets;
  });
  if (check) {
    const checked = await compileTsx(dir, file, edit.text);
    const error = checked.diagnostics.find((d) => d.severity === 'error');
    if (!checked.composition || error) throw Error(error?.message ?? 'Cannot compile the bound attributes');
  }
  return edit.write();
}

const trackInput = {
  type: 'string',
  minLength: 1,
  description: 'One exact track returned by tool_console_target, such as pulse/radius. Omit for the entire console.',
};
const snapshot = (file: string, text: string, track?: string) =>
  createHash('sha256')
    .update(JSON.stringify([file, text, track]))
    .digest('hex');

const bakeInputs = {
  path: pathInput,
  element: { type: 'string', minLength: 1, description: 'The id of the Null holding the control value.' },
  control: controlIndex,
  perFrame: { type: 'boolean', description: 'Keep one hold per active frame, including repeats.' },
  tolerances: {
    type: 'object',
    minProperties: 1,
    additionalProperties: { type: 'number', minimum: 0 },
    description: 'Optional maximum absolute error per attribute in its own units, e.g. {"y":0.25,"scaleY":0.002}. Omitted or zero keeps exact holds.',
  },
};

const expressionInputs = {
  path: pathInput,
  element: { type: 'string', minLength: 1, description: 'The node holding the expression, as layer/node or its id.' },
  attr: { type: 'string', minLength: 1, description: 'The numeric attribute written as an expression, e.g. y.' },
  perFrame: { type: 'boolean', description: 'Keep one hold per active frame, including repeats.' },
  tolerance: {
    type: 'number',
    exclusiveMinimum: 0,
    description: 'Fit fewer keys within this maximum absolute error in the attribute’s own units, e.g. 0.25 for y. Omit for exact holds.',
  },
};

export const TOOL_PANELS: Operation[] = [
  {
    name: 'control_bake_target',
    fr: 'FR6.3',
    description:
      'Preview bake_control. Each target reports sample and key counts, maximum error and worst composition frame. Repeat the same options with before. In TSX use a preceding <Null id="wind" value={0.5} /> and a meta.controls entry {"element":"wind","attr":"value","type":"slider","min":0,"max":1,"step":0.01,"scope":"composition"} or scope {"layer":"badge"}. Read it on nodes with w={t => 80 + 240 * prop("wind","value")}. Key or record only wind via apply_tool_gesture. Baking is optional.',
    input: {
      type: 'object',
      required: ['path', 'element', 'control'],
      properties: bakeInputs,
    },
    async run({ project }, i) {
      return (await bakePlan(project.dir, { path: i.path, element: i.element, control: i.control, perFrame: i.perFrame, tolerances: i.tolerances })).preview;
    },
  },
  {
    name: 'bake_control',
    fr: 'FR6.3',
    mutates: true,
    destructive: true,
    description:
      'Replace linked expressions of one control with editable keys. Repeated holds collapse. Pass the options and before from control_bake_target. Checked on whole frames only. Input keys stay and one undo restores all links.',
    input: { type: 'object', required: ['path', 'element', 'control', 'before'], properties: { ...bakeInputs, before: revision } },
    async run({ project }, i) {
      return (
        await bakePlan(project.dir, { path: i.path, element: i.element, control: i.control, perFrame: i.perFrame, tolerances: i.tolerances, before: i.before })
      ).write();
    },
  },
  {
    name: 'expression_bake_target',
    fr: 'FR6.3',
    description:
      'Preview bake_expression for one numeric t => … expression, e.g. y={t => 500 + 100 * sin(t * 3)}: its layer’s active composition frames (first, sampled), key count, maximum error, worst frame and any fallback to exact holds. Writes nothing. Repeat the same options with before.',
    input: { type: 'object', required: ['path', 'element', 'attr'], properties: expressionInputs },
    async run({ project }, i) {
      return (await bakeExpressionPlan(project.dir, { path: i.path, element: i.element, attr: i.attr, perFrame: i.perFrame, tolerance: i.tolerance })).preview;
    },
  },
  {
    name: 'bake_expression',
    fr: 'FR6.3',
    mutates: true,
    destructive: true,
    description:
      'Replace one numeric expression with editable keys over its layer’s whole active window, sampled on whole composition frames and checked against the expression before writing. Other attributes reading the same inputs stay live. Pass the options and before from expression_bake_target. One undo restores the expression.',
    input: { type: 'object', required: ['path', 'element', 'attr', 'before'], properties: { ...expressionInputs, before: revision } },
    async run({ project }, i) {
      return (
        await bakeExpressionPlan(project.dir, {
          path: i.path,
          element: i.element,
          attr: i.attr,
          perFrame: i.perFrame,
          tolerance: i.tolerance,
          before: i.before,
        })
      ).write();
    },
  },
  {
    name: 'tool_console_target',
    fr: 'FR6.3',
    description:
      'Read the shared TSX recording window and output tracks. Declare meta.console as {"title":"Show","controls":["move","light"]} referencing unique id fields of meta.controls. Optional from and to are composition seconds. Choose track to retake just one output. With sample:true return synchronized takes for apply_tool_console, using declared clock sources, optional MIDI CC events and idle manual inputs. Replace manual points with performed values.',
    input: { type: 'object', required: ['path'], properties: { path: pathInput, track: trackInput, sample: { type: 'boolean' }, midi: midiList } },
    async run({ project }, i) {
      const doc = readTsx(project.dir, i.path);
      const plan = consolePlan(i.path, doc.tree, i.track);
      if (i.midi && (!i.sample || !plan.members.some((m) => hasMidi(m.at.sources)))) throw Error('MIDI events need an active MIDI control and sample:true');
      if (i.midi?.some((e: MidiEvent, j: number) => e.ms > plan.recordMs || (j && e.ms < i.midi[j - 1].ms)))
        throw Error('Use ordered MIDI events within the console window');
      const cache = new Map<string, AudioSamples>();
      const takes = [];
      if (i.sample)
        for (const m of plan.members) {
          const at = m.at;
          const origin = originOf(m);
          const points =
            timed(at.sources) || (hasMidi(at.sources) && i.midi?.length)
              ? await inputPoints(project.dir, at, hasMidi(at.sources) ? (i.midi ?? []) : [], cache)
              : [origin, { ...origin, ms: plan.recordMs }];
          takes.push({ id: m.id, points });
        }
      return {
        path: i.path,
        before: snapshot(i.path, doc.text, i.track),
        title: plan.title,
        start: plan.start,
        recordMs: plan.recordMs,
        track: i.track,
        controls: plan.members.map((m) => ({ id: m.id, title: m.title, sources: m.at.sources, tracks: m.outputs.map((o) => o.name) })),
        ...(i.sample ? { takes, layout: consoleLayout(plan) } : {}),
      };
    },
  },
  {
    name: 'apply_tool_console',
    fr: 'FR6.3',
    mutates: true,
    description:
      'Apply one console recording as independent numeric keyframes with one undo. Copy path, before and optional track from tool_console_target. Include exactly one {id,points} take per active control. All start at ms 0, end at the same ms and use normalized x and y. A single track retake leaves all other attributes untouched.',
    input: {
      type: 'object',
      required: ['path', 'before', 'takes'],
      properties: {
        path: pathInput,
        before: revision,
        track: trackInput,
        takes: {
          type: 'array',
          minItems: 1,
          maxItems: 12,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'points'],
            properties: { id: { type: 'string', minLength: 1, maxLength: 48 }, points: sampleList },
          },
        },
      },
    },
    async run({ project }, i) {
      const doc = readTsx(project.dir, i.path);
      if (snapshot(i.path, doc.text, i.track) !== i.before) throw Error('Console target changed');
      const plan = consolePlan(i.path, doc.tree, i.track);
      return applySets(project.dir, i.path, doc.text, consoleSets(plan, i.takes));
    },
  },
  {
    name: 'put_tool_panel',
    fr: 'FR6.3',
    writes: true,
    description:
      'Replace the project tool panel with one native gesture pad. Tool TSX runs once in isolated QuickJS with no imports or host calls. Example: function panel() { return <GesturePad version={1} title="Orbit" mapping="position" /> }. Use turn for rotation and scale or dolly for a perspective Camera. Use orbit for a Camera aimed at a constant target={[x,y,z]} at a fixed height without a parent or pan/tilt offsets. X orbits up to 180 degrees each way and Y changes radius between half and double, tracking focus. A relative mapping can link up to six channels, for example mapping={{target:"Camera", channels:[{attr:"z",input:"y",by:1200},{attr:"focusDistance",input:"y",by:1200}]}}. X and Y inputs are x or y. Camera supports x, y, z, focusDistance, roll, zoom, rotateX, rotateY. Layer supports x, y, z, rotate, scale, opacity. Each by is signed travel from centre to edge. Keep source separately. Only validated data persists. A failed replacement keeps the last working panel.',
    input: { type: 'object', required: ['toolSource'], properties: { toolSource: { type: 'string', maxLength: 65536 } } },
    async run({ project }, i) {
      mayWrite(project);
      const spec = await compilePanel(i.toolSource);
      return exclusive(project, () => {
        mayWrite(project);
        writeFileAtomic(path.join(project.dir, PANEL_FILE), JSON.stringify({ id: randomUUID(), control: spec }));
        heard.forEach((notify) => notify(path.resolve(project.dir), PANEL_FILE));
        return current(project.dir);
      });
    },
  },
  {
    name: 'tool_panel',
    fr: 'FR6.3',
    description: 'Read the current project tool panel and revision, or null when absent. No tool code runs.',
    input: { type: 'object', properties: {} },
    run: ({ project }) => current(project.dir),
  },
  {
    name: 'remove_tool_panel',
    fr: 'FR6.3',
    writes: true,
    destructive: true,
    description: 'Remove this revision of the project tool panel, preserving all composition edits.',
    input: { type: 'object', required: ['revision'], properties: { revision } },
    run: ({ project }, i) =>
      exclusive(project, () => {
        mayWrite(project);
        if (current(project.dir)?.revision !== i.revision) throw Error('Tool panel changed');
        const file = path.join(project.dir, PANEL_FILE);
        fs.unlinkSync(file);
        // A panel just received and removed between two stamp checks looks absent at both checks.
        for (const notify of atomicWrites) notify(file);
        heard.forEach((notify) => notify(path.resolve(project.dir), PANEL_FILE));
        return { removed: true };
      }),
  },
  {
    name: 'apply_tool_gesture',
    fr: 'FR6.3',
    mutates: true,
    description:
      'Write mapped numeric keys across TSX elements in one undoable edit. Copy path, element, revision, control (when returned) and before from tool_gesture_target. Points are normalized, ordered and start at 0 ms. For orbit, dolly and custom mappings start at x=0.5, y=0.5. Use points="pullBack" for an eased camera move away from the scene. Orbit writes x, z and focusDistance together. Linked or transformed takes start when all targets are active and preserve keys outside the take. Threshold channels switch with hold keys.',
    input: {
      type: 'object',
      required: ['path', 'element', 'revision', 'before', 'points'],
      properties: {
        path: pathInput,
        element: { type: 'string', minLength: 1 },
        revision: { anyOf: [revision, { type: 'string', const: 'inline' }] },
        control: controlIndex,
        keyTime: {
          type: 'number',
          minimum: 0,
          description:
            'For an inline numeric control, insert or replace a key on every bound channel at this composition time in seconds. Pass one position at ms=0. Other keys are preserved.',
        },
        before: { type: 'string' },
        recorded: {
          type: 'boolean',
          description:
            'Smooth a performance sampled on the playback clock and simplify synchronized keyframes. Up to 8192 samples through recordMs (120 s maximum). Times are relative to the returned start, shared across all targets.',
        },
        points: {
          anyOf: [{ const: 'pullBack', type: 'string' }, sampleList],
        },
      },
    },
    run: async ({ project }, i) => {
      const panel = i.revision === 'inline' ? null : current(project.dir);
      if (i.revision !== 'inline' && panel?.revision !== i.revision) throw Error('Tool panel changed');
      const { tree, text } = readTsx(project.dir, i.path);
      const at: PadTarget | null = panel ? target(i.path, tree, i.element, panel.mapping) : inlineTarget(i.path, tree, i.element, i.control);
      if (!at || at.before !== i.before) throw Error('Gesture target changed');
      if (i.recorded && i.points === 'pullBack') throw Error('A recording requires timed points');
      const sets = gestureSets(at, { ...i, points: i.points === 'pullBack' ? pullBack(at) : i.points } as Gesture);
      return applySets(project.dir, i.path, text, sets, !!at.binding);
    },
  },
  {
    name: 'tool_gesture_target',
    fr: 'FR6.3',
    description:
      'Read a TSX element and its axes for apply_tool_gesture. Optional control source is "mouse", "trackpad", "wasd", {"type":"audio","element":"music","gain":2} (RMS of project Audio), {"type":"beat","bpm":120,"offset":0,"decay":0.18} (seconds), {"type":"midi","channel":1,"cc":74} or {"x":"trackpad","y":{"type":"beat","bpm":100}}. For timed inputs set sample:true to receive points ready for apply_tool_gesture with recorded:true. MIDI CC events can be supplied as midi:[{ms,channel,cc,value}]. Manual axes start at home. With inline:true use an element id or path in meta.controls. Use type pad or slider with 1-6 channels on existing numeric attributes including imported component parameters or Html param:speed. E.g. {"element":"meter/bar","type":"pad","channels":[{"attr":"w","input":"x","by":40},{"attr":"opacity","input":"y","by":0.5,"min":0,"max":1}]}. A slider uses x only. A channel can override element to link another node. Use by for relative gain or to:[low,high] for an absolute range. map takes one step or an ordered array of "reverse", "smoothstep", {"power":2}, {"threshold":0.7}, {"curve":[[0,0],[0.5,0.3],[1,1]]} or {"bezier":[0.42,0,0.58,1]}. Each step transforms normalized 0..1 input. All destinations must overlap in time. For a camera, use a positive constant lens. Relative bindings accept literal numbers or numeric keys. For an inline camera use inline:true with JSON export const meta = {"controls":[{"element":"rig","type":"orbit"}]}. Use dolly or pad with channels such as [{"attr":"roll","input":"x","by":30}] for explicit camera bindings. To change a numeric node field use {"element":"badge/ring","attr":"w","type":"slider","min":0,"max":400,"step":1} in controls.',
    input: {
      type: 'object',
      required: ['path', 'element'],
      properties: {
        control: controlIndex,
        inline: { type: 'boolean' },
        path: pathInput,
        element: { type: 'string', minLength: 1 },
        sample: { type: 'boolean' },
        midi: midiList,
      },
    },
    run: async ({ project }, i) => {
      if (i.midi && !i.sample) throw Error('MIDI events require sample:true');
      const panel = i.inline ? null : current(project.dir);
      if (!panel && !i.inline) throw Error('No tool panel');
      const tree = readTsx(project.dir, i.path).tree;
      const at: PadTarget | null = panel ? target(i.path, tree, i.element, panel.mapping) : inlineTarget(i.path, tree, i.element, i.control);
      if (!at) throw Error('Pick a compatible Layer, Camera or inline element with numeric channels');
      return {
        revision: panel?.revision ?? 'inline',
        element: i.element,
        path: i.path,
        axes: at.axes,
        ...(at.sources ? { sources: at.sources } : {}),
        ...(i.sample ? { points: await inputPoints(project.dir, at, i.midi ?? []) } : {}),
        ...(at.controlIndex !== undefined ? { control: at.controlIndex } : {}),
        ...(at.binding ? { homeX: at.binding.home, type: at.binding.slider ? 'slider' : 'pad', start: at.start, maxMs: at.maxMs } : {}),
        recordMs: at.recordMs,
        ...(at.orbit ? { orbit: at.orbit } : {}),
        before: at.before,
        ...(at.relative ? { relative: true, maxMs: at.maxMs, start: at.start } : {}),
      };
    },
  },
];
