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
