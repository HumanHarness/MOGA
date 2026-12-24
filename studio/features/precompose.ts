// 预合成 on the preview's right-click menu and the element list's: the picked elements of the composition in front move
// into a new composition of their own, and a composition element showing it takes their place (the nest_elements
// operation, one change, undone by the undo key). The new composition is named after the first
// of them; the snack bar's 打开 opens it. Only elements of the composition itself, not inside a group of it. On a track
// composition's timeline the same operation is 嵌套为轨道合成 (issue 2210, nestClips): the picked clips, from one track
// or several, move into a new track composition, and one clip of it takes their place.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here } from '../scope';
import { composition, info, loadProject, refresh, selection, tell, tellError, timelineComposition } from '../store';
import { picksOf } from './feedback';
import { clearHover } from './element-hover';
import { errorWords } from './error-words';
import { openComposition } from './open-composition';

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
export async function precomposePicked() {
  const from = untracked(composition);
  const ids = untracked(precomposable);
  if (!from || !ids.length) return;
  const name = precomposeName(
    ids[0]!,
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

/** The clips 嵌套为轨道合成 moves for a press on `clip`: the picked ones when it is among them, else it alone. */
export function nestable(clip: string): string[] {
  const picked = [...new Set(picksOf(untracked(selection)).map((p) => p.layer))];
  return picked.includes(clip) ? picked : [clip];
}

/** Moves clips of the track composition in front into a new track composition, one clip of it in their place, picks
 * that clip, and offers to open it. */
export async function nestClips(ids: string[], w = here()) {
  const from = untracked(timelineComposition);
  if (!from || !ids.length) return;
  // named after the first clip, by its id (a clip is <track>/<clip>)
  const name = precomposeName(
    ids[0]!.split('/').at(-1)!,
    (untracked(info)?.compositions ?? []).map((c) => c.name),
  );
  try {
    await rpc('nest_elements', { composition: from, elements: ids, name }, w);
  } catch (e) {
    return w.run(() => tellError(errorWords(e), e));
  }
  w.run(() => {
    clearHover();
    selection.set(null);
    tell(tr('timeline.clip_nested', { name }), {
      label: tr('menu.preview.open'),
      run: () => openComposition(name),
    });
  });
  await w.run(refresh);
  await w.run(loadProject);
}
