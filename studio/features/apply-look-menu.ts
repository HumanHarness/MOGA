// 套用外观 on a text clip's menu (apply_look, #2438): its look and its entrance given to more texts at once, the way a
// slide's transition is applied to all slides. Each caption keeps its own look until this is chosen. The scopes, each
// with how many texts it reaches: the picked texts, the rest of its track, every track of only texts (its captions), and
// its font for every text in the project, which asks first and says how many texts in how many compositions. One
// change, one undo.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { rpc, stillInProject } from '../api';
import { here } from '../scope';
import { refresh, selection, tell, tellError, timelineComposition } from '../store';
import { askFirst } from '../ui/ask';
import type { MenuEntries } from '../ui/menu';
import { deletable } from './delete-elements';
import { errorWords } from './error-words';
import { rows } from './timeline-rows';

/** What a project-wide change gives: the font, so no text is moved or resized. */
const FONT = ['font', 'fontWeight'];
type Scope = 'elements' | 'track' | 'tracks' | 'project';

async function give(from: string, scope: Scope, more: { elements?: string[]; attrs?: string[] } = {}) {
  const w = here();
  const composition = untracked(timelineComposition);
  if (!composition) return;
  const current = stillInProject(w);
  try {
    const input = { composition, from, scope, ...more };
    if (scope === 'project') {
      const dry = await rpc('apply_look', { ...input, dry: true }, w);
      if (!current()) return;
      const asked = await askFirst({
        title: tr('captions.look_project_title'),
        body: tr('captions.look_project_body', { n: dry.texts, m: dry.compositions.length }),
        action: tr('captions.look_apply'),
      });
      if (!asked) return;
    }
    const done = await rpc('apply_look', input, w);
    if (!current()) return;
    w.run(() =>
      tell(done.locked?.length ? tr('captions.look_done_locked', { n: done.changed, k: done.locked.length }) : tr('captions.look_done', { n: done.changed })),
    );
    await w.run(refresh);
  } catch (e) {
    if (current()) w.run(() => tellError(errorWords(e), e));
  }
}

/** The menu entry of a text clip on a track composition's timeline: 套用外观到, with its scopes and their counts. */
export function lookEntries(c: RowClip, w = here()): MenuEntries {
  const r = untracked(rows);
  if (r?.layout !== 'tracks' || c.type !== 'Text') return [];
  const isText = (x: RowClip) => x.type === 'Text';
  const own = r.rows.find((row) => !row.layer && row.clips.some((x) => x.element === c.element));
  const onTrack = (own?.clips ?? []).filter((x) => isText(x) && x.element !== c.element).length;
  const ofTexts = r.rows.filter((row) => !row.layer && row.clips.length > 0 && row.clips.every(isText));
  const inTracks = ofTexts.flatMap((row) => row.clips).filter((x) => x.element !== c.element).length;
  const all = r.rows.flatMap((row) => row.clips);
  const picked = new Set(deletable(untracked(selection)));
  const others = all.filter((x) => picked.has(x.element) && isText(x) && x.element !== c.element).map((x) => x.element);
  const run = (scope: Scope, more?: { elements?: string[]; attrs?: string[] }) => () => void w.run(() => give(c.element, scope, more));
  return [
    { type: 'separator' },
    {
      label: tr('captions.look_menu'),
      icon: 'swatch-book',
      testID: `menu-clip-look-${c.element}`,
      submenu: [
        others.length > 0 && {
          label: tr('captions.look_picked', { n: others.length }),
          icon: 'square-check',
          onSelect: run('elements', { elements: others }),
          testID: `menu-look-picked-${c.element}`,
        },
        {
          label: tr('captions.look_track', { n: onTrack }),
          icon: 'rows-3',
          disabled: onTrack === 0,
          onSelect: run('track'),
          testID: `menu-look-track-${c.element}`,
        },
        // every captions track: only when there is more than its own
        inTracks > onTrack && {
          label: tr('captions.look_tracks', { n: inTracks }),
          icon: 'layers',
          onSelect: run('tracks'),
          testID: `menu-look-tracks-${c.element}`,
        },
        { type: 'separator' },
        {
          label: tr('captions.look_project'),
          icon: 'type',
          onSelect: run('project', { attrs: FONT }),
          testID: `menu-look-project-${c.element}`,
        },
      ],
    },
  ];
}
