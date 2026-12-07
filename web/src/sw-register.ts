// The service worker that answers the Studio's requests (sw.ts), registered by the page before MOGA starts.
export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register(import.meta.env.DEV ? '/src/sw.ts' : '/sw.js', { type: 'module', scope: '/' });
  await navigator.serviceWorker.ready;
}
