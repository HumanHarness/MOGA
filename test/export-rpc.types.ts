// Compile-only tests run by pnpm typecheck: the file export batch's inputs and results (core/export-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// the Studio's copies of what the export operations answer stay the ones ops/ answers with
type Exchange = typeof import('../ops/exchange.ts');
const sameBundle: Same<
  Omit<import('../core/export-rpc.ts').ExportedBundle, 'bytes'>,
  ReturnType<typeof import('../ops/tsx-exchange.ts').tsxExportBundle>
> = true;
const sameTaste: Same<import('../core/export-rpc.ts').ExportedTaste, ReturnType<Exchange['exportTaste']>> = true;
const sameDescribed: Same<import('../core/export-rpc.ts').PackedDescription, import('../ops/package-format.ts').Described> = true;
type Packed = import('../core/export-rpc.ts').PackedComponent;
const sameManifest: Same<Omit<Packed, 'file' | 'bytes' | 'files' | 'previews' | 'warnings'>, Omit<import('../ops/package-format.ts').Manifest, 'files'>> = true;
const samePackage: Same<
  import('../core/export-rpc.ts').ComponentPackage,
  Pick<import('../ops/packages.ts').PackageStatus, 'name' | 'version' | 'modified'>
> = true;
void [sameBundle, sameTaste, sameDescribed, sameManifest, samePackage];

async function exportMenu(base: string) {
  // @ts-expect-error export_item needs a kind
  void requestOperation(base, 'export_item', { name: 'main' });
  // @ts-expect-error a kind is a composition, an asset or the taste
  void requestOperation(base, 'export_item', { kind: 'component', name: 'main' });
  // Studio can omit the version and let the package operation choose it.
  void requestOperation(base, 'pack_component', { tag: 'price-ticker' });
  // @ts-expect-error a licence is one the Hub takes
  void requestOperation(base, 'pack_component', { tag: 'price-ticker', version: '1.0.0', license: 'proprietary' });
  const item = await (await requestOperation(base, 'read_item', { kind: 'component', name: 'price-ticker' })).json();
  if (item.ok) void item.result.package?.modified;
  const packed = await (await requestOperation(base, 'pack_component', { tag: 'price-ticker', version: '1.0.0' })).json();
  if (packed.ok) void packed.result.files.map((f) => f.trim());
}
void exportMenu;
