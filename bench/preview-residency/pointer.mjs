// Independent pointer clock. The Stage may coalesce moves while its UI thread is busy.
export async function pointer({ scale, landings }) {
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
    if (landings) {
      // Sweep across the two unpublished seconds and deliberately land at different distances from a keyframe.
      let from = 28;
      const ends = [138, 5, 130, 24, 125, 11, 145, 18, 123, 3];
      for (const [i, to] of ends.entries()) {
        await drag(
          'sweep' + i,
          Array.from({ length: 32 }, (_, k) => Math.round(from + ((to - from) * (k + 1)) / 32)),
        );
        await new Promise((r) => setTimeout(r, 120));
        from = to;
      }
      for (let j = 0; j < 10; j++) {
        await drag(
          'jump' + j,
          Array.from({ length: 36 }, (_, i) => [0, 120, 30][i % 3] + ((i * 7 + 3 * j) % 30)),
        );
      }
      return { traces, counts: structuredClone(counts) };
    }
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
    const film = [];
    let exact = 0;
    const take = ({ detail }) => {
      if (detail.type === 'time') {
        times.push(performance.now());
        film.push(detail.t);
        if (visible()) exact++;
      }
    };
    // Give both modes the same real user gesture before Web Audio starts.
    await window.benchPlayGesture();
    const activated = navigator.userActivation.isActive;
    const playStart = performance.now();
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
    traces.play = {
      activated: Number(activated),
      startMs: times[0] - playStart,
      skipped: Math.round((film.at(-1) - film[0]) * 30) + 1 - film.length,
      shown: times.length,
      immediate: exact,
      hits: counts.hits - hits,
      p95: intervals[Math.ceil(intervals.length * 0.95) - 1],
    };
  } finally {
    hand.terminate();
    URL.revokeObjectURL(url);
  }
  return { traces, counts: structuredClone(counts) };
}
