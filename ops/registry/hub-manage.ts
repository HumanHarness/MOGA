// Taking packages down on MOGA Hub (ops/hub.ts, hub/takedown.ts): a version yanked, a whole package unlisted, relisted or
// deleted. Its publisher does it as themselves; a person who runs the Hub may do it as MOGA (as: moga), which the Hub
// keeps in its audit trail with their name. Part of the operation registry (DP6): registry/packages.ts lists these.
import type { Operation } from '../operation.ts';
import * as hub from '../hub.ts';

/** Who an action on the Hub goes as: the person signed in (self), or MOGA (a person who runs the Hub acting for it). */
export const AS = {
  type: 'string',
  enum: [...hub.HUB_AS],
  description:
    'self (default): as the person signed in. moga: as MOGA, for a person who runs the Hub (hub_me staff); the Hub records who did it. A name under @moga/ goes as MOGA when unsaid',
} as const;

export const HUB_YANK: Operation = {
  name: 'hub_yank',
  writes: true,
  destructive: true,
  openWorld: true,
  fr: 'FR1',
  description:
    'Take a version down from MOGA Hub (<name>@<version>, with a reason): it leaves search and can no longer be downloaded; projects that imported it keep their copy and see why in search kind package with filter {outdated: true}. Only its publisher can (hub_sign_in), or MOGA (as: moga).',
  input: {
    type: 'object',
    required: ['name', 'reason'],
    properties: {
      name: { type: 'string' },
      reason: { type: 'string', minLength: 1 },
      as: AS,
    },
  },
  positional: ['name', 'reason'],
  run: (_ctx, i) => hub.asMoga(i.as, i.name, () => hub.yank(i.name, i.reason)),
};

export const HUB_LISTING_OPERATIONS: Operation[] = [
  {
    name: 'hub_unlist',
    fr: 'FR1',
    description:
      'Take one of your packages off MOGA Hub, every version at once: it leaves search and can no longer be downloaded, until hub_relist puts it back. Projects that imported it keep their copy. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, as: AS },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.asMoga(i.as, i.name, () => hub.setListed(i.name, false)),
  },
  {
    name: 'hub_relist',
    fr: 'FR1',
    description: 'Put a package you took off MOGA Hub (hub_unlist) back: it is in search and can be imported again. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, as: AS },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.asMoga(i.as, i.name, () => hub.setListed(i.name, true)),
  },
  {
    name: 'hub_delete',
    fr: 'FR1',
    description:
      'Delete one of your packages from MOGA Hub for good: every version, its covers and its import counts. Projects that imported it keep their copy (it is theirs); the name becomes free for anyone. To hide it for a while instead, hub_unlist. Needs hub_sign_in.',
    input: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, as: AS },
    },
    positional: ['name'],
    run: (_ctx, i) => hub.asMoga(i.as, i.name, () => hub.remove(i.name)),
  },
];
