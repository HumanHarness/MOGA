// PROTOTYPE (throwaway): which way @ in the feedback card works, kept on this computer (moga.proto-mention):
// now: today's list; A: the search palette in a pick mode; B: in place, with pictures; C: beside the frame, outlining it.
import { signal, Storage } from 'nsh';

export type Variant = 'now' | 'A' | 'B' | 'C';
export const VARIANTS: { v: Variant; name: string }[] = [
  { v: 'now', name: '现在：文字列表' },
  { v: 'A', name: 'A 全局搜索多选' },
  { v: 'B', name: 'B 就地带图多选' },
  { v: 'C', name: 'C 对照画面多选' },
];
export const protoVariant = signal<Variant>('A');
void Storage.getItem('moga.proto-mention').then((v) => VARIANTS.some((x) => x.v === v) && protoVariant.set(v as Variant));
export function setVariant(v: Variant) {
  protoVariant.set(v);
  void Storage.setItem('moga.proto-mention', v);
}
