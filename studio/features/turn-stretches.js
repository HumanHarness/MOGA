/** Up to this many changes, each element is a part of its own. */
export const FEW = 3;
/** A stretch played is at least this long, so a change that lands in a frame or two is still seen. */
export const MIN = 1.2;
/** Stretches closer than this play as one: a jump that short would only flicker. */
export const GAP = 0.3;
/** A part over this share of the film (a background, the composition's settings) tells nothing about where. */
export const WHOLE = 0.8;
/** Where a change shows: wherever the element is on screen on either side. The before side plays at the same clock
 * time as the after side, so a restyle shows over the element's whole stay, a move in time from the earlier entrance
 * to the later exit, an added element over its new stay and a removed one over its old. None for a change with no
 * place on the film (a translation file, an asset). */
export function stretchOf(units) {
    const places = units.flatMap((u) => [u.before, u.after]).filter((p) => !!p);
    if (!places.length)
        return null;
    return { from: Math.min(...places.map((p) => p.start)), to: Math.max(...places.map((p) => p.end)) };
}
function byScene(units) {
    const by = new Map();
    for (const u of units) {
        const k = u.kind === 'layer' || u.kind === 'scene' ? (u.scene ?? '') : '';
        by.set(k, [...(by.get(k) ?? []), u]);
    }
    return by;
}
/** The reply's changes by part of the film, in time order (parts with no place last). */
export function partsOf(units) {
    const parts = units.length <= FEW
        ? units.map((u) => ({ key: u.id, units: [u], stretch: stretchOf([u]) }))
        : [...byScene(units).entries()].map(([key, list]) => ({ key, units: list, stretch: stretchOf(list) }));
    return parts.sort((a, b) => (a.stretch?.from ?? Infinity) - (b.stretch?.from ?? Infinity));
}
/** A part that says where on the film it changed: it has a place, short of (nearly) the whole film. */
export const local = (p, length) => !!p.stretch && (length <= 0 || p.stretch.to - p.stretch.from < WHOLE * length);
/** The stretches the frames play one after another: each local part's, at least MIN long, merged where they touch or
 * lie less than GAP apart. Empty when nothing narrower than the film changed: then the whole film plays. */
export function reelOf(parts, length) {
    const spans = parts
        .filter((p) => local(p, length))
        .map((p) => ({ from: p.stretch.from, to: Math.max(p.stretch.to, p.stretch.from + MIN) }))
        .map((s) => (length > 0 ? { from: s.from, to: Math.min(s.to, length) } : s))
        .sort((a, b) => a.from - b.from);
    const reel = [];
    for (const s of spans) {
        const last = reel[reel.length - 1];
        if (last && s.from <= last.to + GAP)
            last.to = Math.max(last.to, s.to);
        else
            reel.push({ ...s });
    }
    return reel;
}
/** Where to go from t while the reel plays: null inside a stretch, else the start of the next one (round to the first). */
export function nextInReel(reel, t) {
    if (!reel.length || reel.some((s) => t >= s.from - 0.05 && t < s.to))
        return null;
    return (reel.find((s) => s.from > t) ?? reel[0]).from;
}
