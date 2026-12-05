// Android WebView's text zoom (WebSettings.textZoom, which follows the system font size: 125% at font_scale 1.25)
// multiplies every font size on the page, and `text-size-adjust: none` does not turn it off. A stage is a picture of a
// fixed size, so its type is measured once and divided back out where the runtime sets it and where a frame is drawn.

let zoom: number | undefined;

/** The factor the page multiplies a font size by (1 everywhere but a zooming Android WebView), measured on a 100px probe. */
export function textZoom(): number {
  if (zoom !== undefined) return zoom;
  if (!document.body) return 1;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:-9999px;top:0;font-size:100px;visibility:hidden';
  probe.textContent = 'M';
  document.body.appendChild(probe);
  const z = (parseFloat(getComputedStyle(probe).fontSize) || 100) / 100;
  probe.remove();
  return (zoom = z > 0.5 && z < 4 ? z : 1);
}

/** A CSS font size of `px` as authored, once the page's text zoom has multiplied it. */
export function unzoomed(px: number, z = textZoom()): string {
  return `${z === 1 ? px : +(px / z).toFixed(4)}px`;
}
