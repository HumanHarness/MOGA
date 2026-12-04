// Render tests take `test` from here: each test gets 90 s of its own, so a stuck render fails on its own. The package
// script's --test-timeout counts for a whole file as well as each test, so it is only the file's guard, set well above
// what a file takes (a file of render tests that grows past it is killed whole, its tests unfinished).
import { test as nodeTest, type TestFn, type TestOptions } from 'node:test';

export const TEST_TIMEOUT = 90_000;

export const test = ((name: string, options: TestOptions | TestFn, fn?: TestFn) =>
  typeof options === 'function'
    ? nodeTest(name, { timeout: TEST_TIMEOUT }, options)
    : nodeTest(name, { timeout: TEST_TIMEOUT, ...options }, fn)) as typeof nodeTest;
