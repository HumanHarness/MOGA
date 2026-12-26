// The import and publish operations' Hono client types: the core copies stay the same as ops/, and wrong inputs or
// results do not compile.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const sameKinds: Same<import('../core/publish-rpc.ts').BundleKind, import('../ops/package-format.ts').BundleKind> = true;
const sameImport: Same<import('../core/publish-rpc.ts').ImportResult, import('../ops/packages.ts').ImportResult> = true;
const sameBundle: Same<import('../core/publish-rpc.ts').BundleImport, import('../ops/bundles.ts').BundleImport> = true;
const sameOrigin: Same<import('../core/publish-rpc.ts').PackageOrigin, import('../ops/project-package.ts').PackageOrigin> = true;
const sameOpened: Same<import('../core/publish-rpc.ts').ProjectOpened, import('../ops/hub.ts').ProjectOpened> = true;
const sameSource: Same<import('../core/publish-rpc.ts').SourceImport, import('../ops/source-packages.ts').SourceImport> = true;
const sameOutdated: Same<import('../core/publish-rpc.ts').Outdated, import('../ops/hub.ts').Outdated> = true;
const sameSkipped: Same<import('../core/publish-rpc.ts').Skipped, import('../ops/bundles.ts').Skipped> = true;
const samePublished: Same<import('../core/publish-rpc.ts').Published, import('../ops/hub.ts').Published> = true;
const sameImported: Same<import('../core/operation-rpc.ts').RpcResults['hub_import'], Awaited<ReturnType<typeof import('../ops/hub.ts').importFetched>>> = true;
const sameContents: Same<import('../core/operation-rpc.ts').RpcResults['folder_bundle'], ReturnType<typeof import('../ops/bundles.ts').contentsOf>> = true;
void [sameSource, sameKinds, sameImport, sameBundle, sameOrigin, sameOpened, sameOutdated, sameSkipped, samePublished, sameImported, sameContents];

async function publishing(base: string) {
  // @ts-expect-error the Hub takes open licences only
  void requestOperation(base, 'hub_publish', { tag: 'score-tile', version: '1.0.0', license: 'proprietary' });
  // @ts-expect-error a publish names its version
  void requestOperation(base, 'hub_publish', { tag: 'score-tile' });
  // @ts-expect-error an import names the package
  void requestOperation(base, 'hub_import', { items: ['component:score-tile'] });
  // @ts-expect-error package tags of picked items name each one's library kind
  void requestOperation(base, 'package_tags', { items: [{ kind: 'gif', name: 'x' }] });
  const got = await (await requestOperation(base, 'hub_import', { name: 'score-reel' })).json();
  // @ts-expect-error only a project package opens a project
  if (got.ok) void got.result.id;
  if (got.ok && 'opened' in got.result) void got.result.from.package.trim();
  const old = await (await requestOperation(base, 'hub_outdated', { project: true })).json();
  if (old.ok) old.result.map((o) => o.latest?.trim());
  const bundle = await (await requestOperation(base, 'folder_bundle', { folder: '片头' })).json();
  // @ts-expect-error a bundle's items are of a bundle's kinds
  if (bundle.ok) bundle.result.items.map((i) => i.kind === 'codebase');
}
void publishing;
