// Interleavings on the production Stage and CodeFrame. Screenshots and message delivery never request a corrective paint.
import assert from 'node:assert/strict';
import path from 'node:path';
import type { Page } from 'playwright';
import { PNG } from 'pngjs';
import type { Doc, TokenTree } from '../../../../core/types.ts';
import type { CodeConfig, CodeFrame } from '../../../../runtime/code.ts';
import type {} from '../../../../runtime/protocol.ts';
import type { Sources } from './plan.ts';
import { compare, expected, expectedPicture, readTag } from './oracle.ts';

async function bounded<T>(work: Promise<T>, label: string) {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label + ' did not settle within 5 seconds')), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

export async function codeWakeup(page: Page, base: string, out: string) {
  // A separate page has no Stage repaint, decoder callback or renderFrame to wake the iframe by accident.
  const run = await page.evaluateHandle(async (base) => {
    const moduleUrl = base + '/runtime/code.ts';
    const { CodeFrame } = await import(moduleUrl);
    const code: CodeFrame = new CodeFrame(document.body);
    const cfg: CodeConfig = { width: 16, height: 16, fps: 8, seed: 1, drive: 'seek', theme: 'light', colors: {} };
    const html = '<script>window.seek=(t,p)=>document.body.style.backgroundColor="rgb("+Math.round(t*80)+","+p.green+",80)"</script>';
    return {
      show: (ms: number, green: number) => code.show(html, cfg, base + '/', ms, { green }),
      dispose: () => code.dispose(),
    };
  }, base);
  try {
    await page.setViewportSize({ width: 16, height: 16 });
    const pixel = async (name: string) => [...PNG.sync.read(await page.screenshot({ path: path.join(out, name) })).data.subarray(0, 4)];
    await bounded(
      run.evaluate((code) => code.show(125, 32)),
      'initial Code A',
    );
    assert.deepEqual(await pixel('code-initial.png'), [10, 32, 80, 255], 'isolated A');
    await bounded(
      run.evaluate((code) => Promise.all([code.show(125, 32), code.show(500, 224)])),
      'Code A/A/B',
    );
    assert.deepEqual(await pixel('code-final.png'), [40, 224, 80, 255], 'isolated A/A/B must finish on B');
  } finally {
    await run.evaluate((code) => code.dispose());
    await run.dispose();
  }
}

export async function footageSurface(stage: Page, clip: string, still: number) {
  const ready = await stage.waitForFunction(
    ({ clip, still }) => {
      const layer = document.querySelector('[data-layer="' + clip + '"]');
      const canvas = layer?.querySelector<HTMLCanvasElement>('canvas.footage');
      const img = layer?.querySelector('img');
      if (canvas?.checkVisibility() && canvas.dataset.n === String(still)) return 'decoded';
      return img?.checkVisibility() && img.complete && img.naturalWidth && new URL(img.src).searchParams.get('n') === String(still) ? 'still' : false;
    },
    { clip, still },
    { timeout: 5000 },
  );
  try {
    return await ready.jsonValue();
  } finally {
    await ready.dispose();
  }
}

