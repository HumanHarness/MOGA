// Independent pointer clock. The Stage may coalesce moves while its UI thread is busy.
export async function pointer(scale) {
  await ask({ type: 'load', composition: 'promo', group: 'world', theme: 'light', motion: 'off', bakeScale: scale, previewScale: scale }, 'loaded');
  const traces = {};
  const url = URL.createObjectURL(
    new Blob(
      [
        `
    onmessage = ({data: seq}) => {
      const start=performance.now();
      let i=0;
      function tick() {
        postMessage({n:seq[i],i,time:performance.timeOrigin+performance.now()});
        if (++i < seq.length) setTimeout(tick,Math.max(0,start+i*1000/60-performance.now()));
      }
      tick();
    };
  `,
      ],
      { type: 'text/javascript' },
    ),
  );
  const hand = new Worker(url);
  async function drag(name, seq) {
    const times = new Map();
    let shown = 0,
      immediate = 0;
    const latency = [];
    const hits = counts.hits;
    let listener;
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('pointer never landed')), 8000);
        listener = ({ detail }) => {
          if (detail.type !== 'shown') return;
          const { request, t } = detail;
          if (t !== seq[request] / 30) throw Error('acknowledged the wrong move');
          shown++;
          if (visible()) immediate++;
          latency.push(performance.timeOrigin + performance.now() - times.get(request));
          if (request === seq.length - 1) {
            clearTimeout(timer);
            resolve();
          }
        };
        addEventListener('bench-reply', listener);
        hand.onmessage = ({ data: { n, i, time } }) => {
          times.set(i, time);
          window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'frame', request: i, t: n / 30 }) }));
        };
        hand.postMessage(seq);
      });
      await settle();
      const lastExactMs = performance.timeOrigin + performance.now() - times.get(seq.length - 1);
      latency.sort((a, b) => a - b);
      traces[name] = { moves: seq.length, shown, immediate, hits: counts.hits - hits, p95: latency[Math.ceil(latency.length * 0.95) - 1], lastExactMs };
    } finally {
      removeEventListener('bench-reply', listener);
    }
  }
  const forward = Array.from({ length: 40 }, (_, i) => 10 + i);
  const trim = [27, 28, 29, 30, 31, 32, 31, 30, 29, 28];
  try {
    await drag('first', forward);
    await drag('reverse', [...forward].reverse());
    await drag('trim', Array.from({ length: 6 }, () => trim).flat());
    await drag(
      'wide',
      Array.from({ length: 60 }, (_, i) => [0, 120, 30][i % 3] + ((i * 7) % 30)),
    );
    await ask({ type: 'follow', picks: [{ scene: 'world', layer: 'scrub-clip' }] }, 'boxes');
    await drag('selectedTrim', Array.from({ length: 6 }, () => trim).flat());
    await ask({ type: 'follow', picks: [] }, 'boxes');
    // Resume playback with a warm scrub pool and cross a published-second boundary.
    for (const n of [27, 29, 31, 33]) {
      await ask({ type: 'frame', t: n / 30, request: n }, 'shown');
      await settle();
    }
    const hits = counts.hits;
    const times = [];
    let exact = 0;
    const take = ({ detail }) => {
      if (detail.type === 'time') {
        times.push(performance.now());
        if (visible()) exact++;
      }
    };
    addEventListener('bench-reply', take);
    try {
      await ask({ type: 'play', t: 0.5 }, 'time');
      await new Promise((r) => setTimeout(r, 1000));
      await ask({ type: 'pause' }, 'paused');
    } finally {
      removeEventListener('bench-reply', take);
    }
    const intervals = times
      .slice(1)
      .map((v, i) => v - times[i])
      .sort((a, b) => a - b);
    if (intervals.length < 1) throw Error('playback did not advance');
    traces.play = { shown: times.length, immediate: exact, hits: counts.hits - hits, p95: intervals[Math.ceil(intervals.length * 0.95) - 1] };
  } finally {
    hand.terminate();
    URL.revokeObjectURL(url);
  }
  return { traces, counts: structuredClone(counts) };
}
