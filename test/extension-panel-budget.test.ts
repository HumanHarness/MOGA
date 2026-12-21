import assert from 'node:assert/strict';
import { test } from 'node:test';
import { panelBudget } from '../ops/panel/budget.ts';

test('one Windows CPU tick cannot interrupt a short panel call', () => {
  let cpu = 32;
  let wall = 70;
  const budget = panelBudget(
    () => cpu,
    () => wall,
  );
  budget.start(4);
  cpu += 16;
  wall += 1;
  assert.equal(budget.interrupt(), false);
  wall += 3;
  assert.equal(budget.interrupt(), false);
  wall += 1;
  assert.equal(budget.interrupt(), true);
});

test('descheduling alone costs no CPU and each call gets a fresh deadline', () => {
  let cpu = 0;
  let wall = 0;
  const budget = panelBudget(
    () => cpu,
    () => wall,
  );
  budget.start(4);
  wall += 100;
  cpu += 4;
  assert.equal(budget.interrupt(), false);
  cpu += 1;
  assert.equal(budget.interrupt(), true);
  assert.equal(budget.interrupted(), true);
  budget.start(4);
  assert.equal(budget.interrupted(), false);
  assert.equal(budget.interrupt(), false);
  cpu += 15;
  assert.equal(budget.interrupt(), false);
});

test('a precise CPU clock needs no elapsed time check', () => {
  let cpu = 10;
  const budget = panelBudget(() => cpu);
  budget.start(4);
  cpu += 4;
  assert.equal(budget.interrupt(), false);
  cpu += 0.01;
  assert.equal(budget.interrupt(), true);
});
