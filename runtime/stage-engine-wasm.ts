// Each sandboxed srcdoc gets a fresh opaque origin. Fetch only the site's immutable engine build in
// the tab's HTTP cache, then transfer the bytes without encoding them in the Studio's JSON protocol.
const engine = /^\/engine\/[a-f0-9]{12}\/moga_gpu_bg\.wasm$/;

export function answerEngine(event: MessageEvent) {
  const port = event.ports[0];
  const path = event.data?.engineWasm;
  if (!port || event.origin !== 'null' || typeof path !== 'string' || !engine.test(path)) return;
  port.postMessage('accepted');
  void fetch(path, { credentials: 'omit', redirect: 'error' })
    .then(async (response) => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const bytes = await response.arrayBuffer();
      port.postMessage(bytes, [bytes]);
    })
    .catch(() => port.postMessage(null))
    .finally(() => port.close());
}

export function stageEngine(url: URL, own: typeof fetch): Promise<Response> {
  if (url.origin !== new URL(document.baseURI).origin || !engine.test(url.pathname) || url.search || top === window || !top) return own(url);
  const host = top;
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    // A standalone stage or an older tab has no listener. Only wait for acknowledgement, not the download.
    const timer = setTimeout(() => {
      port1.close();
      resolve(own(url));
    }, 1000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data === 'accepted') return;
      port1.close();
      if (data instanceof ArrayBuffer) resolve(new Response(data, { headers: { 'Content-Type': 'application/wasm' } }));
      else reject(new Error('Could not load ' + url.pathname));
    };
    host.postMessage({ engineWasm: url.pathname }, url.origin, [port2]);
  });
}
