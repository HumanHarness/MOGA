// Which of the stage's elements the browser paints over which, so what the host draws over them (a box, a name) stacks
// as they do. Part of the stage (DP2): runtime/host.ts orders its boxes with it.
/** Whether an element makes a stacking context of its own: its children are painted in it, as a block, at its z-index. */
function stacks(e: HTMLElement, cs: CSSStyleDeclaration) {
  return (
    (cs.position !== 'static' && cs.zIndex !== 'auto') ||
    Number(cs.opacity) < 1 ||
    cs.transform !== 'none' ||
    cs.filter !== 'none' ||
    cs.clipPath !== 'none' ||
    cs.mixBlendMode !== 'normal' ||
    cs.isolation === 'isolate' ||
    e.id === 'stage'
  );
}
/** From the stage down to `e`: each element that orders `e` among its neighbours (its stacking contexts, then `e`). */
function stackPath(e: HTMLElement) {
  const out: HTMLElement[] = [e];
  for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (stacks(n, getComputedStyle(n))) out.unshift(n);
  return out;
}
const zOf = (e: HTMLElement) => parseInt(getComputedStyle(e).zIndex) || 0;
/**
 * Which of two elements the stage paints over the other, as the browser stacks them: below the stacking context they
 * share, the one whose context (or itself) has the higher z-index (in a depth space, the nearer: runtime/depth.ts),
 * else the one later in the page. Negative: `a` is behind.
 */
function paintOrder(a: HTMLElement, b: HTMLElement) {
  const pa = stackPath(a),
    pb = stackPath(b);
  let i = 0;
  while (i < pa.length - 1 && i < pb.length - 1 && pa[i] === pb[i]) i++;
  const x = pa[i]!,
    y = pb[i]!;
  if (x !== y) {
    const d = zOf(x) - zOf(y);
    if (d) return d;
  }
  if (a.contains(b)) return -1;
  if (b.contains(a)) return 1;
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}
/** Elements with something attached, back to front, so what is drawn over them for each (a box, its name) stacks as they do. */
export function backToFront<T>(items: T[], el: (x: T) => HTMLElement) {
  return items.sort((p, q) => paintOrder(el(p), el(q)));
}
