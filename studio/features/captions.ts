// 生成字幕 on a clip's and a track's menu (add_captions, docs/decisions/media.md#captions): what the clips still say
// put on a track of its own as texts. A recording not written down yet is transcribed first, followed in the library
// like any other, and the captions are made when the last is done. With captions on the timeline already, they are made
// again in their place, in the look given to them, once the person agrees to lose what they typed over.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { rpc, stillInProject } from '../api';
import { isOpen, openSide } from '../panels';
import { here } from '../scope';
import { refresh, selection, tell, tellError, timelineComposition } from '../store';
import { askFirst } from '../ui/ask';
import type { MenuEntries } from '../ui/menu';
import { deletable } from './delete-elements';
import { errorWords } from './error-words';
import { rows } from './timeline-rows';
import { written } from './transcribe';

const heard = (c: RowClip) => !!c.sound && !c.muted && !c.off;
/** The video or sound files clips play, by path. */
const filesOf = (clips: RowClip[]) => [...new Set(clips.flatMap((c) => (c.wave?.src ?? c.src)?.replace(/^\//, '') ?? []))];

async function caption(clips: RowClip[], of: { elements: string[] } | { from: string }) {
  const w = here();
  const composition = untracked(timelineComposition);
  if (!composition) return;
  const current = stillInProject(w);
  // a track whose captions were nested holds no texts to make again
  const old = untracked(rows)?.rows.find((r) => !r.layer && /^captions(-\d+)?$/.test(r.id) && r.clips.some((c) => c.type === 'Text'));
  if (old && !(await askFirst({ title: tr('captions.again_title'), body: tr('captions.again_body'), action: tr('captions.again') }))) return;
  try {
    const ready = await w.run(() =>
      written(filesOf(clips), () => tell(tr('captions.waiting'), isOpen('assets') ? undefined : { label: tr('common.go_see'), run: () => openSide('assets') })),
    );
    // one that failed or was stopped says so in the library
    if (!ready || !current()) return;
    const made = await rpc('add_captions', { composition, ...of, ...(old ? { into: old.id } : {}) }, w);
    if (!current()) return;
    w.run(() => tell(tr('captions.made', { n: made.tracks.reduce((n, t) => n + t.lines, 0) })));
    await w.run(refresh);
  } catch (e) {
    if (current()) w.run(() => tellError(errorWords(e), e));
  }
}

/** A clip's entry: its own words, or those of every picked clip when it is one of them. */
export function clipCaptions(c: RowClip, w = here()): MenuEntries {
  if (untracked(rows)?.layout !== 'tracks' || !heard(c)) return [];
  const picked = new Set(deletable(untracked(selection)));
  const all = (untracked(rows)?.rows ?? []).flatMap((r) => r.clips);
  const clips = picked.has(c.element) ? all.filter((x) => picked.has(x.element) && heard(x)) : [c];
  return [
    {
      label: clips.length > 1 ? tr('captions.menu_n', { n: clips.length }) : tr('captions.menu'),
      icon: 'captions',
      onSelect: () => void w.run(() => caption(clips, { elements: clips.map((x) => x.element) })),
      testID: `menu-clip-captions-${c.element}`,
    },
  ];
}

/** A track's entry: everything said on it. */
export function trackCaptions(r: TimelineRow, w = here()): MenuEntries {
  const clips = r.clips.filter(heard);
  if (!clips.length || r.muted || r.off) return [];
  return [
    {
      label: tr('captions.menu_track'),
      icon: 'captions',
      onSelect: () => void w.run(() => caption(clips, { from: r.id })),
      testID: `menu-timeline-captions-${r.id}`,
    },
  ];
}
