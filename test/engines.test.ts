// Who pays for Claude Code's and Codex's turns, as their logins say, and Claude Code's models each listed once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeBillingOf, claudeModelsOf, codexBillingOf } from '../agent/engines.ts';

test("Claude Code's login: a plan is a subscription; the Claude API, an API key or another cloud is a key", () => {
  assert.deepEqual(claudeBillingOf({ subscriptionType: 'max', apiProvider: 'firstParty' }), { billing: 'subscription', plan: 'max' });
  assert.deepEqual(claudeBillingOf({ subscriptionType: 'Claude API', apiProvider: 'firstParty' }), { billing: 'key' });
  assert.deepEqual(claudeBillingOf({ subscriptionType: 'pro', apiKeySource: 'ANTHROPIC_API_KEY' }), { billing: 'key', plan: 'pro' });
  assert.deepEqual(claudeBillingOf({ apiProvider: 'bedrock' }), { billing: 'key' });
  assert.deepEqual(claudeBillingOf({}), { billing: 'key' });
});

test("Codex's login: ChatGPT is a subscription, an API key is a key, none says nothing", () => {
  assert.deepEqual(codexBillingOf({ account: { type: 'chatgpt', planType: 'pro' } }), { billing: 'subscription', plan: 'pro' });
  assert.deepEqual(codexBillingOf({ account: { type: 'apiKey' } }), { billing: 'key' });
  assert.deepEqual(codexBillingOf({ account: null }), {});
});

test("Claude Code's models: no bare default, and a full id an alias stands for goes with it", () => {
  const models = claudeModelsOf([
    { value: 'default', displayName: 'Default (recommended)', resolvedModel: 'claude-opus-5-5' },
    { value: 'opus', displayName: 'Opus 5.5', resolvedModel: 'claude-opus-5-5' },
    { value: 'sonnet', displayName: 'Sonnet 5.5', resolvedModel: 'claude-sonnet-5-5' },
    { value: 'claude-opus-5-5', displayName: 'Opus 5.5', resolvedModel: 'claude-opus-5-5' },
    { value: 'claude-opus-4-8', displayName: 'Opus 4.8', resolvedModel: 'claude-opus-4-8' },
  ]);
  assert.deepEqual(models, [
    { id: 'opus', name: 'Opus 5.5', isDefault: true },
    { id: 'sonnet', name: 'Sonnet 5.5' },
    { id: 'claude-opus-4-8', name: 'Opus 4.8' },
  ]);
});
