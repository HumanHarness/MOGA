// Compile-only checks for the shape Studio consumes from search.
import { rpc } from '../api';

async function elementSearch() {
  const hits = await rpc('search', { kind: 'element', q: 'primary', limit: 50 });
  hits.map((hit) => hit.matched.join(', ') + hit.path);
  // @ts-expect-error a hit names its composition with composition
  hits.map((hit) => hit.compositionId);
  // @ts-expect-error element searches need a query
  void rpc('search', { kind: 'element' });
  // @ts-expect-error a folder search returns a listing, even with kind element
  void rpc('search', { kind: 'element', q: 'primary', folder: '' });
  const folderQuery = { kind: 'element' as const, q: 'primary', folder: '' };
  // @ts-expect-error also reject a folder passed in a variable
  void rpc('search', folderQuery);
}
void elementSearch;
