// Row 9 of the audit (docs/decisions/render-graph.md): assets and templates placed in a composition. An element that
// uses an asset draws the asset's props, keyframes and motion under its own; the monkey puts an asset again
// (put_asset), saves its file by hand, switches which asset an element uses, places a new one, deletes one nothing
// shows, imports a composition or an asset from a bundle (import_item), and puts a clip template in (use_template).
import type { Layer } from '../../core/types.ts';
import { flat, free, freeId, OUTSIDE, patch, pick, type Operation, type Scope } from './catalogue.ts';
import { ASSETS } from './fixture.ts';

/** The template the project starts with: a second of `child`, promoted from a good example (test/monkey/project.ts). */
export const TEMPLATE = 'clip';
/** Assets an element of this kind can use instead. */
const alike = (s: Scope, kind: string, but?: string) => Object.keys(s.assets).filter((n) => s.assets[n] === kind && n !== but);
/** The assets no composition shows, which delete_asset takes. */
const unused = (s: Scope) => {
  const used = new Set(Object.values(s.docs).flatMap((d) => flat(d.elements as Layer[]).flatMap((e) => (e.use ? [e.use] : []))));
  return Object.keys(s.assets).filter((n) => !used.has(n));
};
/** An asset's versions: the fixture's own, or, for a copy import_item made (badge-2), its original's. */
const versionsOf = (name: string) => ASSETS[name.replace(/-\d+$/, '')] ?? [];

export const ASSET: Operation[] = [
  {
    category: 'asset',
    name: 'asset-put',
    enabled: () => true,
    // The whole asset again, as one of its versions (one gone is made again).
    make: (_, __, r) => {
      const name = pick(r, Object.keys(ASSETS));
      return { op: 'put_asset', input: { name, asset: pick(r, ASSETS[name]!) } };
    },
  },
  {
    category: 'asset',
    name: 'asset-hand',
    enabled: (s) => Object.keys(s.assets).some((n) => versionsOf(n).length),
    // Its file saved again by hand, as another version of the same kind.
    make: (s, _, r) => {
      const name = pick(
        r,
        Object.keys(s.assets).filter((n) => versionsOf(n).length),
      );
      const v = pick(
        r,
        versionsOf(name).filter((x) => x.type === s.assets[name]),
      );
      return { op: OUTSIDE, input: { write: `assets/${name}.json`, data: Buffer.from(JSON.stringify(v, null, 2)).toString('base64') } };
    },
  },
  {
    category: 'asset',
    name: 'asset-use',
    on: ['shape', 'text', 'image'],
    enabled: (s, e) => !!e?.use && alike(s, String(e.type), e.use).length > 0,
    // Which asset the element draws: another of its kind.
    make: (s, e, r) => patch(s, [{ op: 'add', path: `/elements/${e!.id}/use`, value: pick(r, alike(s, String(e!.type), e!.use)) }]),
  },
  {
    category: 'asset',
    name: 'asset-place',
    enabled: (s) => s.doc.elements!.length < 20 && Object.keys(s.assets).length > 0,
    // A new element that uses an asset, at a place of its own (and from a time, sometimes).
    make: (s, _, r) => {
      const use = pick(r, Object.keys(s.assets));
      const value = {
        id: freeId(s.doc, ['u1', 'u2', 'u3']),
        type: s.assets[use],
        use,
        ...(r() < 0.3 ? { start: 0.5 } : {}),
        // a part of a composition that is a sequence itself (separate_compositions makes one) lasts a while
        ...((s.doc as { sequence?: unknown }).sequence ? { dur: 0.5 } : {}),
        props: { x: pick(r, [16, 48, 80]), y: pick(r, [16, 40, 56]) },
      };
      return patch(s, [{ op: 'add', path: '/elements/-', value }]);
    },
  },
  {
    category: 'asset',
    name: 'asset-delete',
    enabled: (s) => unused(s).length > 0,
    // An asset no composition shows (one that is shown is refused).
    make: (s, _, r) => ({ op: 'delete_asset', input: { name: pick(r, unused(s)) } }),
  },
  {
    category: 'asset',
    name: 'import',
    enabled: (s) => Object.keys(s.assets).length < 6 || free(s).length > 0,
    // A composition from its bundle under a free name, or an asset (shared when the same, else a copy beside it).
    make: (s, _, r) =>
      free(s).length && (Object.keys(s.assets).length >= 6 || r() < 0.5)
        ? { op: 'import_item', input: { bundle: s.bundles.composition, as: pick(r, free(s)) } }
        : { op: 'import_item', input: { bundle: s.bundles.asset } },
  },
  {
    category: 'asset',
    name: 'template',
    enabled: (s) => s.doc.elements!.length < 20,
    // A clip template put in at a time: its nested compositions come in there, and what starts later moves back.
    make: (s, _, r) => ({ op: 'use_template', input: { template: TEMPLATE, composition: s.name, at: pick(r, [0, 0.5, 1]) } }),
  },
];
