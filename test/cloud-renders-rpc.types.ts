// The cloud render and usage operations' Hono client types: the core copies stay the same as ops/, and wrong inputs or
// results do not compile.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const sameRender: Same<import('../core/cloud-renders-rpc.ts').CloudRender, import('../ops/cloud-renders.ts').CloudRender> = true;
const sameRenders: Same<import('../core/cloud-renders-rpc.ts').CloudRenders, import('../ops/cloud-renders.ts').CloudRenders> = true;
const sameSent: Same<
  import('../core/operation-rpc.ts').RpcResults['cloud_render'],
  Awaited<ReturnType<typeof import('../ops/cloud-renders.ts').uploadRender>>
> = true;
const sameLink: Same<import('../core/cloud-renders-rpc.ts').RenderLink, Awaited<ReturnType<typeof import('../ops/cloud-renders.ts').renderLink>>> = true;
const sameDeleted: Same<
  import('../core/operation-rpc.ts').RpcResults['cloud_render_delete'],
  Awaited<ReturnType<typeof import('../ops/cloud-renders.ts').deleteRender>>
> = true;
const samePeriod: Same<import('../core/usage-rpc.ts').Period, import('../ops/usage.ts').Period> = true;
const sameReport: Same<import('../core/usage-rpc.ts').UsageReport, import('../ops/usage.ts').UsageReport> = true;
const samePrice: Same<import('../core/usage-rpc.ts').PriceEntry, import('../ops/pricing.ts').PriceEntry> = true;
void [sameRender, sameRenders, sameSent, sameLink, sameDeleted, samePeriod, sameReport, samePrice];

async function rendersAndUsage(base: string) {
  // @ts-expect-error a cloud render is a file a render wrote
  void requestOperation(base, 'cloud_render', { composition: 'main' });
  // @ts-expect-error a link names the render
  void requestOperation(base, 'cloud_render_link', { hours: 24 });
  // @ts-expect-error a period is today, 7d, 4w or 12w
  void requestOperation(base, 'usage', { period: '1y' });
  const list = await (await requestOperation(base, 'cloud_renders', {})).json();
  if (list.ok) list.result.renders.map((r) => r.size.toFixed());
  // @ts-expect-error a render is a person's or an agent's
  if (list.ok) void (list.result.renders[0]!.by satisfies 'person');
  const used = await (await requestOperation(base, 'usage', {})).json();
  if (used.ok) used.result.recent.map((c) => c.costSource satisfies 'reported' | 'price' | 'none');
}
void rendersAndUsage;
