// Whether a live subscription's payment took what MOGA sold it for (docs/decisions/hub.md#billing-live), and the email
// that tells MOGA's staff when it did not. It decides nothing about anyone's plan.
import type { Env } from './base.ts';

/** A payment's amounts as they are kept: MOGA's price, what Waffo expected to charge, what it charged. */
export type Amounts = { price: string; expected: string | null; charged: string | null };

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** Waffo's display format ("6.00") in cents; null when it is missing or is no such amount. */
const cents = (v: unknown) => {
  const s = text(v);
  return s && /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
};

/** Reads the amounts of a `subscription.payment_succeeded`, and whether they agree: Waffo charged what it expected to
 * (`listPrice.total`), and what it expected comes from MOGA's price with only its tax, added or included, and a coupon
 * between them. An amount that is missing agrees with nothing. */
export function readPayment(data: Record<string, unknown>, price: string): { agrees: boolean; amounts: Amounts } {
  const list = data.listPrice && typeof data.listPrice === 'object' ? (data.listPrice as Record<string, unknown>) : {};
  const amounts = { price, expected: text(list.total), charged: text(data.chargedAmount) };
  const want = cents(price);
  const charged = cents(data.chargedAmount);
  const total = cents(list.total);
  if (want === null || charged === null || text(data.currency) !== 'USD') return { agrees: false, amounts };
  // a payment may come without its list price: then only the price itself will do
  if (total === null) return { agrees: charged === want, amounts };
  // before the coupon, tax included; `taxAmount` is the tax after the coupon, so the rate says the tax before it
  const full = cents(list.listTotal) ?? total;
  const tax = typeof list.taxRate === 'number' ? (want * list.taxRate) / 100 : (cents(list.taxAmount) ?? 0);
  const taxAdded = cents(list.subtotal) === want && Math.abs(full - want - tax) <= 1;
  return { agrees: charged === total && (full === want || taxAdded), amounts };
}

const amount = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);
/** A refund that returned all a payment collected: the plan it paid for ends at once (MOGA gives a trial, so a refunded
 * plan is not kept to the period's end). A partial refund changes nothing and is left to MOGA. */
export function isFullRefund(data: Record<string, unknown>): boolean {
  const status = text(data.refundStatus);
  if (status && status !== 'succeeded') return false;
  const got = amount(data.refundedAmount);
  const max = amount(data.originalChargedAmount);
  return Number.isFinite(got) && Number.isFinite(max) && max > 0 && got >= max;
}

/** Tells MOGA's staff of a payment whose amounts do not agree. An email that cannot be sent is logged and stops nothing:
 * the event is kept, and the runbook's daily check finds it. */
export async function tellStaff(env: Env, mode: string, p: Amounts & { orderId: string; paymentId: string; userId: string; currency: string | null }) {
  await mailStaff(env, `付款金额不符：${p.orderId}`, [
    '一笔个人订阅付款的金额和 MOGA 的定价对不上。用户的档位没有改动，请人工核对。',
    '',
    `环境：${mode}`,
    `订单：${p.orderId}`,
    `付款：${p.paymentId}`,
    `用户：${p.userId}`,
    `币种：${p.currency ?? '没有提供'}`,
    `MOGA 定价：${p.price}`,
    `Waffo 应收（含税和折扣）：${p.expected ?? '没有提供'}`,
    `实际扣款：${p.charged ?? '没有提供'}`,
    '',
    '处理步骤：docs/billing-runbook.md，A payment whose amount is off',
  ]);
}

/** Sends MOGA's staff an email about payments, or logs that it could not. */
export async function mailStaff(env: Env, subject: string, lines: string[]) {
  const to = env.STAFF_EMAIL?.trim();
  if (!env.MAIL || !to) return console.error(`billing: ${subject}; no staff email is set up`);
  try {
    await env.MAIL.send({ to, from: { email: 'billing@trymoga.app', name: 'MOGA Hub' }, subject, text: lines.join('\n') });
  } catch (e) {
    console.error(`billing: ${subject}; the staff email was not sent`, e);
  }
}
