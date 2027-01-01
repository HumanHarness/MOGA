// What a page (`<Html>`) draws in a place a person points at (docs/decisions/html-pages.md#picking-what-a-page-draws):
// its elements, the objects of its three.js scene, or the lines of code that drew on its canvas, as the page itself
// said (engine/src/outside/pick.js). Kept with a note as it was when it was written: a snapshot, not an address.
type Box = { x: number; y: number; w: number; h: number };

export type PagePart = {
  /** html: an HTML or SVG element; three: an object of a three.js scene; canvas: what some lines drew on a 2D canvas,
   * or a canvas nobody can look into */
  is: 'html' | 'three' | 'canvas';
  /** a CSS selector that finds it in the page, or its path in the scene (`scene > "orb" > children[0]`) */
  name: string;
  /** a 3D object's kind, geometry and material */
  what?: string;
  /** the words it shows */
  text?: string;
  /** the page's lines that drew or added it, `scene.html:42 drawCloud`, the caller first */
  at?: string[];
  /** how many of the things those lines draw are here, and how many they draw in all */
  draws?: number[];
  /** where it is, in the page's own pixels */
  box: Box;
};
export type InPage = {
  /** the Html element, and the file of the page it draws */
  element: string;
  page: string;
  /** the place pointed at, in the page's own pixels (no size: a point) */
  region: Box;
  /** the best fit for the region first */
  parts: PagePart[];
  /** how many more parts are there than are said */
  more?: number;
};

const box = {
  type: 'object',
  required: ['x', 'y', 'w', 'h'],
  properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
} as const;
/** InPage as an operation takes it (add_note, mark_example, a quoted moment). */
export const inPageField = {
  type: 'array',
  maxItems: 20,
  description: 'What the pages (Html elements) under the region draw there, as the Studio reads it: the page, the region in its own pixels, and its parts',
  items: {
    type: 'object',
    required: ['element', 'page', 'region', 'parts'],
    properties: {
      element: { type: 'string' },
      page: { type: 'string' },
      region: box,
      parts: {
        type: 'array',
        items: {
          type: 'object',
          required: ['is', 'name', 'box'],
          properties: {
            is: { enum: ['html', 'three', 'canvas'] },
            name: { type: 'string' },
            what: { type: 'string' },
            text: { type: 'string' },
            at: { type: 'array', items: { type: 'string' } },
            draws: { type: 'array', items: { type: 'number' } },
            box,
          },
        },
      },
      more: { type: 'number' },
    },
  },
} as const;

/** What the engine answers for a page under an area (`page`, engine/src/protocol.rs). */
export type PageUnder<Wanted = object> = { wanted: Wanted & { src: string }; area: [number, number, number, number]; to: number[] };
/** What a page is asked for: to be at a frame before anyone points (`ready`), for the pointer over it (`hover`), or for a
 * click or a circle (`pick`). A newer ask takes the place of the last one of its kind only: a pointer that moves on never
 * drops the circle still being read. */
export type PageLane = 'ready' | 'hover' | 'pick';

/** What a page answers; without `parts`, why it cannot now: `error`, or `waiting` while Chromium is still coming. */
export type Said = { parts?: (Omit<PagePart, 'box'> & { box: [number, number, number, number] })[]; more?: number; error?: string; waiting?: string };

const boxOf = ([x, y, w, h]: [number, number, number, number]): Box => ({ x, y, w, h });
const tenth = (v: number) => Math.round(v * 10) / 10;

/** The page's answer for `element`, as it is kept; `at`: each part's box on the frame, for outlining it; null when the
 * page cannot be asked yet. */
export function inPage(element: string, under: PageUnder, said: Said): { inPage: InPage; at: Box[] } | null {
  if (said.error) throw new Error(said.error);
  const { parts } = said;
  if (!parts) return null;
  const on = (b: [number, number, number, number]) => {
    const m = under.to;
    const points = [
      [b[0], b[1]],
      [b[0] + b[2], b[1]],
      [b[0] + b[2], b[1] + b[3]],
      [b[0], b[1] + b[3]],
    ].map(([x, y]) => {
      const w = m[6]! * x! + m[7]! * y! + m[8]!;
      return [(m[0]! * x! + m[1]! * y! + m[2]!) / w, (m[3]! * x! + m[4]! * y! + m[5]!) / w] as const;
    });
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  return {
    inPage: {
      element,
      page: under.wanted.src,
      region: boxOf(under.area.map(tenth) as [number, number, number, number]),
      parts: parts.map((p) => ({ ...p, box: boxOf(p.box) })),
      ...(said.more ? { more: said.more } : {}),
    },
    at: parts.map((p) => on(p.box)),
  };
}

/** A part in a few words: what a chip or a list shows of it. */
export const partName = (p: PagePart) =>
  p.text ||
  (p.is === 'three' ? (/"([^"]+)"$/.exec(p.name)?.[1] ?? p.what?.split(', ')[1]?.split('(')[0] ?? p.name) : p.is === 'canvas' ? (p.at?.[0] ?? p.name) : p.name);

/** A part as an agent reads it, on a line. */
export function partLine(p: PagePart): string {
  const b = p.box;
  return [
    p.name,
    p.what && `(${p.what})`,
    p.text && `"${p.text.replace(/"/g, "'")}"`,
    p.at?.length && `${p.is === 'three' ? 'added' : 'drawn'} at ${p.at.join(' < ')}`,
    p.draws && `${p.draws[0]} of the ${p.draws[1]} these lines draw`,
    `box ${[b.x, b.y, b.w, b.h].map(Math.round).join(',')}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What is pointed at in the pages, for an agent's prompt; '' when nothing was said. */
export const inPageText = (all: InPage[] | undefined) =>
  (all ?? [])
    .map((p) => {
      const r = p.region;
      return `<in-page element="${p.element}" page="${p.page}" region="${[r.x, r.y, r.w, r.h].map(Math.round).join(',')} (the page's own pixels: x,y,w,h)" parts="the best fit for the region first">\n${p.parts.map(partLine).join('\n')}${p.more ? `\nand ${p.more} more` : ''}\n</in-page>`;
    })
    .join('\n');
