// Start screen account presentation (studio/features/home-account.ts): tri-state loading/signed-out/signed-in gating
// so neither state flashes while hub_me is in flight, email-safe display name sanitization, initials, and localized
// welcome / accessible-label key selection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avatarInitials, homeAccountLabel, homeAccountState, homeWelcomeKey, safeDisplayName } from '../studio/features/home-account.ts';

test('homeAccountState keeps loading quiet until hub_me answers', () => {
  assert.equal(homeAccountState(undefined), 'loading');
  assert.equal(homeAccountState(null), 'signed-out');
  assert.equal(homeAccountState({ name: 'Lin Chen' }), 'signed-in');
});

test('safeDisplayName trims names and never returns an email address', () => {
  assert.equal(safeDisplayName(undefined), null);
  assert.equal(safeDisplayName(null), null);
  assert.equal(safeDisplayName({ name: '' }), null);
  assert.equal(safeDisplayName({ name: '   ' }), null);
  assert.equal(safeDisplayName({ name: '  Lin   Chen  ', email: 'lin@example.com' }), 'Lin Chen');
  assert.equal(safeDisplayName({ name: '林晨', email: 'lin@example.com' }), '林晨');
  // exact email match or email-shaped display name must fall back safely
  assert.equal(safeDisplayName({ name: 'lin@example.com', email: 'lin@example.com' }), null);
  assert.equal(safeDisplayName({ name: 'LIN@EXAMPLE.COM', email: 'lin@example.com' }), null);
  assert.equal(safeDisplayName({ name: 'creator@studio.test' }), null);
});

test('avatarInitials produces compact initials for display names and empty for missing or email names', () => {
  assert.equal(avatarInitials({ name: 'Lin Chen' }), 'LC');
  assert.equal(avatarInitials({ name: 'Ada Augusta Lovelace' }), 'AL');
  assert.equal(avatarInitials({ name: 'Vain' }), 'V');
  assert.equal(avatarInitials({ name: '林晨' }), '林');
  assert.equal(avatarInitials({ name: '山田 太郎' }), '山');
  assert.equal(avatarInitials({ name: 'lin@example.com', email: 'lin@example.com' }), '');
  assert.equal(avatarInitials({ name: '   ' }), '');
  assert.equal(avatarInitials(null), '');
});

test('homeWelcomeKey personalizes with display name and falls back safely when missing or email', () => {
  assert.equal(homeWelcomeKey(undefined), null);
  assert.equal(homeWelcomeKey(null), null);
  assert.deepEqual(homeWelcomeKey({ name: 'Lin Chen', email: 'lin@example.com' }), { key: 'launcher.welcome_named', name: 'Lin Chen' });
  assert.deepEqual(homeWelcomeKey({ name: 'lin@example.com', email: 'lin@example.com' }), { key: 'launcher.welcome' });
  assert.deepEqual(homeWelcomeKey({ name: '  ', email: 'lin@example.com' }), { key: 'launcher.welcome' });
  assert.deepEqual(homeWelcomeKey({ email: 'lin@example.com' }), { key: 'launcher.welcome' });
});

test('homeAccountLabel names the user when safe and falls back to generic Account otherwise', () => {
  assert.deepEqual(homeAccountLabel({ name: 'Lin Chen', email: 'lin@example.com' }), { key: 'launcher.account_named', name: 'Lin Chen' });
  assert.deepEqual(homeAccountLabel({ name: 'lin@example.com', email: 'lin@example.com' }), { key: 'launcher.account' });
  assert.deepEqual(homeAccountLabel({ name: '' }), { key: 'launcher.account' });
});
