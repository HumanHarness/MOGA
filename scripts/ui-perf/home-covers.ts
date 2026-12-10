// Run against a served Studio with two recent projects that already have covers.
// node scripts/ui-perf/home-covers.ts <url> <example name or absolute project path> <composition>
import assert from 'node:assert/strict';
import { launch, openStudio } from './studio.ts';

const [base, project, composition] = process.argv.slice(2);
assert(base && project && composition, 'expected url, project and composition');
const browser = await launch('chromium');
try {
  const { page } = await openStudio(browser, base, {
    engine: 'chromium',
    served: true,
    project,
    composition,
    storage: { 'moga.composition': composition },
  });
  const info = await page.request.post(base + '/api/ops/info', { data: {} });
  const { result } = (await info.json()) as { result: { id: string } };
  assert(result.id);
  let release!: () => void;
  const gate = new Promise<void>((ok) => (release = ok));
  await page.route('**/api/ops/project_cover', async (route) => {
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response });
  });
  try {
    const cover = page.waitForRequest((r) => r.url().endsWith('/api/ops/project_cover'));
    await page.getByTestId('rail-home').click();
    await cover;
    const grid = page.getByTestId('launch-recent');
    const current = grid
      .getByTestId('launch-project-' + result.id)
      .locator('img')
      .first();
    const others = grid.locator(`img[src*="/files/cover/"]:not([src*="/p/${result.id}/"])`);
    await Promise.all([current.waitFor(), others.first().waitFor()]);
    const previous = await current.getAttribute('src');
    const sibling = await others.first().elementHandle();
    assert(previous && sibling);
    await sibling.evaluate((image) => (image as HTMLImageElement).decode());
    const siblingId = await sibling.evaluate((image) =>
      image.closest('[data-testid^="launch-project-p"]')?.getAttribute('data-testid')?.slice('launch-project-'.length),
    );
    assert(siblingId);
    const siblingURL = await sibling.getAttribute('src');
    release();
    await page.waitForFunction(
      ({ id, previous }) => {
        const next = document.querySelector<HTMLImageElement>(`[data-testid="launch-project-${id}"] img`);
        return next?.complete && next.naturalWidth > 0 && next.getAttribute('src') !== previous;
      },
      { id: result.id, previous },
    );
    assert(await sibling.evaluate((image) => image.isConnected), 'refreshing one project cover replaced another project picture');
    assert.equal(await sibling.getAttribute('src'), siblingURL);
    // Reopen Home with its list reply delayed. The menu's refresh must win, and both existing pictures must survive.
    await current.click();
    await page.getByTestId('stage-ready').waitFor();
    let resume!: () => void;
    const held = new Promise<void>((ok) => (resume = ok));
    const name = 'Home cover regression ' + result.id;
    let captured!: () => void;
    const capturedList = new Promise<void>((ok) => (captured = ok));
    let first = true;
    await page.route('**/api/ops/list_projects', async (route) => {
      const opening = first;
      first = false;
      const response = await route.fetch();
      if (opening) {
        captured();
        await held;
        return route.fulfill({ response });
      }
      const body = await response.json();
      for (const entry of body.result) if (entry.id === siblingId) entry.name = name;
      return route.fulfill({ json: body });
    });
    // Drive the normal rename UI without changing the served project.
    await page.route('**/api/ops/rename_project', (route) => route.fulfill({ json: { ok: true, result: {} } }));
    try {
      const old = page.waitForRequest((r) => r.url().endsWith('/api/ops/list_projects'));
      await page.getByTestId('rail-home').click();
      const oldRequest = await old;
      await capturedList;
      const otherCard = grid.getByTestId('launch-project-' + siblingId);
      const pictureA = await current.elementHandle();
      const pictureB = await otherCard.locator('img').first().elementHandle();
      assert(pictureA && pictureB);
      await otherCard.click({ button: 'right' });
      await page.getByTestId('project-menu-rename-' + siblingId).click();
      await page.getByTestId('ask-name').locator('input').or(page.locator('input[data-testid=ask-name]')).first().fill(name);
      await page.getByTestId('ask-first-yes').click();
      await page.waitForFunction(({ id, name }) => document.querySelector(`[data-testid="launch-project-${id}"]`)?.getAttribute('aria-label')?.includes(name), {
        id: siblingId,
        name,
      });
      resume();
      await (await oldRequest.response())?.finished();
      await page.evaluate(() => new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))));
      assert((await otherCard.getAttribute('aria-label'))?.includes(name), 'an older Home list rolled the project name back');
      assert(await pictureA.evaluate((image) => image.isConnected), 'renaming the other project replaced the current picture');
      assert(await pictureB.evaluate((image) => image.isConnected), 'renaming the project replaced its unchanged picture');
    } finally {
      resume();
    }
    console.log('Home kept the latest list and preserved existing project pictures across cover and menu updates.');
  } finally {
    release();
  }
} finally {
  await browser.close();
}
