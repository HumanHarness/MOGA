// Compile-only checks for the review lists read on project refresh.
import { rpc } from '../api';

async function reviewLists() {
  const [mark] = await rpc('list_examples', { composition: 'teaser', verdict: 'bad', open: true });
  mark.address.toLowerCase();
  const gone: true | undefined = mark.gone;
  void gone;
  // @ts-expect-error list_examples normalizes old scene records
  void mark.scene;
  // @ts-expect-error only get_example includes the snapshot
  void mark.snapshot;
  // @ts-expect-error unsupported verdict
  void rpc('list_examples', { verdict: 'open' });
  // @ts-expect-error open takes a boolean
  void rpc('list_examples', { open: 'yes' });

  // @ts-expect-error list_templates takes no filters
  void rpc('list_templates', { kind: 'clip' });
  const [template] = await rpc('list_templates', {});
  template.duration.toFixed(1);
  template.from?.toUpperCase();
  // @ts-expect-error the full template's assets are read with get_template
  void template.assets;
  // @ts-expect-error its timeline is also omitted
  void template.scenes;
}
void reviewLists;

async function reviewNotes() {
  const [note] = await rpc('list_notes', {});
  note.unread.toFixed();
  const awaiting: 'agent' | 'person' | null = note.awaiting;
  void awaiting;
  note.where?.elements.map((element) => element.pointer);
  note.composition?.toLowerCase();
  note.on?.toLowerCase();
  void rpc('list_notes', { on: 'asset:card', unread: true, awaiting: 'agent', q: 'title', status: 'open' });
  void rpc('list_notes', { composition: 'teaser' });
  // @ts-expect-error a list is filtered by a single target
  void rpc('list_notes', { composition: 'teaser', on: 'asset:card' });
  // @ts-expect-error history fields belong to writes
  void rpc('list_notes', { message: 'comment' });
  void rpc('add_note', { on: 'asset:card', text: 'review' });
  const added = await rpc('add_note', { composition: 'teaser', t: 0, text: 'review', elements: ['title'], message: 'comment', feedback: [], basis: [] });
  added.id.toLowerCase();
  // @ts-expect-error unread counts belong to the listing
  void added.unread;
  // @ts-expect-error a note needs a target
  void rpc('add_note', { text: 'review', t: 0 });
  // @ts-expect-error a note needs a single target
  void rpc('add_note', { composition: 'teaser', on: 'asset:card', t: 0, text: 'review' });
  // @ts-expect-error a composition note needs its time
  void rpc('add_note', { composition: 'teaser', text: 'review' });
  // @ts-expect-error only a composition note can name an element
  void rpc('add_note', { on: 'asset:card', element: 'title', text: 'review' });
  // @ts-expect-error the text is required for every target
  void rpc('add_note', { on: 'asset:card' });
}
void reviewNotes;
