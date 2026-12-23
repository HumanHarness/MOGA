// Deleting an organization, which only its owner does (orgs.ts remove, docs/decisions/hub.md#lifecycle). It is marked
// deleted in its space first, so a payment that crosses it is either there before, and nothing is deleted, or finds it
// deleted and waits for review. What then fails on the way is kept in D1 beside the creations that stopped half way
// (org-recovery.ts), since its owner no longer sees it, and goes on once a day until WorkOS let go of all of it.
import { audit } from './audit.ts';
import { fail, json, now, type Env, type Who } from './base.ts';
import { cancelOrder } from './billing-pay.ts';
import { checkoutConfig } from './billing.ts';
import { renews } from './org-pay.ts';
import { orgAsk, type OrgProfile } from './space.ts';
import { pendingInvitations, refreshOrgs, workos, workosGone, type Invitation } from './workos.ts';

const DAY = 86_400_000;
/** The record of a deletion under way, in org_creates. */
export const DELETING = 'delete:';

/** Deletes an organization for its owner, one that owns nothing. Stops, with it as it was, when it changed since it was
 * read or a subscription could not be canceled. */
export async function deleteOrg(env: Env, who: Who, id: string): Promise<Response> {
  const { org } = await orgAsk(env, id, { op: 'org' });
  if (!org) return fail(404, 'no such organization');
  // nothing is written for one that cannot be deleted now
  if (org.state !== 'deleted' && !checkoutConfig(env) && (await charging(env, id, org.sub)).length) return fail(409, UNASKED);
  const token = DELETING + id;
  await env.DB.prepare('INSERT INTO org_creates(token, org, due) VALUES (?, ?, ?) ON CONFLICT(token) DO NOTHING')
    .bind(token, id, Date.now() + DAY)
    .run();
  const forget = () => env.DB.prepare('DELETE FROM org_creates WHERE token = ?').bind(token).run();
  if (org.state !== 'deleted') {
    const marked = await orgAsk(env, id, { op: 'org', change: { state: 'deleted', deleted: now() }, expected: org });
    if (!marked.ok || !marked.org) return fail(409, 'it changed just now; look at it and try again');
    const refused = await cancelAll(env, id, org.sub).catch(() => 'its subscription could not be canceled; try again');
    if (refused) {
      if (!(await takeBack(env, id, org))) throw new Error(`organization ${id} is still marked deleted`);
      await forget();
      return fail(refused === UNASKED ? 409 : 502, refused);
    }
  }
  try {
    await letGo(env, who, id);
    await forget();
  } catch (e) {
    console.warn('Organization deletion goes on later', id, String(e));
  }
  return json({ id, deleted: true }, 200, 'no-store');
}

/** Undoes the mark, on the organization as it is now: news of an order it just canceled may have come meanwhile. */
async function takeBack(env: Env, id: string, was: OrgProfile): Promise<boolean> {
  const change = { state: was.state ?? null, deleted: was.deleted ?? null } as Partial<OrgProfile>;
  for (let i = 0; i < 5; i++) {
    const { org } = await orgAsk(env, id, { op: 'org' });
    if (org && (await orgAsk(env, id, { op: 'org', change, expected: org })).ok) return true;
  }
  return false;
}

/** Goes on with a deletion that stopped half way (org-recovery.ts recoverOrgs). */
export async function finishDelete(env: Env, token: string) {
  const id = token.slice(DELETING.length);
  const { org } = await orgAsk(env, id, { op: 'org' });
  // stopped before it was marked, or taken back: it is there for its owner
  if (org?.state === 'deleted') {
    const refused = await cancelAll(env, id, org.sub);
    if (refused) throw new Error(refused);
    await letGo(env, { id: 'moga', admin: true }, id);
  }
  await env.DB.prepare('DELETE FROM org_creates WHERE token = ?').bind(token).run();
}

const UNASKED =
  'it was not deleted: it has a subscription that may still charge, and MOGA cannot reach the payment provider now to cancel it. Try again later, or contact MOGA';

/** Cancels every subscription that may still charge for an organization, so nothing is charged again (no refund). Why
 * it could not, as its owner reads it, or null. */
async function cancelAll(env: Env, id: string, sub: OrgProfile['sub']): Promise<string | null> {
  const orders = await charging(env, id, sub);
  if (!checkoutConfig(env)) return orders.length ? UNASKED : null;
  for (const order of orders) {
    const r = await cancelOrder(env, order);
    if (!r.ok) return `its subscription could not be canceled (${r.message}); try again`;
  }
  return null;
}

/** The orders that may still charge for an organization: the one it has, and any D1 knows of beside it (a second one
 * under review, the order a change of seats opened, one whose news its space never took). A checkout under review does
 * not say how its order stands since. With payments set up Waffo is asked; without, only news that it ended, or that it
 * is canceled with nothing said after that, takes it out, and one nothing is known of may charge. */
async function charging(env: Env, id: string, sub: OrgProfile['sub']): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT order_id AS id FROM billing_test_checkouts
     WHERE org_id = ? AND order_id IS NOT NULL AND kind IN ('subscription', 'change') AND status NOT IN ('canceled', 'canceling')`,
  )
    .bind(id)
    .all<{ id: string }>();
  const orders = [...new Set([...(sub?.orderId && renews(sub) ? [sub.orderId] : []), ...results.map((r) => r.id)])];
  if (checkoutConfig(env)) return orders;
  const left: string[] = [];
  for (const order of orders) {
    const over = await env.DB.prepare(
      `SELECT 1 FROM billing_test_events AS e WHERE order_id = ?1 AND (event_type = 'subscription.canceled' OR (event_type = 'subscription.canceling'
         AND NOT EXISTS (SELECT 1 FROM billing_test_events WHERE order_id = ?1 AND event_type != 'subscription.canceling' AND event_at >= e.event_at))) LIMIT 1`,
    )
      .bind(order)
      .first();
    if (!over) left.push(order);
  }
  return left;
}

/** Every step may have been done by an earlier try that failed later (E-C280: WorkOS had deleted it, and the Hub never
 * marked it deleted), so each is safe to repeat: open invitations are taken back, every member's WorkOS membership and
 * the organization at WorkOS go (a 404 is gone already), its people let go of it, and an empty owner says it is done, so
 * a WorkOS membership left behind does not bring it back. */
async function letGo(env: Env, who: Who, id: string) {
  const v = await orgAsk(env, id, { op: 'org' });
  const members = v.members ?? [];
  // what can be read of them: the organization goes at WorkOS below, and its invitations with it
  const invitations = await pendingInvitations(env, id).then(
    (r) => r.list,
    () => [] as Invitation[],
  );
  for (const i of invitations) await workos(env, `/user_management/invitations/${encodeURIComponent(i.id)}/revoke`, { method: 'POST' }).catch(() => undefined);
  for (const m of members) if (m.membership) await workosGone(env, `/user_management/organization_memberships/${m.membership}`);
  await workosGone(env, `/organizations/${id}`);
  for (const m of members) await orgAsk(env, id, { op: 'member', user: m.user, role: null, deleting: true });
  await orgAsk(env, id, { op: 'org', set: { owner: '', state: 'deleted', deleted: now() } });
  for (const m of members) await refreshOrgs(env, m.user).catch(() => undefined);
  await audit(env, who, 'org_delete', id, { name: v.org?.name ?? null, members: members.length, invitations: invitations.length });
}
