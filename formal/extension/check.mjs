// Model-checks formal/extension/Grant.tla (what an extension may still do while its access ends: ops/extension-access.ts,
// ops/extensions.ts, ops/registry/extensions.ts) with TLC; formal/tlc.mjs runs it.
import path from 'node:path';
import { check } from '../tlc.mjs';

check(path.dirname(new URL(import.meta.url).pathname), 'Grant', {
  Grant: 'pass',
  // access asked for only when the call comes in: one that waited for the lock writes after it was taken away
  EntryOnly: 'DecidedByGrant violated',
  // disabling answers without waiting for the write it let through
  EarlyAnswer: 'NothingLate violated',
  // a lease held to "enabled" and not to the grant it was opened with: enabling again revives an old one
  Revive: 'DecidedByGrant violated',
});
