// The real web build exercises Studio and the registry in the browser, including TSX and the timeline that opens.
// SEED=2311 STEPS=40 MOGA_WEB_DIST=web/dist node --import ./test/home.ts --test --test-force-exit --test-name-pattern='New composition' test/web-boot.test.ts
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { openStudio } from '../scripts/ui-perf/studio.ts';
import { rng } from '../scripts/ui-perf/model.ts';
import type { Reply, RpcInput, RpcResults } from '../core/operation-rpc.ts';

type Kind = 'tracks' | 'layers';
type Action = 'shortcut' | 'button' | Kind | 'cancel' | 'submit' | 'revisit';

async function call<N extends 'timeline_rows' | 'info' | 'new_composition'>(page: Page, op: N, input: RpcInput<N>): Promise<RpcResults[N]> {
  const reply: Reply<RpcResults[N]> = await page.evaluate(
    async ({ op, input }) => {
      const res = await fetch('/api/ops/' + op, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
      return res.json();
    },
    { op, input },
  );
  assert.ok(reply.ok, JSON.stringify(reply));
  return reply.result;
}

async function checkRows(page: Page, composition: string, kind: Kind) {
  const rows = await call(page, 'timeline_rows', { composition });
  assert.equal(rows.layout, kind);
  assert.deepEqual(
    rows.rows.map((r) => [r.id, r.clips]),
    kind === 'tracks' ? [['v1', []]] : [],
  );
}

export async function newComposition(browser: Browser, base: string, real: boolean) {
  if (!real) {
    // CI's stand-in Studio still runs the tab's real TSX writer and timeline reader.
    const page = await browser.newPage();
    try {
      await page.goto(base);
      await page.waitForFunction(() => 'standIn' in globalThis);
      for (const name of ['layers', 'tracks'] as const) {
        await call(page, 'new_composition', { name, tsx: true, ...(name === 'tracks' ? { timeline: name } : {}) });
        await checkRows(page, name, name);
      }
    } finally {
      await page.close();
    }
    return;
  }
  const seed = Number(process.env.SEED ?? 2311);
  const steps = Number(process.env.STEPS ?? 40);
  const random = rng(seed);
  const studio = await openStudio(browser, base, { engine: 'chromium', project: 'tobs' });
  const page = studio.page;
  page.setDefaultTimeout(10000);
  const by = (id: string) => page.getByTestId(id).first();
  const trace: string[] = [];
  const covered = new Set<Action>();
  const saved = new Map<string, Kind>();
  let active = '';
  let draft: Kind | null = null;
  let name = '';
  const names = async () => (await call(page, 'info', {})).compositions.map((c) => c.name).sort();
  try {
    await by('rail-settings').click();
    await by('settings-nav-keys').click();
    assert.match((await by('key-edit-new-composition').getAttribute('aria-label')) ?? '', /新建合成.*Shift\+N/);
    await by('rail-settings').click();
    const original = await names();
    for (let i = 0; i < steps; i++) {
      const enabled = new Set<Action>();
      const others = [...saved.keys()].filter((n) => n !== active);
      if (draft) {
        enabled
          .add('cancel')
          .add('submit')
          .add(draft === 'layers' ? 'tracks' : 'layers');
      } else {
        enabled.add('button').add('shortcut');
        if (others.length) enabled.add('revisit');
      }
      const action = random.pick([...enabled]);
      covered.add(action);
      trace.push(action);
      switch (action) {
        case 'button':
        case 'shortcut':
          if (action === 'button') {
            if (!(await by('new-composition').isVisible())) await by('rail-library').click();
            await by('new-composition').click();
          } else await page.keyboard.press('Shift+n');
          await by('format-name').waitFor();
          name = 'new-' + i;
          await page.keyboard.type(name);
          draft = 'layers';
          break;
        case 'layers':
        case 'tracks':
          await by('format-kind-' + action).click();
          draft = action;
          break;
        case 'cancel':
          await by('format-cancel').click();
          draft = null;
          break;
        case 'submit':
          assert.ok(draft);
          await by('format-save').click();
          saved.set(name, draft);
          active = name;
          draft = null;
          break;
        case 'revisit':
          active = random.pick(others);
          trace[trace.length - 1] = `revisit(${active})`;
          await by(`tab-handle-tsx-compositions/${active}.tsx`).click();
          break;
      }
      if (draft) {
        await page.locator(`[data-testid="format-kind-${draft}"][aria-selected="true"]`).first().waitFor();
      } else {
        await by('format-dialog').waitFor({ state: 'hidden' });
        if (active) {
          const kind = saved.get(active);
          assert.ok(kind);
          await page.locator(`[data-testid="tab-handle-tsx-compositions/${active}.tsx"][aria-selected="true"]`).first().waitFor();
          if (!(await by('panel-timeline').isVisible())) await by('rail-timeline').click();
          await by('panel-timeline').waitFor();
          await by('timeline-track-number-v1').waitFor({ state: kind === 'tracks' ? 'visible' : 'hidden' });
          if (kind === 'layers') await by('panel-timeline').getByText('还没有片段', { exact: true }).first().waitFor();
          await checkRows(page, active, kind);
        }
      }
      assert.deepEqual(await names(), [...original, ...saved.keys()].sort());
    }
    if (seed === 2311 && steps === 40) {
      assert.deepEqual(covered, new Set(['button', 'shortcut', 'tracks', 'layers', 'cancel', 'submit', 'revisit']));
      assert.deepEqual(new Set(saved.values()), new Set(['layers', 'tracks']));
    }
    // Start the page again from browser storage and ask for every timeline, including any the walk never revisited.
    await page.reload();
    await by('stage-ready').waitFor({ state: 'attached', timeout: 30000 });
    for (const [composition, kind] of saved) await checkRows(page, composition, kind);
    assert.deepEqual(studio.errors, []);
  } catch (cause) {
    throw new Error(`SEED=${seed} STEPS=${steps} trace: ${trace.join(' ')}`, { cause });
  } finally {
    await studio.close();
  }
}
