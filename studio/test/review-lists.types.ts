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

async function noteThread() {
  const item = { on: 'asset:card', id: 'n1' };
  const composition = { composition: 'teaser', id: 'n2' };
  const replied = await rpc('reply_note', { ...item, text: 'Review the title', message: 'Follow up', feedback: [], basis: [] });
  replied.thread?.at(-1)?.text.toLowerCase();
  const resolved = await rpc('resolve_note', { ...composition, resolution: 'Moved the title', commit: 'c1' });
  resolved.resolution?.toLowerCase();
  const settled = await rpc('set_note_status', { ...item, status: 'open' });
  const reviewed = await rpc('review_note', { ...composition, verdict: 'not_fixed', text: 'Still too low' });
  const status: 'open' | 'resolved' = settled.status;
  const review: 'waiting' | 'accepted' | 'rejected' | undefined = reviewed.review;
  void [status, review];
  // @ts-expect-error unread counts belong to list_notes
  void replied.unread;
  // @ts-expect-error a reply needs text
  void rpc('reply_note', item);
  // @ts-expect-error a note needs its id
  void rpc('resolve_note', { on: 'asset:card' });
  // @ts-expect-error either target is required
  void rpc('resolve_note', { id: 'n1' });
  // @ts-expect-error a write names only one target
  void rpc('reply_note', { ...composition, ...item, text: 'Review the title' });
  // @ts-expect-error a verdict is not a status
  void rpc('set_note_status', { ...item, status: 'accepted' });
  // @ts-expect-error a mark is not a verdict on a fix
  void rpc('review_note', { ...composition, verdict: 'good' });
}
void noteThread;

async function handFeedback() {
  const at = { composition: 'teaser', on: 'asset:card' };
  const state = await rpc('feedback_state', { on: at.on });
  state.waiting[0]?.client?.toLowerCase();
  state.read.map((id) => id.toLowerCase());
  void rpc('feedback_state', { composition: at.composition });
  // @ts-expect-error the state is read for one target
  void rpc('feedback_state', {});
  // @ts-expect-error the state cannot be read for two targets at once
  void rpc('feedback_state', at);
  // @ts-expect-error only the handoff takes an id filter
  void rpc('feedback_state', { on: at.on, ids: [] });
  // @ts-expect-error a waiting agent can omit its program name
  state.waiting[0].client.toLowerCase();

  const batch = await rpc('hand_feedback', {});
  batch.handed.toFixed();
  batch.ids.map((id) => id.toLowerCase());
  void rpc('hand_feedback', { ...at, ids: [], to: 'agents' });
  void rpc('hand_feedback', { ids: ['n1'], to: 'chat' });
  // @ts-expect-error the destination is agents or chat
  void rpc('hand_feedback', { to: 'person' });
  // @ts-expect-error each id is a string
  void rpc('hand_feedback', { ids: [1] });
  // @ts-expect-error handing notes over creates no history entry
  void rpc('hand_feedback', { message: 'hand over' });
  // @ts-expect-error only feedback_state reports read ids
  void batch.read;
}
void handFeedback;
