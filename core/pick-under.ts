// What a click on the frame picks among what is stacked under the pointer, as After Effects and Figma pick it
// (docs/decisions/feedback.md#picking-on-the-frame). The stage answers what is drawn under the point, front to back,
// each thing with the elements holding it (innermost first) and how opaque it is drawn there (engine/format/src/boxes.rs
// `hit`). A click lands on the topmost thing a person can see there: a grain or grading veil over the whole frame,
// drawn nearly transparent, lets the click through to what it covers. Of the elements holding what the click landed on,
// a plain click picks the outermost (a group whole), or, while something inside a group is picked, the one at that
// level; a double click goes one level in; Ctrl/⌘ picks the innermost directly. 选择图层 lists everything there. A
// composition nested in the one shown is picked whole, as After Effects picks a precomp: nothing inside it is picked
// on the frame, by a click, Ctrl/⌘ or 选择图层; a double click on it opens it.

/** One thing drawn under the point: the elements holding it, innermost first, and how opaque it is drawn there.
 * `nested`: how many of `ids`, from the innermost, are inside a composition placed in the one shown (its own
 * elements); the element placing it comes next. */
export type Under = { ids: string[]; alpha: number; nested?: number; point?: Point3 };

/** A point of the scene, [x, y, z] in the space of the camera filming the composition: its container's, as camera_rig
 * reads the camera's pose and move_camera takes `about`. */
export type Point3 = [number, number, number];

/** Below this opacity a thing is a veil: a click passes through it to what is drawn clearer beneath. */
export const SEEN = 0.25;

/** What a click lands on: the topmost thing drawn at least SEEN there, or, when everything there is a veil, the topmost. */
export function landed(under: Under[]): Under | undefined {
  return under.find((u) => u.alpha >= SEEN) ?? under[0];
}

/** An element picked now, with the elements holding it, innermost first (the stage's `within`). */
export type Held = { id: string; within: string[] };

/**
 * What a click picks. `deep` (Ctrl/⌘): the element that drew what the click landed on. Otherwise the outermost element
 * holding it, unless the click is inside what is picked (that stays picked) or beside it in a group that holds them
 * both (then the element at that level, as Figma keeps a selection's level).
 */
export function clicked(under: Under[], picked: Held[], deep = false): string | undefined {
  const u = landed(under);
  if (!u?.ids.length) return undefined;
  if (deep) return u.ids[0];
  for (let i = 0; i < u.ids.length; i++) {
    const id = u.ids[i]!;
    if (picked.some((p) => p.id === id)) return id;
    if (i > 0 && picked.some((p) => p.within.includes(id))) return u.ids[i - 1];
  }
  return u.ids[u.ids.length - 1];
}

/** What a double click picks: one level in from the picked element holding what the click landed on; none when the
 * click is on an element that holds nothing there (the Studio then opens it, as it opens a component). */
export function entered(under: Under[], picked: string[]): string | undefined {
  const u = landed(under);
  if (!u) return undefined;
  const at = u.ids.findIndex((id) => picked.includes(id));
  return at > 0 ? u.ids[at - 1] : undefined;
}

/** The point of the scene under a frame point, as the stage's `hit` says it (engine/format/src/boxes.rs `hit`): where
 * the nearest thing a person sees there stands in the space of the camera filming, passing a veil as a click does and
 * what that camera does not see (a fixed caption, a composition with a camera of its own); null where nothing in that
 * space is drawn. Asked once per press (preview-stage.ts `pointAt`): what a camera tool orbits about (camera-tool.tsx). */
export function pointUnder(under: Under[]): Point3 | null {
  const seen = under.find((u) => u.alpha >= SEEN && u.point) ?? under.find((u) => u.point);
  return seen?.point ?? null;
}

/** Every element under the point, for 选择图层: what drew each thing, top first, then the groups holding them,
 * innermost first, each once. */
export function stacked(under: Under[]): string[] {
  const out: string[] = [];
  for (const u of under) if (u.ids[0] && !out.includes(u.ids[0])) out.push(u.ids[0]);
  for (const u of under) for (const id of u.ids.slice(1)) if (!out.includes(id)) out.push(id);
  return out;
}

/** The stage's answer kept to what the Studio can pick on this composition's frame: what is inside a nested
 * composition is left out (the element placing it stands for it), then ids it cannot pick (`pickable`, as solo and
 * hide show it); a thing none of whose holders it can pick is left out. So is what a locked element drew (`locked`):
 * a click passes it for what is beneath, as in Figma, rather than picking the group that holds it. */
export function pickableUnder(under: Under[], pickable: (id: string) => boolean, locked: readonly string[] = []): Under[] {
  const free = locked.length ? under.filter((u) => !u.ids.slice(u.nested ?? 0).some((id) => locked.includes(id))) : under;
  return free.map((u) => ({ ids: u.ids.slice(u.nested ?? 0).filter(pickable), alpha: u.alpha })).filter((u) => u.ids.length > 0);
}

type Box = { x: number; y: number; w: number; h: number };
/** What a stage answers a `pick` with (studio/features/geometry-queries.ts `Picked`): every element under the point,
 * top first (`stacked`), each with its box on the frame, and whether it is a page (`<Html>`), which says itself what is under the point; what is drawn there (`under`); and for each element the Studio
 * has picked, the elements holding it (`within`), for `clicked`. */
export type PickAnswer = { scene: string; layers: { layer: string; box: Box; page?: true }[]; under: Under[]; within: Record<string, string[]> };

/** The `pick` answer of a stage that draws with the engine (studio/features/native-stage.tsx, runtime/engine-stage.ts):
 * `hit` is the engine's answer for the point, `boxes` asks where elements are drawn and what holds them, `owners` names
 * each element the Studio can pick with its group, `picked` what the Studio has picked now, `locked` what is locked
 * (ops/engine-preview.ts `tsxPreview`). */
export async function pickAnswer(
  hit: Under[],
  pickable: (id: string) => boolean,
  boxes: (ids: string[]) => Promise<{ id: string; box: Box; within?: string[] }[]>,
  owners: Record<string, string>,
  picked: string[],
  locked: readonly string[] = [],
  pages: readonly string[] = [],
): Promise<PickAnswer> {
  const under = pickableUnder(hit, pickable, locked);
  const ids = stacked(under);
  const got = await boxes([...new Set([...ids, ...picked])]);
  const layers = ids.flatMap((id) => {
    const b = got.find((g) => g.id === id);
    return b ? [{ layer: id, box: b.box, ...(pages.includes(id) ? { page: true as const } : {}) }] : [];
  });
  const within = Object.fromEntries(picked.map((id) => [id, (got.find((g) => g.id === id)?.within ?? []).filter(pickable)]));
  return { scene: owners[layers[0]?.layer ?? ''] ?? '', layers, under, within };
}
