// Compile-only tests run by pnpm typecheck: the file export batch's inputs and results (core/export-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// the Studio's copies of what the export operations answer stay the ones ops/ answers with
type Exchange = typeof import('../ops/exchange.ts');
const sameBundle: Same<Omit<import('../core/export-rpc.ts').ExportedBundle, 'bytes'>, ReturnType<Exchange['exportBundle']>> = true;
const sameTaste: Same<import('../core/export-rpc.ts').ExportedTaste, ReturnType<Exchange['exportTaste']>> = true;
const sameDescribed: Same<import('../core/export-rpc.ts').PackedDescription, import('../ops/package-format.ts').Described> = true;
const samePage: Same<import('../core/export-rpc.ts').DeckPage, import('../ops/presentation-deck.ts').Page> = true;
type Packed = import('../core/export-rpc.ts').PackedComponent;
const sameManifest: Same<Omit<Packed, 'file' | 'bytes' | 'files' | 'previews' | 'warnings'>, Omit<import('../ops/package-format.ts').Manifest, 'files'>> = true;
const samePackage: Same<
  import('../core/export-rpc.ts').ComponentPackage,
  Pick<import('../ops/packages.ts').PackageStatus, 'name' | 'version' | 'modified'>
> = true;
void [sameBundle, sameTaste, sameDescribed, samePage, sameManifest, samePackage];

async function exportMenu(base: string) {
  // @ts-expect-error export_item needs a kind
  void requestOperation(base, 'export_item', { name: 'main' });
  // @ts-expect-error a kind is a composition, an asset or the taste
  void requestOperation(base, 'export_item', { kind: 'component', name: 'main' });
  // @ts-expect-error pack_component needs a version
  void requestOperation(base, 'pack_component', { tag: 'price-ticker' });
  // @ts-expect-error a licence is one the Hub takes
  void requestOperation(base, 'pack_component', { tag: 'price-ticker', version: '1.0.0', license: 'proprietary' });
  // @ts-expect-error a deck's breaks are times
  void requestOperation(base, 'export_html', { composition: 'main', breaks: [true] });
  const listed = await (await requestOperation(base, 'list_components', {})).json();
  if (listed.ok && Array.isArray(listed.result)) listed.result.map((c) => ('error' in c ? c.error : c.animatable.length));
  const packed = await (await requestOperation(base, 'pack_component', { tag: 'price-ticker', version: '1.0.0' })).json();
  if (packed.ok) void packed.result.files.map((f) => f.trim());
  const deck = await (await requestOperation(base, 'export_html', { composition: 'main' })).json();
  // @ts-expect-error a deck answers its pages, not slides
  if (deck.ok) void deck.result.slides;
}
void exportMenu;
