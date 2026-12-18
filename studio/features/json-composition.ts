// A composition still in JSON (one MOGA could not convert to TSX when its project opened) is changed as a whole: read,
// changed here, written back with put_composition, one change in its history.
import { rpc } from '../api';
import type { Win } from '../scope';
import type { Doc } from '../../core/types.ts';

/** Reads composition `name`, lets `edit` change its document, and writes it back. */
export async function editJsonComposition(name: string, edit: (doc: Doc) => void, w: Win): Promise<void> {
  const doc = structuredClone(await rpc('get_composition', { name }, w));
  edit(doc);
  await rpc('put_composition', { name, composition: { ...doc, elements: doc.elements ?? [] } }, w);
}
