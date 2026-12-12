// The beta lock (FR13) as the Studio's lock screen and Settings › Beta use it: whether this computer may use the beta, an
// invite code redeemed, the waitlist joined (its tags, and those chosen together), the member's own invite codes, and
// the pass forgotten. The inputs the operation registry and the Studio's Hono client share, and what each answers.

export const betaInputs = {
  beta: { type: 'object', properties: {} },
  beta_redeem: {
    type: 'object',
    required: ['code', 'email'],
    properties: {
      code: { type: 'string' },
      email: { type: 'string' },
      appVersion: { type: 'string' },
    },
  },
  beta_apply: {
    type: 'object',
    required: ['email', 'name', 'useCase'],
    properties: {
      email: { type: 'string' },
      name: { type: 'string' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Who they are: tag ids from beta_tags (vtuber, editor, …) or new labels, at most 8.' },
      platforms: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['youtube', 'bilibili', 'douyin', 'tiktok', 'xiaohongshu', 'kuaishou', 'weibo', 'x', 'instagram', 'twitch', 'niconico', 'other'],
        },
        description: 'Where they publish.',
      },
      contactType: { type: 'string', enum: ['x', 'discord', 'wechat', 'telegram', 'xiaohongshu', 'line', 'qq', 'other'], description: 'Where contact is.' },
      contact: { type: 'string', description: 'Their handle there (an @handle, a WeChat ID, …).' },
      about: { type: 'string', description: 'Anything else: videos they made, their channel.' },
      useCase: { type: 'string', description: 'What they want to make with MOGA.' },
      links: { type: 'string', description: 'Their work: a site, GitHub, videos.' },
      lang: { type: 'string', description: 'The language the invite email is written in (zh, en, …).' },
    },
  },
  beta_tags: { type: 'object', properties: {} },
  beta_related_tags: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', description: 'The tag: its id from beta_tags (vtuber) or its words.' },
      limit: { type: 'number', description: 'How many, 1 to 20 (6).' },
    },
  },
  beta_invites: { type: 'object', properties: {} },
  beta_sign_out: { type: 'object', properties: {} },
} as const;

/** ops/beta.ts's BetaStatus (test/operation-rpc.types.ts keeps the two the same). */
export type BetaStatus = {
  /** A valid pass is kept on this computer. */
  unlocked: boolean;
  member?: { email: string; name: string };
  /** Why it is locked: no pass on this computer yet. */
  reason?: 'none';
  server: string;
};
/** One of the member's invite codes to give on (ops/beta.ts Invite). */
export type Invite = { code: string; link: string; state: 'available' | 'used'; usedBy: string | null; usedAt: number | null };
/** A tag people chose for who they are on the waitlist (ops/beta.ts Tag). */
export type Tag = { id: string; label: string; seed: boolean; count: number };

export type BetaResults = {
  beta: BetaStatus;
  beta_redeem: BetaStatus;
  beta_apply: { ok: true; email: string };
  beta_tags: { tags: Tag[] };
  beta_related_tags: { tags: (Tag & { together: number })[] };
  beta_invites: { quota: number; codes: Invite[] };
  beta_sign_out: BetaStatus;
};
