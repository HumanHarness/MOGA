// Chrome on the same scene: (1) DOM + CDP screenshot, how most code-to-video tools capture; (2) Canvas2D + getImageData.
// CHROME_CHANNEL=chrome uses the installed Google Chrome; HEADED=1 opens a window (real GPU compositing on a Mac).
import { chromium } from 'playwright';
import fs from 'node:fs';
const sceneSrc = fs.readFileSync(new URL('./scene.mjs', import.meta.url), 'utf8').replace(/export /g, '');
const js = `${sceneSrc}
const stage = document.createElement('div'); stage.style.cssText = 'position:relative;width:'+W+'px;height:'+H+'px;background:#101418;overflow:hidden;font:bold 64px Inter, Arial';
const s0 = scene(0);
const els = s0.shapes.map(s => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;left:'+s.x+'px;top:'+s.y+'px;width:'+s.w+'px;height:'+s.h+'px;border-radius:'+s.rad+'px;background:'+s.color; stage.appendChild(e); return e; });
const tels = s0.texts.map(t => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;left:'+t.x+'px;top:0;color:#fff;white-space:nowrap;line-height:normal'; stage.appendChild(e); return e; });
document.body.appendChild(stage); const mc=document.createElement('canvas').getContext('2d'); mc.font='bold 64px Inter, Arial'; const ASC=mc.measureText('Code').fontBoundingBoxAscent;
window.apply = (f) => { const { shapes, texts } = scene(f);
  shapes.forEach((s, i) => { const st = els[i].style; st.opacity = s.o; st.transform = 'rotate('+s.rot+'deg) scale('+s.s+')'; });
  texts.forEach((t, i) => { tels[i].style.transform = 'translateY('+(t.y - ASC)+'px)'; tels[i].style.opacity = t.o; tels[i].textContent = t.text; }); };
window.benchCanvas = (frames) => {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const draw = (f) => { const { shapes, texts } = scene(f);
    g.fillStyle = '#101418'; g.fillRect(0, 0, W, H);
    for (const s of shapes) { g.save(); g.globalAlpha = s.o; g.translate(s.x + s.w/2, s.y + s.h/2); g.rotate(s.rot*Math.PI/180); g.scale(s.s, s.s);
      g.fillStyle = s.color; g.beginPath(); g.roundRect(-s.w/2, -s.h/2, s.w, s.h, s.rad); g.fill(); g.restore(); }
    g.font = 'bold 64px Inter, Arial'; g.fillStyle = '#fff'; for (const t of texts) { g.globalAlpha = t.o; g.fillText(t.text, t.x, t.y); } g.globalAlpha = 1;
    return g.getImageData(0, 0, W, H).data[0]; };
  draw(0); const t0 = performance.now(); for (let f = 0; f < frames; f++) draw(f); return (performance.now() - t0) / frames;
};`;
const b = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined, headless: !process.env.HEADED });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.setContent(`<html><body style="margin:0"><script>${js}</script></body></html>`);
const gpu = await p.evaluate(() => {
  const g = document.createElement('canvas').getContext('webgl');
  const e = g && g.getExtension('WEBGL_debug_renderer_info');
  return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
const cdp = await p.context().newCDPSession(p);
const F = +(process.argv[2] ?? 60);
await p.evaluate(() => apply(0));
await cdp.send('Page.captureScreenshot', { format: 'png' });
const t0 = performance.now();
for (let f = 0; f < F; f++) {
  await p.evaluate((f) => apply(f), f);
  await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 100, optimizeForSpeed: true });
}
const ms = performance.now() - t0;
console.log(
  JSON.stringify({
    engine: 'chrome DOM + CDP screenshot',
    version: b.version(),
    gpu,
    headed: !!process.env.HEADED,
    frames: F,
    msPerFrame: +(ms / F).toFixed(1),
  }),
);
await p.evaluate(() => apply(30));
if (process.env.OUT) fs.writeFileSync(process.env.OUT + '/out-chrome.png', await p.screenshot());
const cvs = await p.evaluate((n) => benchCanvas(n), F);
console.log(JSON.stringify({ engine: 'chrome Canvas2D + getImageData', gpu, frames: F, msPerFrame: +cvs.toFixed(1) }));
await b.close();
