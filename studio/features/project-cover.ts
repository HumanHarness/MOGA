// Picking the project's cover by hand, as Figma's Set as thumbnail: a composition in the library (its frame 40% of the
// way through), the preview's frame where the playhead is, or a picture or a video kept with the project. set_cover
// keeps the choice in moga.json and makes the cover (and sends it to the cloud project); the entry on what is the
// cover now is 恢复默认封面 instead, back to main at 40%.
import { t as tr } from 'nsh/i18n';
import type { CoverChoice } from '../../core/project-info.ts';
import { rpc, stillInProject } from '../api';
import { info, refresh, tell, tellError } from '../store';
import { here } from '../scope';
import type { MenuEntry } from '../ui/menu';
import { freshCover } from './home-cards';
import { errorWords } from './error-words';

/** Whether `what` is the cover picked now (a composition's whole, not a frame picked in the preview). */
const isCover = (what: CoverChoice) => {
  const c = info()?.cover;
  if (!c) return false;
  return 'composition' in what ? 'composition' in c && c.composition === what.composition && what.t === undefined : 'media' in c && c.media === what.media;
};

async function pick(input: CoverChoice | { clear: true }, done: string) {
  const w = here();
  const current = stillInProject(w);
  const id = info()?.id;
  try {
    const r = await rpc('set_cover', input, w);
    if (id) freshCover(id, r.cover);
    if (!current()) return;
    await w.run(refresh);
    if (!current()) return;
    w.run(() => {
      // what the menus read to offer 恢复默认封面 (info is not asked again for it)
      const now = info();
      if (now && now.id === id) {
        const { cover: _was, ...rest } = now;
        info.set('clear' in input ? rest : { ...rest, cover: input });
      }
      tell(done);
    });
  } catch (e) {
    if (current()) w.run(() => tellError(errorWords(e), e));
  }
}

/** 设为封面 on a composition or a picture or a video, or 恢复默认封面 on what is the cover now. */
export function coverEntry(what: CoverChoice, title: string, testID: string): MenuEntry {
  return isCover(what)
    ? { label: tr('cover.reset'), icon: 'rotate-ccw', onSelect: () => void pick({ clear: true }, tr('cover.reset_done')), testID: `${testID}-reset` }
    : { label: tr('cover.set'), icon: 'image', onSelect: () => void pick(what, tr('cover.done', { name: title })), testID };
}

/** 把这一帧设为封面: the composition in the preview at the playhead. */
export function frameCoverEntry(composition: string, title: string, at: number): MenuEntry {
  return {
    label: tr('cover.set_frame'),
    icon: 'image',
    onSelect: () => void pick({ composition, t: Number(at.toFixed(3)) }, tr('cover.done', { name: title })),
    testID: 'menu-set-cover-frame',
  };
}
