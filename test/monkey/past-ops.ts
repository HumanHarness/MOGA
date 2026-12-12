// Row 11 of the audit (docs/decisions/render-graph.md): history beyond undo and redo. The project goes back to a
// version (restore, or just before one, or one element of it), takes back one change while keeping the later ones
// (revert), keeps or takes back an element of a change (review_change), and goes on changing a detail of one
// (edit_change). Each writes the files as one commit of its own; test/monkey.test.ts holds a restore to the files the
// project had at that version.
import type { Layer } from '../../core/types.ts';
import { flat, pick, type Operation, type Scope } from './catalogue.ts';

/** What a history step refuses to write (ops/history-check.ts): a document that no longer compiles (an element as it
 * was then, in a group that became a sequence since, has no dur), or one with two elements of one id (an element put
 * back in its group while its id stands elsewhere now). */
const BROKEN = /give it dur|is not a part of the sequence|two elements have the id/;

/** An element of a recent change that changed fields (what review_change and edit_change take). */
const units = (s: Scope) => s.past.flatMap((c) => c.units.filter((u) => u.fields.length).map((u) => ({ commit: c.id, ...u })));
/** Of those, the ones still there to go on changing (edit_change writes into the element as it is now). */
const there = (s: Scope) =>
  units(s).filter((u) =>
    u.composition ? !!s.docs[u.composition] && (!u.layer || flat((s.docs[u.composition].elements ?? []) as Layer[]).some((e) => e.id === u.layer)) : true,
  );
/** Of those, the ones whose element a restore of it can go back to (an element of a composition). */
const layers = (s: Scope) => units(s).filter((u) => u.composition && u.layer);

export const PAST: Operation[] = [
  {
    category: 'past',
    name: 'restore',
    enabled: (s) => s.past.length > 0,
    // The files as they were at a version since the project was made (or just before it).
    make: (s, _, r) => ({ op: 'restore', input: { commit: pick(r, s.past).id, ...(r() < 0.3 ? { before: true } : {}) } }),
  },
  {
    category: 'past',
    name: 'restore-element',
    enabled: (s) => layers(s).length > 0,
    // One element as it was at a version, the rest of the project as it is now.
    make: (s, _, r) => {
      const u = pick(r, layers(s));
      return { op: 'restore', input: { commit: u.commit, composition: u.composition, element: u.layer, ...(r() < 0.5 ? { before: true } : {}) } };
    },
    refused: BROKEN,
  },
  {
    category: 'past',
    name: 'revert',
    enabled: (s) => s.past.length > 0,
    // One change taken back, the later ones kept (nothing written when a field it touched changed again since).
    make: (s, _, r) => ({ op: 'revert', input: { commit: pick(r, s.past).id } }),
    refused: new RegExp(`^cannot take back .* cleanly; nothing was changed:\\n.|${BROKEN.source}`, 's'),
  },
  {
    category: 'past',
    name: 'review',
    enabled: (s) => units(s).length > 0,
    // An element of a change kept, or taken back (a field changed again since is left as it is, or written back too).
    make: (s, _, r) => {
      const u = pick(r, units(s));
      const decision = pick(r, ['accept', 'rollback'] as const);
      return { op: 'review_change', input: { commit: u.commit, units: [u.id], decision, ...(decision === 'rollback' && r() < 0.3 ? { force: true } : {}) } };
    },
    refused: BROKEN,
  },
  {
    category: 'past',
    name: 'edit-change',
    enabled: (s) => there(s).some((u) => u.fields.some((f) => f.before !== undefined && f.path !== '/')),
    // A detail of a change set back to what it was before it, in the files as they are now.
    make: (s, _, r) => {
      const u = pick(
        r,
        there(s).filter((x) => x.fields.some((f) => f.before !== undefined && f.path !== '/')),
      );
      const f = pick(
        r,
        u.fields.filter((x) => x.before !== undefined && x.path !== '/'),
      );
      return { op: 'edit_change', input: { commit: u.commit, values: [{ unit: u.id, path: f.path, value: f.before }] } };
    },
    // a field inside an element that moved to another group since is not where the change left it
    refused: new RegExp(`is gone from|${BROKEN.source}`),
  },
];
