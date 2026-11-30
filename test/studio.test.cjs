// Headless UI test of MOGA Studio: no display, no GPU. Drives the editor like a person would,
// asserts the document on disk changed, and saves light/dark screenshots.
//   node test/studio.test.cjs [outDir]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const assert = require('assert');

(async () => {
  const out = path.resolve(process.argv[2] || 'test-out'); fs.mkdirSync(out, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-ui-'));
  const docPath = path.join(work, 'doc.json');
  fs.copyFileSync(path.join(__dirname, '../examples/tobs-teaser/doc.json'), docPath);
  const port = 8800 + Math.floor(Math.random() * 100);
  const srv = spawn('node', [path.join(__dirname, '../cli/moga.cjs'), 'dev', docPath, '--port', String(port)], { stdio: 'pipe' });
  await new Promise(r => srv.stdout.once('data', r));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 2 });
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  const step = async (name, fn) => { process.stdout.write(`• ${name} … `); await fn(); console.log('ok'); };
  try {
    await p.goto(`http://127.0.0.1:${port}/`);
    await p.waitForFunction(() => window.STUDIO && window.STUDIO.ready);
    const disk = () => JSON.parse(fs.readFileSync(docPath, 'utf8'));
    const waitSaved = () => p.waitForFunction(() => document.querySelector('#saveState').textContent === '已保存' && !window.STUDIO.S.dirty);

    await step('tree lists every scene and layer', async () => {
      const n = await p.locator('#tree .layer-i').count();
      assert.equal(n, disk().scenes.reduce((a, s) => a + s.layers.length, 0));
    });

    await step('click on the preview selects the layer under the cursor', async () => {
      await p.evaluate(() => window.STUDIO.seek(4.4));
      const vp = await p.locator('#viewport').boundingBox();
      await p.mouse.click(vp.x + vp.width * (960 / 1920), vp.y + vp.height * (480 / 1080));
      const sel = await p.evaluate(() => window.STUDIO.S.sel);
      assert.equal(sel.scene, 'team'); assert.ok(['card2', 'label2'].includes(sel.layer), sel.layer);
    });

    await step('inspector edit writes a token change to disk', async () => {
      await p.locator('#tree .layer-i[data-layer="card2"]').click();
      await p.locator('#inspector select[aria-label="fill"]').selectOption('{color.amber}');
      await waitSaved();
      assert.equal(disk().scenes[1].layers.find(l => l.id === 'card2').props.fill, '{color.amber}');
    });

    await step('changing a spring updates the motion and lint reacts', async () => {
      await p.locator('#tree .layer-i[data-layer="headline"]').click();
      // move the headline rise to 2.5s: the default spring cannot settle before the 2.667s cut
      const at = p.locator('#inspector .anim').first().locator('.row').filter({ hasText: 'at (s)' }).locator('input[type=number]');
      await at.fill('2.5'); await at.press('Enter');
      await waitSaved();
      const issues = await p.evaluate(() => window.STUDIO.issues);
      assert.ok(issues.some(i => i.rule === 'motion/unsettled' && i.layer === 'headline'), 'expected motion/unsettled');
      await p.locator('#lintBadge').click();
      await p.screenshot({ path: path.join(out, 'studio-lint-light.png') });
      await p.locator('#lintBadge').click();
      // fix it by picking a faster spring and an earlier start
      await at.fill('0.3'); await at.press('Enter'); await waitSaved();
      assert.ok(!(await p.evaluate(() => window.STUDIO.issues)).some(i => i.rule === 'motion/unsettled'));
    });

    await step('dragging a segment on the timeline retimes it (frame snapped)', async () => {
      await p.locator('#tree .layer-i[data-layer="sub"]').click();
      const seg = p.locator('#tracks .track[data-layer="sub"] .segm').first();
      const bb = await seg.boundingBox();
      await p.mouse.move(bb.x + 4, bb.y + bb.height / 2); await p.mouse.down();
      await p.mouse.move(bb.x + 64, bb.y + bb.height / 2, { steps: 6 }); await p.mouse.up();
      await waitSaved();
      const at = disk().scenes[0].layers.find(l => l.id === 'sub').anim[0].at;
      assert.ok(at > 0.6, 'at moved later: ' + at);
      assert.ok(Math.abs(at * 30 - Math.round(at * 30)) < 0.02, 'snapped to a frame: ' + at);
    });

    await step('undo restores the previous document', async () => {
      await p.keyboard.press('Control+z'); await waitSaved();
      assert.equal(disk().scenes[0].layers.find(l => l.id === 'sub').anim[0].at, 0.6);
    });

    await step('HITL note lands in the doc at the playhead', async () => {
      await p.evaluate(() => window.STUDIO.seek(6.4));
      await p.locator('#tree .layer-i[data-layer="cta"]').click();
      await p.evaluate(() => window.STUDIO.seek(6.4));
      await p.locator('#inspector textarea[aria-label="note"]').fill('按钮按下太快，晚半拍');
      await p.getByRole('button', { name: '添加备注' }).click(); await waitSaved();
      const n = disk().notes.at(-1);
      assert.equal(n.layer, 'cta'); assert.equal(n.status, 'open'); assert.ok(Math.abs(n.t - 6.4) < 0.01);
    });

    await step('screenshots, light and dark', async () => {
      await p.locator('#tree .layer-i[data-layer="card1"]').click();
      await p.evaluate(() => window.STUDIO.seek(4.4));
      await p.screenshot({ path: path.join(out, 'studio-light.png') });
      await p.locator('#uiTheme').click();
      await p.locator('#previewTheme button[data-v="dark"]').click();
      await p.evaluate(() => window.STUDIO.seek(4.4));
      await p.screenshot({ path: path.join(out, 'studio-dark.png') });
    });
    assert.deepEqual(errors, []);
    console.log(`\n✓ all studio checks passed → ${out}`);
  } catch (e) {
    await p.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
    console.error('\n✗', e.message); process.exitCode = 1;
  } finally { await b.close(); srv.kill(); }
})();