export async function stress(stage: Page, original: Doc, tokens: TokenTree, sources: Sources, tolerance: number, out: string) {
  const start = performance.now();
  const versions = [0, 64].map((offset) => {
    const doc = structuredClone(original);
    // The extra four visible rows expose the revision even where the fixture's video covers the entire original picture.
    doc.meta = { ...doc.meta, height: 68, background: offset ? '#4070a0' : '#102030' };
    const glass = doc.elements!.find((l) => l.id === 'glass')!;
    glass.props!['param:green'] = 80 + offset;
    const key = glass.anim!.find((a) => a.prop === 'param:green')!;
    key.from = 80 + offset;
    key.to = 160 + offset;
    return doc;
  });
  await stage.setViewportSize({ width: 96, height: 68 });
  // Register before the Stage installs either version's CodeFrame listener.
  const gate = await stage.evaluateHandle(() => {
    let intercept: ((event: MessageEvent) => void) | undefined;
    const receive = (event: MessageEvent) => intercept?.(event);
    window.addEventListener('message', receive, true);
    return {
      hold: (source: Window | null) =>
        new Promise<MessageEvent>((done) => {
          intercept = (event) => {
            if (event.source !== source || event.data?.moga !== 'code') return;
            event.stopImmediatePropagation();
            intercept = undefined;
            done(event);
          };
        }),
      close: () => window.removeEventListener('message', receive, true),
    };
  });
  await bounded(
    stage.evaluate(({ doc, tokens }) => window.MOGA.load(doc, tokens, { live: true, at: 3 / 8 }), { doc: versions[0]!, tokens }),
    'initial load',
  );

  let requests = 0,
    pictures = 0,
    maxDelta = 0,
    switches = 0;
  const check = async (frame: number, version: number, file?: string) => {
    const o = expected(frame);
    const still = o.clip === 'slow' ? frame + 2 : frame - 3;
    await footageSurface(stage, o.clip, still);
    const actual = PNG.sync.read(await stage.screenshot({ path: file && path.join(out, file) }));
    const tag = readTag(actual);
    const stream = sources['media/' + tag.clip + '.mov']!;
    assert.deepEqual([tag.clip, tag.sample, stream.pts[tag.sample], stream.timeBase], [o.clip, o.sample, o.pts, o.timeBase]);
    const want = new PNG({ width: 96, height: 68 });
    PNG.bitblt(expectedPicture(frame, version * 64), want, 0, 0, 96, 64, 0, 0);
    const ground = version ? [64, 112, 160, 255] : [16, 32, 48, 255];
    for (let i = 96 * 64 * 4; i < want.data.length; i += 4) want.data.set(ground, i);
    maxDelta = Math.max(maxDelta, compare(actual, want, tolerance, 'scrub version ' + version + ' frame ' + frame));
    pictures++;
    return actual;
  };
  const burst = async (frames: number[]) => {
    // All pointer moves in one JS task; wait for every returned paint only after issuing the last request.
    requests += await bounded(
      stage.evaluate(async (frames) => {
        const paints = frames.map((frame) => window.MOGA.scrub(frame / 8));
        await Promise.all(paints);
        return paints.length;
      }, frames),
      'scrub burst',
    );
  };
  let version = 0;
  await check(3, version, 'scrub-initial.png');
  await burst([3, 4]);
  await check(4, version, 'scrub-final.png');
  for (const end of [0, 7, 1, 6, 2, 5, 3, 4]) {
    const frames = Array.from({ length: 8 }, () => [3, 4, 4, 7, 2, 2, 5, 0]).flat();
    await burst([...frames, end]);
    await check(end, version);
    // Take a real reply out of the browser's message queue while its scrub promise is still waiting.
    // Install the next document at the same frame, then deliver the old reply after the new picture is visible.
    const next = end === 3 ? 4 : 3;
    version = 1 - version;
    const release = await bounded(
      gate.evaluateHandle(
        async (gate, { doc, tokens, next }) => {
          const oldFrame = document.querySelector<HTMLIFrameElement>('[data-layer="glass"] iframe')!;
          const source = oldFrame.contentWindow;
          const held = gate.hold(source);
          let settled = false;
          const old = Promise.resolve(window.MOGA.scrub(next / 8)).then(() => {
            settled = true;
          });
          const reply = await held;
          if (settled) throw new Error('old scrub already settled before version switch');
          await window.MOGA.load(doc, tokens, { live: true, at: next / 8 });
          if (oldFrame.isConnected) throw new Error('old Code iframe survived structural load');
          await old;
          return () => window.dispatchEvent(new MessageEvent('message', { data: reply.data, origin: reply.origin, source }));
        },
        { doc: versions[version]!, tokens, next },
      ),
      'in-flight version switch',
    );
    requests++;
    const before = await check(next, version);
    await release.evaluate((deliver) => deliver());
    await release.dispose();
    await stage.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    compare(await check(next, version), before, 0, 'unchanged after late Code reply');
    switches++;
  }
  await gate.evaluate((gate) => gate.close());
  await gate.dispose();
  return { requests, pictures, switches, maxDelta, elapsedMs: Math.round(performance.now() - start) };
}
