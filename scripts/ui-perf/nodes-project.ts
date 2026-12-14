// The project the TSX panels' monkey (scripts/ui-fuzz.ts --nodes) works on: a copy of examples/tobs with two
// compositions written in TSX beside its own: the layers fixture (engine/fixture/source/layers.tsx: three layers, wires,
// effects) and `nodes`, one layer of `count` nodes (nodes.md §9: "at 200 nodes in a layer"), shapes taken in pairs by
// path combiners and all of them drawn, so every box has a wire and the graph view is as full as a real one gets.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '../..');
const SHAPES = ['Rect', 'Ellipse', 'Star'] as const;
const COMBINE = ['Union', 'Subtract', 'Intersect', 'Xor'] as const;

/** One layer of `count` nodes, Draw and Output among them: shapes, each pair taken by a combiner, every combiner drawn. */
export function manyNodes(count = 200): string {
  const lines: string[] = [];
  const drawn: string[] = [];
  // a pair of shapes and the combiner taking them are three nodes; Draw and Output are two more
  const groups = Math.floor((count - 2) / 3);
  for (let g = 0; g < groups; g++) {
    const shape = (k: number) => {
      const tag = SHAPES[(g + k) % SHAPES.length]!;
      const size = tag === 'Star' ? `points={5} radius={${12 + (g % 7)}} inner={0.5}` : `w={${20 + (g % 9) * 2}} h={${16 + (g % 5) * 3}}`;
      return `      <${tag} id="s${g}-${k}" ${size} x={${(g % 20) * 60 - 570}} y={${Math.floor(g / 20) * 70 - 300 + k * 10}} />`;
    };
    lines.push(shape(0), shape(1));
    lines.push(
      `      <${COMBINE[g % COMBINE.length]} id="c${g}" in={[ref('s${g}-0'), ref('s${g}-1')]} fill="#${((g * 2654435761) >>> 8).toString(16).padStart(6, '0').slice(0, 6)}" />`,
    );
    drawn.push(`ref('c${g}')`);
  }
  // what is left over of `count` are shapes drawn on their own
  for (let k = groups * 3 + 2; k < count; k++) {
    lines.push(`      <Rect id="r${k}" w={24} h={24} x={${(k % 20) * 60 - 570}} y={330} />`);
    drawn.push(`ref('r${k}')`);
  }
  return `// ${count} nodes in one layer: the graph view, the code panel and the layers' rows at their heaviest (scripts/ui-perf/nodes-project.ts).
export default (
  <Composition id="nodes" width={1280} height={720} fps={30} duration={4} background="#f8f6fc">
    <Layer id="many" x={640} y={360}>
${lines.join('\n')}
      <Draw id="many-draw" in={[${drawn.join(', ')}]} />
      <Output id="many-out" in={ref('many-draw')} />
    </Layer>
  </Composition>
);
`;
}

/** A fresh copy of the project in a temp folder: its path. */
export function nodesProject(count = 200): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ui-nodes-'));
  fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (f) => !/[/\\](out|node_modules)$/.test(f) });
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, 'compositions/layers.tsx'));
  fs.writeFileSync(path.join(dir, 'compositions/nodes.tsx'), manyNodes(count));
  return dir;
}
