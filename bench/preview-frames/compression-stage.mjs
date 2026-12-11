// Runs inside the macOS NSH WebView that displays the real stage.
try {
  const trial = await (await fetch('/trial/next')).json();
  if (trial.error) throw new Error(trial.error);
  if (trial.done) window.nsh.postMessage('finished');
  else {
    const { scene, scale, part } = trial;
    const { doc, tokens } = await (await fetch('/api/stage?composition=' + scene)).json();
    window.MOGA.setBakeScale(scale);
    await window.MOGA.load(doc, tokens, { live: true, previewScale: scale, at: 0 });
    window.MOGA.frameParts([part]);
    const original = CanvasRenderingContext2D.prototype.putImageData;
    let painted;
    CanvasRenderingContext2D.prototype.putImageData = function (...args) {
      const value = original.apply(this, args);
      if (this.canvas.matches('canvas.baked')) painted?.(this.canvas);
      return value;
    };
    // Let any initial frame-zero read finish before the timed non-sequential seeks.
    const measurements = [];
    for (const n of [0, 6, 2, 5, 2]) {
      const painting = new Promise((resolve) => {
        painted = resolve;
      });
      const start = performance.now();
      window.nsh.postMessage('seek ' + n / part.fps);
      const canvas = await Promise.race([painting, new Promise((_, fail) => setTimeout(() => fail(new Error('scrub timeout ' + n)), 5000))]);
      const ms = performance.now() - start;
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const digest = await crypto.subtle.digest('SHA-256', pixels);
      measurements.push({ n, ms, hash: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') });
    }
    const completed = await fetch('/trial/result', { method: 'POST', body: JSON.stringify(measurements) });
    if (!completed.ok) throw new Error(await completed.text());
    location.replace('/runtime/trial.html?i=' + trial.index);
  }
} catch (e) {
  await fetch('/trial/error', { method: 'POST', body: String(e.stack || e) });
  window.nsh.postMessage('failed');
}
