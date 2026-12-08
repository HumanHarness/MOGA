import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { compile } from '../core/core.ts';
import type { Doc } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { usedDeckComponents } from '../ops/presentation-deck-components.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

const tag = 'test-deck-counter';
const doc: Doc = {
  version: 2,
  meta: { title: 'Component deck', width: 640, height: 360, fps: 20, duration: 2 },
  elements: [{ id: 'counter', type: 'component', props: { tag, x: 320, y: 180, w: 120, h: 80 } }],
};
const code = `
export default class extends HTMLElement {
  connectedCallback() {
    if (this.dataset.probed) return;
    this.dataset.probed = 'yes';
    try { parent.document.body.dataset.componentLeak = 'yes'; } catch { this.dataset.parentBlocked = 'yes'; }
    fetch('http://127.0.0.1:31337/should-not-load').catch(() => { this.dataset.fetchBlocked = 'yes'; });
  }
  renderAt(t, props, ctx) {
    this.textContent = String(ctx.frame);
  }
}`;

test('a deck only carries used built components, after opt-in', () => {
  const c = compile(doc, {});
  assert.throws(() => usedDeckComponents(c, doc), /executable project components/);
  assert.throws(() => usedDeckComponents(c, doc, true), /module is missing.*test-deck-counter/);
  const built = { code, v: 'fixture', props: {} };
  assert.deepEqual(usedDeckComponents(c, { ...doc, components: { [tag]: built, unused: { ...built, code: 'unused' } } }, true), { [tag]: built });
  const nested: Doc = {
    ...doc,
    elements: [{ id: 'child', type: 'composition', props: { composition: 'inner' } }],
    precomps: { inner: doc },
    components: { [tag]: built },
  };
  assert.deepEqual(usedDeckComponents(compile(nested, {}), nested, true), { [tag]: built });
  const dynamic: Doc = { ...doc, elements: [{ ...doc.elements![0]!, anim: [{ prop: 'tag', to: 'unsupported-dynamic' }] }] };
  assert.throws(() => usedDeckComponents(compile(dynamic, {}), { ...dynamic, components: { [tag]: built } }, true), /tag must not be animated/);
});

test('an opted-in offline deck runs renderAt on its original timeline in an isolated frame', async () => {
  const dir = tmpProject();
  const comp = path.join(dir, 'components', tag);
  await fs.mkdir(comp, { recursive: true });
  await fs.writeFile(path.join(comp, 'component.js'), code);
  await fs.writeFile(path.join(comp, 'schema.json'), JSON.stringify({ title: 'Counter', properties: {} }));
  await fs.writeFile(path.join(dir, 'compositions', 'deck-counter.json'), JSON.stringify(doc));
  const ctx = createContext(dir);
  await assert.rejects(registry.run('export_html', { composition: 'deck-counter' }, ctx), /executable project components/);
  const r = (await registry.run('export_html', { composition: 'deck-counter', allow_components: true, breaks: [1] }, ctx)) as { out: string };
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const attempted: string[] = [];
    await page.route('http://127.0.0.1:31337/**', (route) => {
      attempted.push(route.request().url());
      return route.fulfill({ body: 'unexpected' });
    });
    await page.goto(pathToFileURL(path.join(dir, r.out)).href);
    const frame = page.frameLocator('#deck-sandbox');
    const component = frame.locator(tag);
    await component.waitFor();
    assert.equal(await page.locator('#deck-sandbox').getAttribute('sandbox'), 'allow-scripts');
    assert.equal(await component.textContent(), '19');
    assert.equal(await component.getAttribute('data-parent-blocked'), 'yes');
    await frame.locator(tag + '[data-fetch-blocked="yes"]').waitFor();
    assert.equal(await page.locator('body').getAttribute('data-component-leak'), null);
    await frame.locator('#deck-window').press('ArrowRight');
    assert.equal(await component.textContent(), '39');
    await frame.locator('#deck-window').press('r');
    await component.evaluate(
      (e) =>
        new Promise<void>((resolve) => {
          const wait = () => (Number(e.textContent) < 39 ? resolve() : requestAnimationFrame(wait));
          requestAnimationFrame(wait);
        }),
    );
    // A sandbox allows its document to try to navigate itself. The outer document's frame-src prevents that load.
    await page.evaluate(() => {
      addEventListener('securitypolicyviolation', (e) => {
        document.body.dataset.blockedNavigation = e.effectiveDirective;
      });
    });
    await component.evaluate(() => {
      window.location.href = 'http://127.0.0.1:31337/should-not-navigate';
    });
    await page.waitForFunction(() => document.body.dataset.blockedNavigation === 'frame-src');
    assert.deepEqual(attempted, []);
  } finally {
    await browser.close();
  }
});
