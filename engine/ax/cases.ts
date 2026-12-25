export const MAX_CASES = 128;
export const MAX_SEED = 0xffff_ffff;

type History = { from: number; frame: number };
type Mip = History & { family: 'mip'; scaleX: number; startY: number };
export type Slots = { family: 'slots'; width: number; cards: number; height?: number };
type Layers = History & { family: 'layers'; depth: number; width: number; blur: number; clip: boolean };
export type GpuCase = Mip | Slots | Layers;

function integer(name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer in ${min}..${max}`);
  return value;
}

/** Replay only bounded parameters. Both sources and the media path come from this module. */
export function parseCase(value: unknown): GpuCase {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a GPU case');
  const input = value as Record<string, unknown>;
  const { family } = input;
  let result: GpuCase;
  if (family === 'slots') {
    result = { family, width: integer('width', input.width, 251, 957), cards: integer('cards', input.cards, 1, 28) };
    if (Object.hasOwn(input, 'height')) result.height = integer('height', input.height, 56, 248);
  } else if (family === 'mip' || family === 'layers') {
    const frame = integer('frame', input.frame, 1, 4);
    const from = integer('from', input.from, 0, frame - 1);
    if (family === 'mip') {
      result = { family, frame, from, scaleX: integer('scaleX', input.scaleX, 1, 100), startY: integer('startY', input.startY, 1, 100) };
    } else {
      if (typeof input.clip !== 'boolean') throw new Error('clip must be a boolean');
      result = {
        family,
        frame,
        from,
        clip: input.clip,
        width: integer('width', input.width, 1, 256),
        depth: integer('depth', input.depth, 1, 5),
        blur: integer('blur', input.blur, 0, 32),
      };
    }
  } else throw new Error('Unknown GPU case family');
  for (const key of Object.keys(input)) if (!Object.hasOwn(result, key)) throw new Error(`Unexpected GPU case field ${key}`);
  return result;
}

export function generateCases(seed: number, count: number): GpuCase[] {
  integer('seed', seed, 0, MAX_SEED);
  integer('count', count, 1, MAX_CASES);
  const pick = (values: number[]) => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return values[((seed ^ (seed >>> 13)) >>> 0) % values.length];
  };
  const mip: Mip = { family: 'mip', scaleX: 32, startY: 20, frame: 1, from: 0 };
  const cases: GpuCase[] = [mip, { family: 'slots', width: 572, cards: 28 }, { ...mip, startY: 100 }];
  while (cases.length < count) {
    const history = { frame: pick([1, 2, 3, 4]), from: 0 };
    cases.push(
      {
        family: 'layers',
        ...history,
        depth: pick([2, 3, 4, 5]),
        width: pick([63, 64, 65, 127, 128, 129]),
        blur: pick([0, 1, 4, 12, 24]),
        clip: pick([0, 1]) === 1,
      },
      { family: 'mip', ...history, scaleX: pick([24, 25, 26, 32, 49, 50, 51]), startY: pick([12, 20, 49, 50, 51, 100]) },
      // Allow for the box fringe and transparent border when probing 64 px allocation steps.
      { family: 'slots', width: 64 * pick([4, 6, 8, 9, 12, 15]) - 4 + pick([-1, 0, 1]), cards: pick([1, 2, 8, 28]) },
    );
  }
  return cases.slice(0, count);
}

function image({ scaleX, startY, frame }: Mip) {
  const scaleY = startY === 100 ? '1' : `(t) => ${startY / 100} + ${(100 - startY) / 100} * t${frame === 1 ? '' : ` / ${frame}`}`;
  return `export default (
  <Composition id="seek" width={640} height={1840} fps={1} duration={${frame + 1}} background="#f8f6fc">
    <Image id="photo" src="media/web-dashboard.png" x={320} y={920} w={1440} h={1800} scaleX={${scaleX / 100}} scaleY={${scaleY}} />
  </Composition>
);
`;
}

function siblings({ width, cards, height = 120 }: Slots, extra: number) {
  function card(id: string, x: string, y: number, w: number, h: number) {
    return `  <Layer id="g${id}" x={${x}} y={${y}} opacity={0.75}>
    <Rect id="p${id}" w={${w}} h={${h}} fill="#6750a4" />
    <Rect id="q${id}" w={48} h={32} fill="#f5c26b" />
    <Draw id="draw" in={[ref("p${id}"), ref("q${id}")]} />
    <Output id="out" in={ref("draw")} />
  </Layer>`;
  }
  const coverHeight = Math.max(200, height + 16);
  const children = [card('panel', '1000', 600, 1900, 1000), card('bar', '1000', 1420, width + extra, height)];
  for (let i = 0; i < cards; i++) {
    children.push(card(String(i), `(t) => ${2250 + 395 * (i % 4)} + 60 * t`, 200 + 280 * Math.floor(i / 4), 200, 120));
  }
  // Opaque covers at identical coordinates hide the only change between the two compositions.
  return `export default (
<Composition id="probe" width={3840} height={2160} fps={30} duration={1} background="#f8f6fc">
${children.join('\n')}
  <Rect id="edgeL" x={${1000 - Math.floor(width / 2)}} y={1420} w={24} h={${coverHeight}} fill="#207664" />
  <Rect id="edgeR" x={${1000 + Math.floor(width / 2)}} y={1420} w={24} h={${coverHeight}} fill="#207664" />
</Composition>
);
`;
}

/** Each layer is a component that places the one inside it. */
function nested({ frame, depth, width, blur, clip }: Layers) {
  const files: Record<string, string> = {
    'Layer0.tsx': `export default () => (
  <Group id="root">
    <Rect id="card" x={48} y={48} w={(t) => ${width} + t} h={84} fill="#6750a4" />
    <Rect id="mark" x={80} y={40} w={48} h={32} fill="#f5c26b" />
  </Group>
);
`,
  };
  for (let i = 1; i < depth; i++) {
    files[`Layer${i}.tsx`] = `import Layer${i - 1} from './Layer${i - 1}.tsx';
export default () => <Layer${i - 1} id="g${i}" opacity={0.75} />;
`;
  }
  const source = `import Layer${depth - 1} from './Layer${depth - 1}.tsx';
export default (
  <Composition id="layers" width={320} height={240} fps={1} duration={${frame + 1}} background="#f8f6fc">
    <Layer${depth - 1} id="outer" x={(t) => 12 + 16 * t} y={48} w={96} h={96} clip={${clip}} opacity={0.75} blur={${blur}} />
  </Composition>
);
`;
  return { source, files };
}

/** `files`: the components `source` imports, by the name beside it. */
type Run = { source: string; files?: Record<string, string>; from: number; to: number };

/** Frame ranges include both ends. Compare the final frame of each run. */
export function materialize(c: GpuCase): { a: Run; b: Run; media?: string } {
  if (c.family === 'slots') {
    return { a: { source: siblings(c, 0), from: 0, to: 0 }, b: { source: siblings(c, 1), from: 0, to: 0 } };
  }
  const film = c.family === 'mip' ? { source: image(c) } : nested(c);
  return {
    a: { ...film, from: c.from, to: c.frame },
    b: { ...film, from: c.frame, to: c.frame },
    ...(c.family === 'mip' ? { media: 'examples/product-ui' } : {}),
  };
}

function* reductions(c: GpuCase): Generator<GpuCase> {
  if (c.family === 'slots') {
    for (let cards = 1; cards < c.cards; cards++) yield { ...c, cards };
    return;
  }
  for (let from = c.frame - 1; from > c.from; from--) yield { ...c, from };
  if (c.family === 'layers') {
    for (let depth = 1; depth < c.depth; depth++) yield { ...c, depth };
    if (c.blur) yield { ...c, blur: 0 };
    if (c.clip) yield { ...c, clip: false };
  }
}

/** The original failure is known. Keep a reduction only when the runner reproduces it. */
export async function shrinkCase(value: GpuCase, keep: (candidate: GpuCase) => Promise<boolean>, budget: number) {
  integer('budget', budget, 0, MAX_CASES);
  const tried = new Set<string>();
  while (tried.size < budget) {
    const candidate = Array.from(reductions(value)).find((c) => !tried.has(JSON.stringify(c)));
    if (!candidate) break;
    tried.add(JSON.stringify(candidate));
    if (await keep(candidate)) value = candidate;
  }
  return { value, attempts: tried.size };
}
