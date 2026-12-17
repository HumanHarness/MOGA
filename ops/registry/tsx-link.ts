import { findElement } from '../../core/tsx-attr.ts';
import { reads, dependencies } from '../../core/tsx-dependencies.ts';
import { instanceAttrs, rigControls, trackKind, controlTypes } from '../../core/tsx-inputs.ts';
import { earlier } from '../../core/tsx-mapping.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { tsxProps, compileTsx } from '../tsx-compile.ts';
import { readTsx, prepareTsxAttrs } from '../tsx-nodes.ts';

import { tsxOf } from './tsx-read.ts';
import { attrSource } from './tsx-elements.ts';
import type { Operation } from '../operation.ts';
import { S } from './inputs.ts';
import { refused } from '../../core/error-code.ts';

export const controlSchema = {
  type: 'object',
  description: 'Named controls on the composition clock. Declare before readers. Points use name.x, name.y or name.z.',
  additionalProperties: {
    type: 'object',
    required: ['type', 'default'],
    additionalProperties: false,
    properties: {
      type: { type: 'string', enum: [...controlTypes] },
      default: { anyOf: [{ type: 'number' }, { type: 'string' }, { type: 'boolean' }, { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3 }] },
      min: { type: 'number' },
      max: { type: 'number' },
      group: { type: 'string' },
      id: { type: 'string' },
      options: { type: 'array', items: { type: 'string' }, minItems: 1 },
    },
  },
};
export const linkValue: Operation = {
  name: 'link_value',
  fr: 'FR1',
  mutates: true,
  description:
    'Drive one TSX property from an earlier control or numeric property. Supply exactly one source, numeric expression (MOGA math, no arrow), or detachAt in composition seconds to keep that frame. Read element_params and echo expected to change a link. Never overwrites keys.',
  input: {
    type: 'object',
    required: ['composition', 'element', 'attr'],
    properties: {
      composition: S.composition,
      element: { type: 'string' },
      attr: { type: 'string' },
      source: {
        type: 'object',
        required: ['element', 'attr'],
        additionalProperties: false,
        properties: { element: { type: 'string' }, attr: { type: 'string' } },
      },
      expression: { type: 'string', description: 'Example: prop("rig","turn") + 0.5 * prop("rig","wind")', maxLength: 2048 },
      expected: { type: ['string', 'null'] },
      detachAt: { type: 'number', minimum: 0 },
    },
  },
  run: async (ctx, i) => {
    const rel = tsxOf(ctx, { composition: i.composition });
    if (!rel) throw Error('Open a TSX composition');
    const { tree, text } = readTsx(ctx.project.dir, rel);
    const where = findElement(tree, i.element);
    if ('why' in where) throw refused(where);
    const { el, path } = where;
    const target = path.slice(1).join('/');
    const old = el.attrs[i.attr] ?? null;
    const src = instanceAttrs(el, tree)[i.attr];
    if (!src || !/^[\w-]+$/.test(i.attr) || ['id', 'controls', 'parent', 'matte', 'in', 'of', 'map', 'start', 'duration', 'end'].includes(i.attr))
      throw Error('Choose an editable property');
    const v = valueOf(src);
    const linked = reads(src).some((r) => r.call === 'prop');
    if ((linked || i.expected !== undefined) && i.expected !== old) throw Error('Source changed. Read element_params and pass expected.');
    if (v.kind === 'keys' || v.kind === 'ref' || (v.kind === 'source' && !linked)) throw Error('Keep the original keys or expression');
    if ([i.source, i.expression, i.detachAt].filter((x) => x !== undefined).length !== 1) throw Error('Choose source, expression or detachAt');
    let next: string;
    if (i.detachAt !== undefined) {
      if (!linked) throw Error('No link to disconnect');
      const props = await tsxProps(ctx.project.dir, rel, el.id, i.detachAt);
      const sample = Array.isArray(props) ? props.find((p) => p.name === i.attr)?.value : undefined;
      if (sample === undefined) throw Error('Cannot sample the linked value');
      next = attrSource(sample);
    } else {
      const kind = trackKind(tree, el, i.attr, src) ?? tree.definitions?.[el.tag]?.inputs[i.attr]?.type;
      if (i.source && (!/^[\w-]+$/.test(i.source.element) || !/^\w[\w-]*(?:\.[xyz])?$/.test(i.source.attr))) throw Error('Invalid source');
      const body: string = i.expression ?? 'prop(' + JSON.stringify(i.source.element) + ',' + JSON.stringify(i.source.attr) + ')';
      if (body.length > 2048 || !/^[\w. ,'"()+*/%?:!<>=&|-]+$/.test(body) || /\/[*/]|=>/.test(body)) throw Error('Use a numeric MOGA expression');
      const refs = reads('{' + body + '}').filter((r) => r.call === 'prop');
      if (!refs.length) throw Error('Read a control with prop("rig","name")');
      const blocked = new Set([target.split('/')[0]!]);
      const edges = dependencies(tree).edges;
      for (const id of blocked) for (const edge of edges) if (edge.from.layer === id) blocked.add(edge.to.layer);
      let numeric = false;
      for (const r of refs) {
        if (!earlier(tree, r.id, target) || blocked.has(r.id)) throw Error('Place the source before its target and avoid cycles');
        const from = tree.root[0]!.children.find((e) => e.id === r.id)!;
        const decl = rigControls(from)[r.attr];
        numeric = !decl || decl.type === 'number';
        if (
          i.expression === undefined &&
          kind &&
          kind !== (numeric ? 'number' : decl!.type) &&
          !(decl && ['element', 'choice'].includes(decl.type) && ['text', 'string', 'choice'].includes(kind))
        )
          throw Error('Incompatible control type');
      }
      next = i.expression !== undefined || numeric ? '{t => ' + body + '}' : '{' + body + '}';
    }
    const plan = prepareTsxAttrs(ctx.project.dir, rel, (_, base) => {
      if (base !== text) throw Error('Composition changed. Read element_params again.');
      return [{ element: target, attr: i.attr, value: next }];
    });
    const compiled = await compileTsx(ctx.project.dir, rel, plan.text);
    const error = compiled.diagnostics.find((d) => d.severity === 'error');
    if (error || !compiled.composition) throw Error(error?.message ?? 'Invalid property link');
    return plan.write();
  },
};
