// Words for what is pointed at, shared by the chat and the library.
import type { Example, Note, Quote, Region } from '../api';
import { fmt } from '../store';
import { t as tr } from 'nsh/i18n';

export const SCOPE = (s: Example['scope']) => tr(`scope.${s}`);
export const regionText = (r: Region) => `${Math.round(r.w)}×${Math.round(r.h)} @ ${Math.round(r.x)},${Math.round(r.y)}`;
/** A circled region: its place, then what it holds: the elements it picks, or the code layers it lies on. */
export const circledText = (r: Region, layers: string[] = [], codeLayers: string[] = []) =>
  [`${tr('pick.circle')} ${regionText(r)}`, (layers.length ? layers : codeLayers).join(tr('common.list_sep'))].filter(Boolean).join(' · ');

export function where(e: Example): string {
  switch (e.scope) {
    case 'composition':
      return e.composition ?? '';
    case 'range':
      return `${e.from?.toFixed(2)}–${e.to?.toFixed(2)} s`;
    case 'frame':
      return `${fmt(e.t ?? 0)}${e.layers?.length ? ' · ' + e.layers.join(tr('common.list_sep')) : ''}`;
    case 'scene':
      return e.scene ?? '';
    case 'track':
      return e.track ?? '';
    case 'layer':
      // a layer kept from the composition's own layers has no scene
      return [e.scene, e.layer].filter(Boolean).join('/');
    case 'asset':
      return e.asset ?? '';
    case 'reference':
      return e.address ?? e.reference ?? '';
  }
}

export function quoteLabel(q: Quote, examples: Example[], notes: Note[] = []): string {
  if (q.kind === 'moment')
    return `${q.composition} · ${fmt(q.t)}${q.to !== undefined ? ' – ' + q.to.toFixed(2) + ' s' : ''}${q.region ? ` · ${tr('pick.circle')}` : ''}${q.nodes?.length ? ' · ' + q.nodes.map((n) => n.replace(/\/(?=[^/]*$)/, ' › ')).join(tr('common.list_sep')) : q.layers?.length ? ' · ' + q.layers.join(tr('common.list_sep')) : ''}${q.keys?.length ? ' · ' + q.keys.map((k) => k.value).join(tr('common.list_sep')) : ''}`;
  if (q.kind === 'example') {
    const e = examples.find((x) => x.id === q.id);
    return e ? `${e.verdict === 'good' ? tr('common.good_example') : tr('common.bad_example')} · ${e.note}` : tr('quote.example', { id: q.id });
  }
  if (q.kind === 'note') {
    const n = notes.find((x) => x.id === q.id);
    return n ? `${tr('common.comment')} · ${fmt(n.t)} · ${n.text}` : tr('quote.note', { id: q.id });
  }
  return q.excerpt ? tr('quote.excerpt', { text: q.excerpt.slice(0, 40) }) : tr('quote.message');
}
