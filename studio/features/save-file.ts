// Bytes saved as a download on the web: the Studio runs in a frame of trymoga.app, so the page's own document holds the
// link (a plain link to /files/ is a navigation the service worker does not see).
export function saveFile(name: string, blob: Blob) {
  type Link = { href: string; download: string; click(): void; remove(): void };
  type Win = {
    document: { createElement(t: string): Link; body: { appendChild(n: unknown): void } };
    URL: { createObjectURL(b: Blob): string; revokeObjectURL(u: string): void };
  };
  const g = globalThis as unknown as { top?: Win | null } & Win;
  const win = g.top ?? g;
  const url = win.URL.createObjectURL(blob);
  const a = win.document.createElement('a');
  a.href = url;
  a.download = name;
  win.document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => win.URL.revokeObjectURL(url), 60_000);
}
