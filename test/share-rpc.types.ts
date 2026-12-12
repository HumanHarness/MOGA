// The public link operations' Hono client types: the core copies stay the same as ops/, and wrong inputs or results do
// not compile.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const sameParts: Same<import('../core/share-rpc.ts').SharePart, import('../ops/package-format.ts').SharePart> = true;
const sameInfo: Same<import('../core/share-rpc.ts').ShareInfo, import('../ops/cloud-share.ts').ShareInfo> = true;
const sameCopied: Same<import('../core/share-rpc.ts').CopiedShare, Awaited<ReturnType<typeof import('../ops/cloud-share.ts').copyShared>>> = true;
const sameOpened: Same<
  import('../core/operation-rpc.ts').RpcResults['share_open'],
  Awaited<ReturnType<typeof import('../ops/cloud-share.ts').shareOpen>>
> = true;
const sameFeedback: Same<
  import('../core/share-rpc.ts').SharedFeedback,
  Awaited<ReturnType<typeof import('../ops/registry/feedback-share.ts').shareFeedback>>
> = true;
void [sameParts, sameInfo, sameCopied, sameOpened, sameFeedback];

async function publicLinks(base: string) {
  // @ts-expect-error a link shows only the parts it knows
  void requestOperation(base, 'cloud_share', { include: ['secrets'] });
  // @ts-expect-error a link opened names the link
  void requestOperation(base, 'share_open', { later: true });
  // @ts-expect-error a piece of feedback is named by id
  void requestOperation(base, 'share_feedback', {});
  const info = await (await requestOperation(base, 'cloud_share_info', {})).json();
  // @ts-expect-error what pauses a link is its plan or its policy
  if (info.ok) void (info.result.reason satisfies 'taken_down' | undefined);
  const copied = await (await requestOperation(base, 'copy_shared', { link: 'sh_1' })).json();
  if (copied.ok) void copied.result.from.trim();
  const shared = await (await requestOperation(base, 'share_feedback', { id: 'fb' })).json();
  // @ts-expect-error nothing is kept while sharing is off
  if (shared.ok) void shared.result.path;
}
void publicLinks;
