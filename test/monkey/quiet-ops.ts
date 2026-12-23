// Row 13 of the audit (docs/decisions/render-graph.md): edits that must not change a frame. Notes and their threads,
// judged examples and picked variants, colour labels, what a media file is, library folders, translations into a
// language the film is not drawn in, conversations, linked codebases, taste rules, documents, kept sites nothing
// uses, and clean. Each is `silent`: test/monkey.test.ts holds the film's keys after it to the keys before. A kept
// site let go is not: its colours leave the tokens, and a frame's key holds every token.
import { fileURLToPath } from 'node:url';
import { LABELS } from '../../core/labels.ts';
import { flat, OUTSIDE, pick, type Operation, type Scope } from './catalogue.ts';
import { SITES, siteOf } from './fixture.ts';

const COMPOSITIONS = (s: Scope) => Object.keys(s.docs);
/** The media set_media_info describes: pictures, videos and sounds (not colour looks or scripts). */
/** The media files that can say what they are: pictures, video and sound under media/ (a linked video is no file of the
 * Marketplace's, so it says nothing). */
const described = (s: Scope) => Object.keys(s.table).filter((id) => s.table[id]!.path.startsWith('media/') && !/\.(cube|js)$/.test(s.table[id]!.path));
const ITEMS = (s: Scope) => [
  ...COMPOSITIONS(s).map((name) => ({ kind: 'composition', name })),
  ...Object.keys(s.assets).map((name) => ({ kind: 'asset', name })),
  ...s.library.examples.map((name) => ({ kind: 'example', name })),
];

