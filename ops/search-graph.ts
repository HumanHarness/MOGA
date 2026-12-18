import { graphKinds } from '../core/node-edits.ts';
import { nodeAttributes } from './tsx-compile.ts';
import { listPresets } from './tsx-presets.ts';
import { localCurves } from './curve-presets.ts';

type Target = { path: string; element: string };
const examples: Record<string, { example: string; units?: Record<string, string>; defaults?: Record<string, number | boolean> }> = {
  Trim: {
    example: '<Trim id="result" in={ref("a")} start={0} end={0.6} stroke="#fff" strokeWidth={4} />',
    units: { start: 'path fraction', end: 'path fraction', offset: 'path fraction' },
    defaults: { start: 0, end: 1, offset: 0, each: false },
  },
  Morph: {
    example: '<Morph id="result" in={[ref("a"),ref("b")]} progress={0.5} fill="#fff" />',
    units: { progress: 'fraction from first path to second' },
    defaults: { progress: 0 },
  },
  Blur: { example: '<Blur id="result" in={ref("draw")} radius={4}/>', units: { radius: 'px' } },
};
export async function openNode(ref: string) {
  const node = graphKinds().find((row) => row.ref === ref);
  if (!node) throw new Error('Unknown node ' + ref);
  const params = await nodeAttributes(node.name);
  if (!params) throw new Error('Node unavailable in this compiler: ' + ref);
  return { ...node, ...examples[node.name], params };
}
export function graphPresets(dir: string, target?: Target) {
  return listPresets(dir, target ? { path: target.path, layer: target.element } : undefined).map(({ id, path, ports, problems, fits, why }) => {
    const fit = fits && 'fits' in fits ? fits : undefined;
    const missing = fit
      ? Object.entries(fit.ports)
          .filter(([, v]) => !v.candidates.length)
          .map(([name, p]) => name + ' (' + p.type + ')')
      : [];
    return {
      family: 'layer',
      name: id,
      path,
      ref: 'layer-preset:' + path,
      requires: ports,
      ...(fit ? { fits: fit.fits && !problems.length, ports: fit.ports } : {}),
      ...(problems.length ? { problems } : {}),
      why: why ?? problems[0] ?? (fits && 'why' in fits ? fits.why : missing.length ? 'Missing ' + missing.join(', ') : undefined),
    };
  });
}
export function curvePresets() {
  return localCurves().map(({ name, id, ease }) => ({ name, ref: 'curve:' + id, family: 'curve', ease }));
}
