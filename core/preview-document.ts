// A stage-only copy for edits that change the structure compiled from a legacy document.
// Both the converter and the browser start from the untuned document on every move.
import { toFrames } from './core.ts';
import type { Doc, Layer, Time, TokenTree } from './types.ts';

type Tune = Record<string, Record<string, unknown>>;
export function previewDocument(base: Doc, tree: TokenTree, over?: Tune | null) {
  const tokens = over?.$token ? structuredClone(tree) : tree;
  const token = over?.$token;
  if (token && typeof token.ref === 'string') {
    const parts = token.ref.replace(/^\{|\}$/g, '').split('.');
    let node: unknown = tokens;
    for (const part of parts) node = node && typeof node === 'object' && Object.hasOwn(node, part) ? (node as TokenTree)[part] : undefined;
    if (node && typeof node === 'object' && '$value' in node) {
      node.$value = token.value;
      const t = node as TokenTree;
      t.$extensions = { ...(t.$extensions as object), 'm3e.modes': undefined, dark: token.dark };
    }
  }
  const a = over?.$timeline;
  if (!a) return { doc: base, tokens };
  const doc = structuredClone(base);
  const fps = doc.meta?.fps ?? 30;
  const frame = (v: Time = 0) => Math.round(toFrames(v, fps, doc.meta?.bpm) + 1e-9);
  const ticks = (n: number) => n + 'f';
  // a held move's `by` is from where it started as it was held (`from`, frames): a document read since, which has an
  // earlier move of it already, moves it only the rest of the way (#2457)
  const top =
    typeof a.from === 'number' && a.edit === 'move' && Array.isArray(a.elements)
      ? (doc.elements ?? []).filter((e) => (a.elements as string[]).includes(e.id))
      : [];
  const by = Number(a.by) + (top.length ? Number(a.from) - Math.min(...top.map((e) => frame(e.start))) : 0);
  const move = (el: Layer, n: number) => {
    el.start = ticks(frame(el.start) + n);
    if (el.end !== undefined) el.end = ticks(frame(el.end) + n);
  };
  const shift = (el: Layer, n: number) => {
    if (['video', 'audio', 'composition'].includes(el.type ?? ''))
      el.props = { ...el.props, in: Math.round((Number(el.props?.in ?? 0) + (n / fps) * Number(el.props?.rate ?? 1)) * 1000) / 1000 };
    if (a.edit === 'slip') return;
    for (const s of [...(el.anim ?? []), ...(el.motion ?? []), ...(el.path ?? [])]) s.at = ticks(frame(s.at) - n);
    if (el.typing) el.typing.at = ticks(frame(el.typing.at) - n);
  };
  const window = a.edit === 'window';
  if (window && a.sound) {
    const sound = doc.meta?.sounds?.find((s) => s.id === a.element);
    if (sound) {
      sound.at = Number(a.start) / fps;
      sound.dur = (Number(a.end) - Number(a.start)) / fps;
    }
  }
  const visit = (list: Layer[], length: number) => {
    const original = list.slice();
    for (const el of original) {
      const start = frame(el.start),
        end = el.end === undefined ? length : frame(el.end);
      if (el.elements) visit(el.elements, end - start);
      if (a.edit === 'media' && el.id === a.element) {
        if (typeof a.start === 'number') el.start = a.start;
        if (typeof a.end === 'number') el.end = a.end;
        if (a.props && typeof a.props === 'object') el.props = { ...el.props, ...a.props };
      }
      if (window && !a.sound && el.id === a.element) {
        if (a.sequence) {
          el.dur = ticks(Number(a.end) - Number(a.start));
          if (el.attach && a.attach !== undefined && a.field !== 'end') el.attach.at = ticks(Number(a.attach));
        } else {
          if (a.field !== 'end') el.start = ticks(Number(a.start));
          if (a.field !== 'start') el.end = ticks(Number(a.end));
        }
      }
      if (!Array.isArray(a.elements) || !a.elements.includes(el.id) || !Number.isSafeInteger(by)) continue;
      if (a.edit === 'slip') shift(el, by);
      if (a.edit === 'move') {
        move(el, by);
        if (typeof a.track === 'string') el.track = a.track;
        const row = list.findIndex((e) => e.id === a.row);
        if (row >= 0) {
          list.splice(list.indexOf(el), 1);
          list.splice(row, 0, el);
        }
      }
      if (a.edit === 'trim') {
        if (a.edge === 'head') shift(el, by);
        if (a.edge === 'tail') el.end = ticks(end + by);
        else if (a.ripple) el.end = ticks(end - by);
        else el.start = ticks(start + by);
      }
      if (a.ripple || a.insert) {
        const at = a.insert ? start + by : a.edge === 'head' ? start : end;
        const delta = a.insert ? end - start : a.edge === 'head' ? -by : by;
        for (const other of original) {
          if (other === el || (other.track !== el.track && (!other.track || doc.tracks?.find((t) => t.id === other.track)?.sync === false))) continue;
          const from = frame(other.start);
          if (from >= at) move(other, delta);
          else if (a.insert && (other.end === undefined ? length : frame(other.end)) > at) {
            const tail = structuredClone(other);
            while (list.some((e) => e.id === tail.id)) tail.id += '-tail';
            shift(tail, at - from);
            tail.start = ticks(at);
            move(tail, delta);
            other.end = ticks(at);
            list.push(tail);
          }
        }
      }
    }
  };
  visit(doc.elements ?? [], frame(doc.meta?.duration));
  return { doc, tokens };
}