export const QUIET: Operation[] = [
  {
    category: 'quiet',
    name: 'note',
    silent: true,
    enabled: () => true,
    // a note at a moment or on a stretch of a composition, maybe on an element, or on an asset
    make: (s, _, r) => {
      const t = Math.round(r() * 20) / 10;
      if (r() < 0.2) return { op: 'note', input: { on: `asset:${pick(r, Object.keys(s.assets))}`, t: 0, text: 'on the asset' } };
      const els = (s.doc.elements ?? []).map((e) => e.id);
      return {
        op: pick(r, ['add_note', 'note']),
        input: {
          composition: s.name,
          t,
          ...(r() < 0.4 ? { to: t + 0.5 } : {}),
          ...(els.length && r() < 0.5 ? { element: pick(r, els) } : {}),
          ...(r() < 0.3 ? { verdict: pick(r, ['good', 'bad']) } : {}),
          text: 'too fast',
        },
      };
    },
  },
  {
    category: 'quiet',
    name: 'thread',
    silent: true,
    enabled: (s) => s.library.notes.length > 0,
    // a note's thread goes on: a reply, more text, a fix said, the person's verdict on it, handled or open again
    make: (s, _, r) => {
      const n = pick(r, s.library.notes);
      const at = n.composition ? { composition: n.composition } : n.on ? { on: n.on } : {};
      return pick(r, [
        { op: 'tag_note', input: { ...at, id: n.id, tag: 'Rhythm', remove: r() < 0.5 } },
        { op: 'reply_note', input: { ...at, id: n.id, text: 'agreed' } },
        { op: 'note', input: { ...at, id: n.id, text: 'and more' } },
        { op: 'resolve_note', input: { ...at, id: n.id, resolution: 'slowed it' } },
        { op: 'review_note', input: { ...at, id: n.id, verdict: pick(r, ['accepted', 'not_fixed']), text: 'looked' } },
        { op: 'set_note_status', input: { ...at, id: n.id, status: pick(r, ['open', 'resolved']) } },
      ]);
    },
    // a note on a composition since deleted, or a fix with no change to name yet
    refused: /not found|no composition|no note|nothing to review|no change/,
  },
  {
    category: 'quiet',
    name: 'example',
    silent: true,
    enabled: () => true,
    // a judgement kept as an example (no still or clip is rendered), or one taken away
    make: (s, _, r) => {
      if (s.library.examples.length && r() < 0.4) return { op: 'remove_example', input: { id: pick(r, s.library.examples) } };
      const scope = pick(r, ['composition', 'range', 'element'] as const);
      const els = (s.doc.elements ?? []).map((e) => e.id);
      return {
        op: 'mark_example',
        input: {
          verdict: pick(r, ['good', 'bad']),
          scope: scope === 'element' && !els.length ? 'composition' : scope,
          composition: s.name,
          ...(scope === 'range' ? { from: 0, to: 1 } : {}),
          ...(scope === 'element' && els.length ? { element: pick(r, els) } : {}),
          note: 'judged',
          still: false,
          clip: false,
        },
      };
    },
  },
  {
    category: 'quiet',
    name: 'label',
    silent: true,
    enabled: () => true,
    // a composition's colour label and icon, written into its file, or an inline group's
    make: (s, _, r) => {
      const groups = flat(s.doc.elements ?? []).filter((e) => Array.isArray(e.elements));
      return {
        op: 'set_label',
        input: {
          composition: s.name,
          ...(groups.length && r() < 0.4 ? { element: pick(r, groups).id } : {}),
          label: r() < 0.2 ? null : pick(r, LABELS),
          ...(r() < 0.5 ? { icon: pick(r, ['star', 'zap', null]) } : {}),
        },
      };
    },
  },
  {
    category: 'quiet',
    name: 'media-info',
    silent: true,
    enabled: (s) => described(s).length > 0,
    // what a media file is, for the Marketplace: written into the media table beside where it is
    make: (s, _, r) => {
      const id = pick(r, described(s));
      const use = /\.(png|jpe?g|webp)$/.test(s.table[id]!.path) ? pick(r, ['photo', 'texture']) : pick(r, ['footage', 'overlay']);
      return { op: 'set_media_info', input: { media: `media:${id}`, use: r() < 0.3 ? null : use, credit: r() < 0.5 ? { name: 'someone' } : null } };
    },
  },
  {
    category: 'quiet',
    name: 'folder',
    silent: true,
    enabled: () => true,
    // the library filed in folders: made, filled, renamed, taken away
    make: (s, _, r) => {
      const folders = s.library.folders;
      const items = ITEMS(s);
      const some = () => [pick(r, items), ...(r() < 0.4 ? [pick(r, items)] : [])];
      if (!folders.length || r() < 0.25) return { op: 'make_folder', input: { folder: pick(r, ['片头', '片头/卡片', 'b', 'b/c']) } };
      return pick(r, [
        { op: 'move_to_folder', input: { folder: r() < 0.2 ? '' : pick(r, folders), items: some() } },
        { op: 'folder', input: { folder: pick(r, folders), items: some() } },
        { op: 'rename_folder', input: { folder: pick(r, folders), to: pick(r, ['开场', 'd', 'b/e']) } },
        { op: 'remove_folder', input: { folder: pick(r, folders) } },
      ]);
    },
    // renamed onto a folder there, or into itself
    refused: /already|inside itself|into itself|cannot rename/,
  },
  {
    category: 'quiet',
    name: 'strings',
    silent: true,
    enabled: (s) => s.library.texts.length > 0,
    // French for a text the film shows (the film is drawn in its own language; test/monkey.test.ts checks French too)
    make: (s, _, r) => {
      const text = pick(r, [...s.library.texts, ...s.library.strings]);
      return { op: 'put_strings', input: { lang: 'fr', strings: { [text]: r() < 0.2 ? null : pick(r, ['Bonjour', 'Salut le monde', 'Allez']) } } };
    },
  },
  {
    category: 'quiet',
    name: 'chat',
    silent: true,
    enabled: () => true,
    // a conversation started, renamed or deleted (no message sent: that runs an agent)
    make: (s, _, r) => {
      if (!s.library.chats.length || r() < 0.4) return { op: 'new_chat', input: { title: 'about the film', composition: s.name } };
      const id = pick(r, s.library.chats);
      return r() < 0.5 ? { op: 'rename_chat', input: { id, title: 'renamed' } } : { op: 'delete_chat', input: { id } };
    },
  },
  {
    category: 'quiet',
    name: 'codebase',
    silent: true,
    enabled: () => true,
    // the product's own source linked where it is (a folder with no design tokens), sent from a browser (again: the copy
    // before it is replaced; another product of that name is another codebase), or unlinked
    make: (s, _, r) => {
      if (s.library.codebases.length && r() < 0.5) return { op: 'unlink_codebase', input: { name: pick(r, s.library.codebases) } };
      if (r() < 0.5) return { op: 'link_codebase', input: { path: CODEBASE, name: 'design' } };
      const [dir, data] = [pick(r, ['src', 'app']), Buffer.from(`export const n = ${Math.floor(r() * 9)};`).toString('base64')];
      return { op: 'link_codebase', input: { name: 'web', files: [`${dir}/Card.tsx`, `${dir}/theme.ts`].map((path) => ({ path, data })) } };
    },
  },
  {
    category: 'quiet',
    name: 'rule',
    silent: true,
    enabled: () => true,
    // a taste rule written into TASTE.md, whose motion presets and colours the film reads
    make: (_, __, r) => ({
      op: 'accept_rule',
      input: {
        rule: {
          id: pick(r, ['calm-cards', 'quiet-type']),
          feature: 'color.chroma',
          max: pick(r, [0.05, 0.2]),
          where: { type: 'rect' },
          severity: 'warn',
          because: 'calm',
        },
      },
    }),
  },
  {
    category: 'quiet',
    name: 'document',
    silent: true,
    enabled: () => true,
    // a document brought in, or let go
    make: (s, _, r) =>
      s.library.documents.length && r() < 0.5
        ? { op: 'delete_document', input: { name: pick(r, s.library.documents) } }
        : { op: 'import_file', input: { name: 'brief.md', data: Buffer.from('# Brief\nSay it calmly.\n').toString('base64') } },
  },
  {
    category: 'quiet',
    name: 'clean',
    silent: true,
    enabled: () => true,
    make: () => ({ op: 'clean', input: {} }),
  },
  {
    category: 'token',
    name: 'site',
    enabled: (s) => s.library.sites.length > 0,
    // a kept site taken away by hand: its colours leave the tokens, so a frame's key changes (a key holds every
    // token), and the film's colours that name it are no longer there
    make: (s, _, r) => ({ op: OUTSIDE, input: { from: `sites/${pick(r, s.library.sites)}/site.json`, to: null } }),
  },
  {
    category: 'token',
    name: 'site-again',
    enabled: () => true,
    // a kept site put back, or its colours changed, as a sync or a copy from another project brings it
    make: (_, __, r) => {
      const name = pick(r, Object.keys(SITES));
      const site = siteOf(name, pick(r, ['#c62828', '#1565c0', '#2e7d32']));
      return { op: OUTSIDE, input: { write: `sites/${name}/site.json`, data: Buffer.from(JSON.stringify(site)).toString('base64') } };
    },
  },
];

/** A folder of this repository with no design tokens or components, linked as the product's codebase. */
export const CODEBASE = fileURLToPath(new URL('../../design', import.meta.url));
