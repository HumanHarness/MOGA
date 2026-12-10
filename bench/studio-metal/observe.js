(() => {
  const report = (window.fixtureReport = { ticks: [], receipts: [], held: [], errors: [] });
  const wall = () => (performance.timeOrigin + performance.now()) / 1000;
  const schedule = setTimeout;
  const emit = (m) => {
    if (m.type === 'initial') report.held.push(m);
    if (m.type === 'error') report.errors.push(m.message);
  };
  const indexes = new Map();
  const pendingIndex = new Set();
  const painted = new WeakMap();
  let candidate = null;
  let tracks = [];

  let modelFrame;

  let fps = 60;
  const norm = (s) => s.replace(/^\/+/, '');
  async function observeDecoder() {
    const { Footage } = await import(new URL('footage.ts', document.baseURI).href);
    const open = Footage.open;
    Footage.open = async function (src, ...args) {
      const dec = await open.call(this, src, ...args);
      if (!dec) return dec;
      const path = norm(src);
      indexes.set(path, dec.ix.frames);
      const frame = dec.frame;
      dec.frame = function (n) {
        const r = frame.call(this, n);
        // v0.3.0 builds shownOf from sample timestamps in presentation order.
        // Hold the frame number only. Retaining a VideoFrame would change the test.
        candidate = r && { src: path, n: this.shownOf.get(r.frame.timestamp) ?? -1, pts: r.frame.timestamp / 1e6 };
        return r;
      };
      return dec;
    };
  }
  document.addEventListener('moga:frame', (e) => {
    if (e.detail.painted && candidate) painted.set(e.target, candidate);
    candidate = null;
  });
  addEventListener('message', (e) => {
    if (e.data?.moga !== 'code') return;
    if (!modelFrame?.isConnected) modelFrame = document.querySelector('[data-layer="dancers"] iframe');
    if (e.source !== modelFrame?.contentWindow) return;

    if (e.data.errors?.length) emit({ type: 'error', message: e.data.errors.join('\n') });
  });
  function configure() {
    const compiled = window.MOGA.compiled;
    fps = compiled.meta.fps;
    tracks = compiled.groups
      .flatMap((g) => g.layers)
      .filter((l) => l.type === 'video' && /^v[0-3]$/.test(l.id))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((l) => ({
        id: l.id,
        src: norm(l.props.src),
        start: l.start ?? 0,
        offset: Number(l.props.in) || 0,
        delay: Number(l.props.start) || 0,
        rate: Number(l.props.rate ?? 1),
      }));
    emit({ type: 'tracks', ids: tracks.map((x) => x.id), sources: tracks.map((x) => x.src) });
  }
  function sourceFrame(src, n) {
    const ix = indexes.get(src);
    if (!ix?.length || n < 0) return -1;
    return ix[Math.min(ix.length - 1, n)] ?? -1;
  }
  function trackAt(track, t) {
    if (!track.el?.isConnected) track.el = document.querySelector('[data-layer="' + track.id + '"]');
    const el = track.el;
    const requested = Math.floor((track.offset + Math.max(0, t - track.start - track.delay) * track.rate) * fps + 1e-6);
    let src = null,
      actual = -1,
      pts = -1;
    const img = el?.firstElementChild;
    if (img?.style.display === 'none') {
      const picture = painted.get(el);
      if (picture) ({ src, n: actual, pts } = picture);
    } else if (img?.complete && img.naturalWidth && img.currentSrc) {
      if (track.stillURL !== img.currentSrc) {
        const url = new URL(img.currentSrc);
        track.stillURL = img.currentSrc;
        track.stillSrc = norm(url.searchParams.get('src') || '');
        track.stillN = url.searchParams.has('n') ? Number(url.searchParams.get('n')) : -1;
      }
      src = track.stillSrc || null;
      // A browser without a hardware decoder can still present an original JPEG.
      // Resolve its source presentation index once even when Footage.open returned null.
      if (src && !indexes.has(src) && !pendingIndex.has(src)) {
        pendingIndex.add(src);
        const key = src;
        fetch('/footage?' + new URLSearchParams({ src: key, fps, index: '' }))
          .then((r) => r.json())
          .then((ix) => {
            if (ix?.frames) indexes.set(key, ix.frames);
          })
          .catch((e) => emit({ type: 'error', message: String(e) }));
      }
      actual = sourceFrame(src, track.stillN);
    }
    const target = sourceFrame(track.src, requested);
    return { actual, target, pts, src, wrong: src === null ? null : src !== track.src };
  }
  // "shown" acknowledges a scrub request before its asynchronous images are ready.
  // Poll only during startup and stop as soon as the initial source frames arrive.
  function initialPicture(t) {
    const layers = window.MOGA.compiled.groups.flatMap((g) => g.layers);
    const model = layers.find((l) => l.id === 'dancers' && l.type === 'code' && l.start <= t && t < l.end);
    function check() {
      const rows = tracks.map((track) => trackAt(track, t));
      if (rows.length === 4 && rows.every((r) => r.actual >= 0 && r.actual === r.target && r.wrong === false))
        emit({ type: 'initial', rows, t, modelLocal: model ? Math.round(Math.max(0, t - model.start - (Number(model.props.start) || 0)) * fps) / fps : null });
      else schedule(check, 40);
    }
    check();
  }

  addEventListener('message', (event) => {
    if (event.source === document.querySelector('[data-layer="dancers"] iframe')?.contentWindow && event.data?.fixturePose)
      report.receipts.push({ ...event.data.fixturePose, wall: wall() });
  });
  window.fixtureReply = (m) => {
    if (m.type === 'hello') observeDecoder().catch((e) => emit({ type: 'error', message: String(e) }));
    if (m.type === 'loaded') {
      configure();
      report.scene = window.MOGA.compiled.meta.title;
    }
    if (m.type === 'shown' && [26, 32].includes(m.t)) initialPicture(m.t);
    if (m.type === 'error') emit({ type: 'error', message: m.message });
    if (m.type === 'time') {
      const rows = tracks.map((track) => trackAt(track, m.t));
      report.ticks.push({
        wall: wall(),
        t: m.t,
        frames: rows.map((r) => r.actual),
        expected: rows.map((r) => r.target),
        pts: rows.map((r) => r.pts),
        sources: rows.map((r) => r.src),
        wrongTrack: rows.map((r) => r.wrong),
      });
    }
  };
})();
