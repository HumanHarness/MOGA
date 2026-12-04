import { listedAsNote, timeline } from '../store';
import { waiting } from './note-detail';
import { t as tr } from 'nsh/i18n';
const whereOf = (x) => x.layers && x.layers.length > 1
    ? tr('comments.at_layer', { name: x.layers.join(tr('common.list_sep')) })
    : x.layer
        ? tr('comments.at_layer', { name: x.layer })
        : x.track
            ? tr('comments.at_track', { name: x.track })
            : x.scene
                ? tr('comments.at_scene', { name: x.scene })
                : '';
export function items() {
    const tl = timeline();
    if (!tl)
        return [];
    const notes = tl.notes
        .filter((n) => !n.lost && listedAsNote(n))
        .map((n) => ({
        key: `note-${n.id}`,
        kind: 'comment',
        t: n.t,
        to: n.to,
        text: n.text,
        where: whereOf(n),
        open: waiting(n) || n.review === 'waiting',
        at: n.thread?.[n.thread.length - 1]?.at ?? n.id,
        note: n,
    }));
    const marks = tl.examples.map((e) => ({
        key: `example-${e.id}`,
        kind: e.verdict === 'good' ? 'good' : 'bad',
        // a mark on an element (a nested composition too) with no moment of its own sits where the element comes in
        t: e.from ??
            e.t ??
            (e.layer ? tl.tracks.flatMap((x) => x.parts).find((p) => p.layer === e.layer && (!e.scene || p.scene === e.scene))?.start : undefined) ??
            tl.scenes.find((s) => s.id === (e.scene ?? e.layer))?.start ??
            0,
        to: e.to,
        text: e.note,
        where: e.scope === 'composition' ? tr('scope.composition') : whereOf(e),
        open: !e.gone && e.status !== 'resolved',
        at: e.createdAt,
        example: e,
    }));
    return [...notes, ...marks];
}
/** Said about somewhere in the film's time (not the whole composition, an asset, or a reference video): where a tick goes. */
export const inTime = (it) => !it.example || !['composition', 'asset', 'reference'].includes(it.example.scope);
