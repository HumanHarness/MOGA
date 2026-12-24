// Errors with a code (core/error-code.ts): every code has its words in every language of the Studio, naming exactly
// the code's values; an operation's failure sends the code and values with its message over HTTP; an error without a
// code (a file system's, a refusal with its own code) sends none, and a TSX edit's refusal keeps the code it was given.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { coded, errorCode, ERROR_CODES, type ErrorCode } from '../core/error-code.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const LANGUAGES = ['en', 'zh', 'zh-Hant', 'ja', 'ko', 'es', 'de', 'fr', 'pt'];
const key = (c: string) => `error.${c.replace('/', '_')}`;

test('every code has its words in every language, with its values and no others', () => {
  const words = parse(fs.readFileSync(new URL('../studio/locales/error.yml', import.meta.url), 'utf8')) as Record<string, Record<string, string>>;
  const problems: string[] = [];
  for (const [code, args] of Object.entries(ERROR_CODES)) {
    const texts = words[key(code)];
    if (!texts) {
      problems.push(`${code}: no ${key(code)}`);
      continue;
    }
    for (const l of LANGUAGES) {
      const named = [...(texts[l] ?? '').matchAll(/%\{(\w+)\}/g)].map((m) => m[1]).sort();
      if (named.join() !== [...args].sort().join()) problems.push(`${code} ${l}: %{${named}}, the code has ${args.join(', ') || 'none'}`);
    }
  }
  const codes = new Set(Object.keys(ERROR_CODES).map(key));
  for (const k of Object.keys(words)) if (!k.startsWith('_') && !codes.has(k)) problems.push(`${k}: no such code`);
  assert.deepEqual(problems, []);
});

test('only a known code is read from an error, with its values as text', () => {
  assert.deepEqual(errorCode(coded('track/locked', { n: 2 }, 'track 2 is locked')), { code: 'track/locked', args: { n: '2' } });
  assert.equal(errorCode(Object.assign(new Error('gone'), { code: 'ENOENT' })), undefined);
  assert.equal(errorCode(Object.assign(new Error('used_code'), { code: 'used_code' })), undefined);
  assert.equal(errorCode('a string'), undefined);
  // a value the code does not name stays off, one it names and lacks is empty
  const odd = Object.assign(new Error('x'), { code: 'element/locked' as ErrorCode, args: { other: 'y' } });
  assert.deepEqual(errorCode(odd), { code: 'element/locked', args: { id: '' } });
});

test("a TSX edit's refusal keeps its code when it is thrown", async () => {
  const { refused } = await import('../core/error-code.ts');
  const { findElement } = await import('../core/tsx-attr.ts');
  const root = [{ id: 'c', tag: 'Composition', attrs: {}, children: [{ id: 'a', tag: 'Rect', attrs: {}, children: [] }] }];
  const f = findElement({ $tsx: 1, tops: [], form: 'value', root } as unknown as Parameters<typeof findElement>[0], 'b');
  assert.ok('why' in f);
  const e = refused(f) as Error & { code?: string; args?: unknown };
  assert.deepEqual([e.message, e.code, e.args], ['there is no element `b`', 'element/missing', { id: 'b' }]);
  assert.equal((refused({ why: 'no' }) as Error & { code?: string }).code, undefined);
});

test('a failed operation sends its code and values over HTTP; one without a code sends its message alone', async () => {
  const { createHandler, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const srv = await listen(createHandler(ctx.project, { registry, ctx }));
  try {
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    const taken = await (await requestOperation(base, 'new_composition', { name: 'teaser' })).json();
    assert.ok(!taken.ok && taken.error.startsWith('composition "teaser" exists already') && taken.ref);
    assert.deepEqual(!taken.ok && { code: taken.code, args: taken.args }, { code: 'composition/taken', args: { name: 'teaser' } });
    const plain = await (await requestOperation(base, 'rename', { kind: 'component', from: 'no-where', to: 'else-where' })).json();
    assert.ok(!plain.ok && plain.error.startsWith('component "no-where" not found') && plain.code === undefined && plain.args === undefined);
  } finally {
    srv.close();
  }
});

test('backend never drops Refusal.code with new Error(x.why) and Studio toasts never bypass errorWords', () => {
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'test' || entry.name === 'target') continue;
        walk(p, out);
      } else if (/\.(ts|tsx)$/.test(entry.name)) out.push(p);
    }
    return out;
  };
  const root = path.resolve(import.meta.dirname, '..');
  const dropped: string[] = [];
  for (const dir of [`${root}/core`, `${root}/ops`]) {
    for (const file of walk(dir)) {
      if (file.endsWith('/core/error-code.ts')) continue;
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/throw\s+new\s+Error\(\s*[A-Za-z_$][\w$]*\.why\s*\)/.test(line)) dropped.push(`${file.slice(root.length + 1)}:${i + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(dropped, [], `Refusal.code dropped:\n${dropped.join('\n')}`);

  const bypassed: string[] = [];
  for (const file of walk(`${root}/studio`)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (
        /\btell(?:Error)?\(\s*(?:\([^)]*\)\s*)?(?:String\(\s*(?:e|err|error)\s*\)|(?:e|err|error)\s*(?:\?\.|\.)message|\(e\s+as\s+Error\)\.message)\s*[,)]/.test(
          line,
        )
      )
        bypassed.push(`${file.slice(root.length + 1)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bypassed, [], `Studio toast bypasses errorWords:\n${bypassed.join('\n')}`);
});
