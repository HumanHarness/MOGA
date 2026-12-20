// Shared layers are definitions in a source package. Only the engine understands their placement.
// The older web previews still receive a stage document from market_preview.
export function marketStageTarget(i: { kind: string; name: string; package: { name: string } }, web: boolean, native: boolean) {
  const layer = i.kind === 'layer';
  const item = `${layer ? 'component' : i.kind}:${i.name}`;
  const page = web && layer ? 'engine-stage' : 'stage';
  return { page, engine: native || page === 'engine-stage', target: { package: i.package.name, item } };
}
