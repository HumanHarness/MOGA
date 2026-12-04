// Bytes saved as a download on the web: the Studio runs in a frame of trymoga.app, so the page's own document holds the
// link (a plain link to /files/ is a navigation the service worker does not see).
export function saveFile(name, blob) {
    const g = globalThis;
    const win = g.top ?? g;
    const url = win.URL.createObjectURL(blob);
    const a = win.document.createElement('a');
    a.href = url;
    a.download = name;
    win.document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => win.URL.revokeObjectURL(url), 60000);
}
