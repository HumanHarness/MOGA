// Upload review on MOGA Hub (ops/hub-review.ts, hub/review.ts): a person asks for their private package to be listed;
// a person who runs the Hub (hub_me staff), signed in as themselves, lists the queue, approves or rejects with a reason,
// and marks people trusted. Part of the operation registry (DP6): registry/packages.ts lists these after the Hub and cloud operations.
import { rpcOperation, type Operation } from '../operation.ts';
import * as billing from '../hub-billing.ts';
import { giveOrg } from '../hub-orgs.ts';
import * as review from '../hub-review.ts';
import { becomeCreator } from '../hub-creator.ts';

const IDS = {
  type: 'array',
  items: { type: 'string' },
  description: 'Request ids (from hub_review) or package names',
} as const;

const gb = (n: number | null | undefined) => (n === null || n === undefined ? null : `${(n / 1024 ** 3).toFixed(2)} GB`);

export const HUB_REVIEW_OPERATIONS: Operation[] = [
  rpcOperation('hub_request_public', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Ask MOGA to list one of your private MOGA Hub packages on the Marketplace. Only a Marketplace creator asks (hub_me creator; become one with an invite code: hub_creator); anyone else's packages stay private. Until it is approved it stays private: in no search or list, but its page and files open by their link, for you and for MOGA. The answer's review is pending; hub_mine shows how it went (review: approved, or rejected with review_reason; ask again after fixing it). A trusted publisher's package is public at once. Needs hub_sign_in.",
    positional: ['name'],
    run: (_ctx, i) => review.requestPublic(i.name),
  }),
  rpcOperation('hub_creator', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Become a Marketplace creator on MOGA Hub with an invite code from trymoga.app (MOGA-XXXX-XXXX): only a creator asks for a package to be listed (hub_request_public, request_public on hub_publish); anyone signed in still publishes to their private space. The code is redeemed at trymoga.app with the email of the account signed in (email: another one, the one the invite was for); a code already redeemed signs in again with the same email. With no code, the invite this computer was unlocked with (beta) is used. One invite makes one account a creator. hub_me says creator: true after. Needs hub_sign_in.',
    positional: ['code', 'email'],
    run: (_ctx, i) => becomeCreator({ code: i.code, email: i.email }),
  }),
  {
    name: 'hub_review',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "MOGA's review of what people ask to list on MOGA Hub (a person who runs the Hub, signed in as themselves: hub_me staff; the Hub records who did it). With nothing to decide, lists the requests (state: pending by default, oldest first; approved, rejected or all): each with its id, its scope (package: make a private package public; version: list an update of a public package, whose approved version stays listed meanwhile), the package (name, kind, title, description, tags, size, version, page), its uploader (name, trusted, used of quota) and the preview links. approve and reject take request ids or package names, several at once; reject needs a reason, which the uploader reads (rejecting a public package takes it off the Marketplace). trust: true also marks the approved packages' uploaders trusted.",
    input: {
      type: 'object',
      properties: {
        list: { type: 'boolean', description: 'List the requests (what it does when nothing is approved or rejected)' },
        state: { type: 'string', enum: [...review.REVIEW_STATES], default: 'pending' },
        approve: IDS,
        reject: IDS,
        reason: { type: 'string', description: 'Why they are rejected (needed with reject)' },
        trust: { type: 'boolean', description: 'Mark the approved packages’ uploaders trusted' },
        full: { type: 'boolean', description: 'List each request whole: its card, items and preview links' },
        limit: { type: 'number', default: 50 },
        offset: { type: 'number', default: 0 },
      },
    },
    run: async (_ctx, i) => {
      if (i.approve?.length || i.reject?.length) {
        if (i.reject?.length && !i.reason?.trim()) throw new Error('rejecting needs a reason (--reason): the uploader reads it');
        return review.decide({ approve: i.approve, reject: i.reject, reason: i.reason, trust: i.trust });
      }
      const r = await review.reviews(i.state ?? 'pending', i.limit, i.offset);
      if (i.full) return r;
      return {
        state: r.state,
        total: r.total,
        requests: r.requests.map((q) => ({
          id: q.id,
          state: q.state,
          // package: make it public; version: list this update of a public package (the one before stays listed)
          scope: q.scope,
          name: q.package.name,
          kind: q.package.kind,
          title: q.package.title,
          ...(q.package.description ? { description: q.package.description } : {}),
          ...(q.package.tags?.length ? { tags: q.package.tags } : {}),
          version: q.version,
          size: q.package.size,
          uploader: `${q.uploader.name}${q.uploader.trusted ? ' (trusted)' : ''}${q.uploader.used !== undefined ? `, ${gb(q.uploader.used)} of ${gb(q.uploader.quota) ?? 'no limit'}` : ''}`,
          requested: q.requested,
          ...(q.reason ? { reason: q.reason } : {}),
          page: q.package.page,
          ...(Object.keys(q.package.previews ?? {}).length ? { cover: q.package.previews.light ?? Object.values(q.package.previews)[0] } : {}),
        })),
      };
    },
  },
  {
    name: 'hub_trust',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "Mark someone on MOGA Hub trusted (a person who runs the Hub, signed in as themselves: hub_me staff; the Hub records who did it): what they publish is public at once, with no review, and MOGA can still take it down (hub_review reject). trusted: false takes it back. creator: true makes them a Marketplace creator by hand (they may ask for their packages to be listed, without an invite code), false takes it back; with creator alone, trusted is left as it is. quota sets what their private space may keep (bytes; null: the Hub's 1 GB default). user is their id (hub_users).",
    input: {
      type: 'object',
      required: ['user'],
      properties: {
        user: { type: 'string' },
        trusted: { type: 'boolean', description: 'Default true, unless only creator is set' },
        creator: { type: 'boolean', description: 'Make them a Marketplace creator (false: no longer)' },
        quota: { type: ['number', 'null'], description: 'Bytes their private space may keep; null: the default' },
      },
    },
    positional: ['user'],
    run: (_ctx, i) => {
      const trusted = i.trusted ?? (i.creator === undefined ? true : undefined);
      return review.setPerson(i.user, {
        ...(trusted !== undefined ? { trusted } : {}),
        ...(i.creator !== undefined ? { creator: i.creator } : {}),
        ...(i.quota !== undefined ? { quota: i.quota } : {}),
      });
    },
  },
  {
    name: 'hub_users',
    openWorld: true,
    fr: 'FR1',
    description:
      'The people on MOGA Hub (a person who runs the Hub, signed in as themselves: hub_me staff; the Hub records who did it), those with requests waiting first: id, name, email, trusted, creator, packages (private, pending) and their private space (used and quota, bytes). query narrows by name, email or id.',
    input: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number', default: 50 }, offset: { type: 'number', default: 0 } },
    },
    positional: ['query'],
    run: (_ctx, i) => review.people(i.query, i.limit, i.offset),
  },
  {
    name: 'hub_plan',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "A person's or an organization's plan on MOGA Hub (a person who runs the Hub, signed in as themselves: hub_me staff; the Hub records who did it). With only user, reads it: plan, trial, until, quota and devices (a person) or plan, seats and quota (an organization). With plan, until, trial, seats or grants, sets them first. A person's plan is free, plus, pro or studio (Free 1 GB 1 device, Plus 10 GB 3, Pro 100 GB 5, Studio 500 GB 10); an organization's team or enterprise. until: when a person's paid plan, or an organization MOGA gave, ends (ISO time; null: never). trial: when a Plus trial ends (null: none). grants: extra storage for a while, [{ bytes, until }], replacing what was granted. user is a user_… or org_… id (hub_users finds a person by name or email).",
    input: {
      type: 'object',
      required: ['user'],
      properties: {
        user: { type: 'string', description: 'user_… or org_…' },
        plan: { type: ['string', 'null'], enum: ['free', 'plus', 'pro', 'studio', 'team', 'enterprise', null] },
        until: { type: ['string', 'null'] },
        trial: { type: ['string', 'null'] },
        seats: { type: 'number' },
        grants: {
          type: 'array',
          items: { type: 'object', required: ['bytes', 'until'], properties: { bytes: { type: 'number' }, until: { type: 'string' } } },
        },
      },
    },
    positional: ['user', 'plan'],
    run: (_ctx, i) => {
      const set: Record<string, unknown> = {};
      for (const k of ['plan', 'until', 'trial', 'seats', 'grants'] as const) if (i[k] !== undefined) set[k] = i[k];
      return review.plan(i.user, Object.keys(set).length ? set : undefined);
    },
  },
  {
    name: 'hub_org_ending',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      "The memberships removals from an organization have not ended at WorkOS yet, which keep their people out (a person who runs the Hub, signed in as themselves: hub_me staff; the Hub records who did it). With only org, lists them: held (membership, user, tries, error, refused: WorkOS refuses the delete for good) and kept (cleared ones). With membership and act: retry asks WorkOS to end it now (result ended, refused or failing: an outage, tried again later); clear stops trying, keeping its person out (result cleared). Either way an admin's invitation of that person later takes it back. A membership not held fails with not_held.",
    input: {
      type: 'object',
      required: ['org'],
      properties: {
        org: { type: 'string', description: 'org_…' },
        membership: { type: 'string', description: 'om_…, from the list' },
        act: { type: 'string', enum: ['retry', 'clear'] },
      },
    },
    positional: ['org', 'membership', 'act'],
    run: (_ctx, i) => {
      if ((i.membership === undefined) !== (i.act === undefined)) throw new Error('give membership and act together, or neither to list');
      return review.orgEnding(i.org, i.membership ? { membership: i.membership, act: i.act } : undefined);
    },
  },
  {
    name: 'hub_payments',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'The payments that reached MOGA and wait for a person (a person who runs the Hub, signed in as themselves: hub_me staff). With nothing, lists them, oldest first: id, org or user, order, kind, seats, since, news (what came and why it waits: news the Hub could not take, an amount that is off, a refund or a dispute; empty: paid, and nothing it could be given to) and retrying (the provider may still deliver it again, so leave it). With id and note, marks one as looked at, once it was refunded or given by hand: it moves no money and changes no plan, and the Hub records who did it and the note. Settle one only when the person asked for it.',
    input: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'From the list' },
        note: { type: 'string', description: 'What was done about it, 1 to 500 characters' },
      },
    },
    positional: ['id', 'note'],
    run: (_ctx, i) => {
      if ((i.id === undefined) !== (i.note === undefined)) throw new Error('give id and note together, or neither to list');
      return review.payments(i.id ? { id: i.id, note: i.note } : undefined);
    },
  },
  {
    name: 'hub_org_give',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Give someone an organization on MOGA Hub with no payment (a person who runs the Hub, signed in as themselves: hub_me staff; the Hub records who did it). It is made with them as its owner and works at once, so they invite people right away. owner is their email or user_… id; they must have signed in to MOGA once. until: when the gift ends (ISO time): it is then read only until its owner pays for it; left out, it has no end. Change it later with hub_plan on its org_… id (seats, until; plan null takes it back). Only when the person asked for it, naming who gets it.',
    input: {
      type: 'object',
      required: ['owner', 'name'],
      properties: {
        owner: { type: 'string', description: 'Their email or user_… id' },
        name: { type: 'string', description: '1 to 80 characters' },
        seats: { type: 'number', description: "How many people it holds, its owner included (default: the plan's least)" },
        plan: { type: 'string', enum: ['team', 'enterprise'], description: 'Default team (at least 1 seat); enterprise has at least 20' },
        until: { type: ['string', 'null'] },
      },
    },
    positional: ['owner', 'name'],
    run: (_ctx, i) => giveOrg({ owner: i.owner, name: i.name, seats: i.seats, plan: i.plan, until: i.until }),
  },
  rpcOperation('hub_checkout', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Subscribe to a MOGA Hub plan with real money (plus: $6/mo or $60/yr, pro: $12/mo or $120/yr, studio: $24/mo or $240/yr, USD; renews by card until cancelled). Answers a Waffo Pancake checkout URL for the person to pay at; their plan changes once Waffo confirms payment. Only offered when hub_me says checkout: true (the Hub has opened sales to this account). One subscription at a time: cancel (hub_cancel_plan) and subscribe again once it ends. Needs hub_sign_in.',
    positional: ['plan', 'interval'],
    run: (_ctx, i) => billing.checkout({ plan: i.plan, interval: i.interval, success_url: i.success_url, dark_mode: i.dark_mode, language: i.language }),
  }),
  rpcOperation('hub_cancel_plan', {
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description:
      'Stop your MOGA Hub subscription renewing: your plan lasts until its paid period ends, then you are on Free. No refund. Take it back in the payment portal (hub_billing_portal) before it ends. Needs hub_sign_in.',
    run: () => billing.cancelPlan(),
  }),
  rpcOperation('hub_billing_portal', {
    openWorld: true,
    fr: 'FR1',
    description:
      'A link into the payment portal for your MOGA Hub subscription: change the card, see receipts and invoices, take a cancellation back. The link signs you in once; do not share it. Needs hub_sign_in.',
    run: () => billing.billingPortal(),
  }),
  rpcOperation('hub_test_checkout', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Start a Waffo Pancake Test Mode checkout for your personal MOGA Hub plan (plus: $6/mo or $60/yr, pro: $12/mo or $120/yr, studio: $24/mo or $240/yr, USD): a subscription that renews by card (interval), or a period paid once (months: 1, 3 or 12; the way to pay with WeChat Pay; renewed by hand). One way at a time. A higher plan during a prepaid period costs the days left and keeps its end; a lower one waits for it to end. To change a running subscription use hub_test_change. Bound server-side to your signed-in Hub account with no Pancake trial (MOGA grants its own 14-day Plus trial). Test-only. Check status with hub_me. Needs hub_sign_in.',
    positional: ['plan', 'interval'],
    run: (_ctx, i) =>
      billing.testCheckout({ plan: i.plan, interval: i.interval, months: i.months, success_url: i.success_url, dark_mode: i.dark_mode, language: i.language }),
  }),
  {
    name: 'hub_test_change',
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'Move your running Test Mode subscription to another plan or interval: a higher plan now (Waffo charges the difference for the days left), a lower one from the next period. Answers a checkout to confirm it. Test-only. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['plan', 'interval'],
      properties: { plan: { type: 'string', enum: ['plus', 'pro', 'studio'] }, interval: { type: 'string', enum: ['monthly', 'yearly'] } },
    },
    positional: ['plan', 'interval'],
    run: (_ctx, i) => billing.testChange({ plan: i.plan, interval: i.interval }),
  },
  {
    name: 'hub_test_cancel',
    writes: true,
    openWorld: true,
    destructive: true,
    fr: 'FR1',
    description:
      'Stop your Test Mode subscription renewing: your plan lasts until its period ends, then you are on Free. No refund. Test-only. Needs hub_sign_in.',
    input: { type: 'object', properties: {} },
    run: () => billing.testCancel(),
  },
  rpcOperation('hub_test_portal', {
    openWorld: true,
    fr: 'FR1',
    description:
      'A link into the Test Mode payment portal: change the card, see receipts, take a cancellation back. The link signs you in once; do not share it. Needs hub_sign_in.',
    run: () => billing.testPortal(),
  }),
];
