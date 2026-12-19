// 预合成 on the preview's right-click menu, the element list's, and a clip's and a track's on the timeline: the picked elements of the composition in front move
// into a new composition of their own, and a composition element showing it takes their place (the nest_elements
// operation, one change, undone by the undo key). The new composition is named after the first
// of them; the snack bar's 打开 opens it. Only elements of the composition itself, not inside a group of it.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here } from '../scope';
import { composition, info, loadProject, openComposition, refresh, selection, tell, tellError } from '../store';
import { picksOf } from './feedback';
import { clearHover } from './element-hover';
import { errorWords } from './error-words';

/** The element ids 预合成 would move: the picked elements, when every one is the composition's own. */
export function precomposable(): string[] {
  const picks = picksOf(selection());
  if (!picks.length || picks.some((p) => p.scene)) return [];
  return [...new Set(picks.map((p) => p.layer))];
}

/** A name for the new composition: the first element's, made a composition name, numbered when it is taken. */
export function precomposeName(first: string, taken: string[]) {
  const base =
    first
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^[-_]+|-+$/g, '')
      .slice(0, 48) || 'precomp';
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

/** Moves what is picked into a new composition and lets the pick go. */
export const precomposePicked = () => precompose(untracked(composition), untracked(precomposable));

/** Moves elements of a composition (or a track's clips, the track named) into a new one and lets the pick go. */
export async function precompose(from: string | null | undefined, ids: string[]) {
  if (!from || !ids.length) return;
  const name = precomposeName(
    ids[0]!.split('/').pop()!,
    (untracked(info)?.compositions ?? []).map((c) => c.name),
  );
  const w = here();
  try {
    await rpc('nest_elements', { composition: from, elements: ids, name }, w);
  } catch (e) {
    return w.run(() => tellError(errorWords(e), e));
  }
  w.run(() => {
    clearHover();
    selection.set(null);
    tell(tr('menu.preview.precomposed', { name }), {
      label: tr('menu.preview.open'),
      run: () => openComposition(name),
    });
  });
  await w.run(refresh);
  await w.run(loadProject);
}
