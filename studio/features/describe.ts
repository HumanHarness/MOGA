// Words for what is pointed at, shared by the chat and the library.
import type { Example, Note, Quote, Region } from '../api';
import { fmt } from '../store';

export const SCOPE: Record<Example['scope'], string> = {
  composition: '整段',
  range: '片段',
  frame: '画面',
  scene: '场景',
  track: '轨道',
  layer: '图层',
  asset: '素材',
  reference: '参考',
};
export const regionText = (r: Region) => `${Math.round(r.w)}×${Math.round(r.h)} @ ${Math.round(r.x)},${Math.round(r.y)}`;

export function where(e: Example): string {
  switch (e.scope) {
    case 'composition':
      return e.composition ?? '';
    case 'range':
      return `${e.from?.toFixed(2)}–${e.to?.toFixed(2)} s`;
    case 'frame':
      return `${fmt(e.t ?? 0)}${e.layers?.length ? ' · ' + e.layers.join('、') : ''}`;
    case 'scene':
      return e.scene ?? '';
    case 'track':
      return e.track ?? '';
    case 'layer':
      return `${e.scene}/${e.layer}`;
    case 'asset':
      return e.asset ?? '';
    case 'reference':
      return e.address ?? e.reference ?? '';
  }
}

export function quoteLabel(q: Quote, examples: Example[], notes: Note[] = []): string {
  if (q.kind === 'moment')
    return `${q.composition} · ${fmt(q.t)}${q.to !== undefined ? ' – ' + q.to.toFixed(2) + ' s' : ''}${q.region ? ' · 圈选' : ''}${q.layers?.length ? ' · ' + q.layers.join('、') : ''}`;
  if (q.kind === 'example') {
    const e = examples.find((x) => x.id === q.id);
    return e ? `${e.verdict === 'good' ? '正例' : '反例'} · ${e.note}` : `例子 ${q.id}`;
  }
  if (q.kind === 'note') {
    const n = notes.find((x) => x.id === q.id);
    return n ? `批注 · ${fmt(n.t)} · ${n.text}` : `批注 ${q.id}`;
  }
  return q.excerpt ? `“${q.excerpt.slice(0, 40)}”` : '引用的消息';
}
