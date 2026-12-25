// A camera's Log reference in the web preview's page: its frames drawn through the colour interpretation on a canvas over
// the video (runtime/host.ts loadReference asks it as window.mogaReferenceLook).
import { applyLook, cameraFrame, cameraLook } from './camera-look.ts';
import type { PageLook } from '../../core/colour-interpretations.ts';

// The video owns the clock and sound. Paint the same decoded frames and table as the stills: a camera's codes from the
// decoder's own planes, anything else as the browser decodes it, the look laid on after (web/src/media-read.ts frameAt).
async function referenceLook(video: HTMLVideoElement, look: string | PageLook, canvas: HTMLCanvasElement, signal: AbortSignal) {
  const table = await cameraLook(look);
  const camera = typeof look === 'string' || look.camera;
  if (signal.aborted) return;
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const g = canvas.getContext('2d')!;
  let pending = 0;
  async function draw() {
    if (signal.aborted) return;
    if (video.readyState >= 2) {
      const frame = camera && typeof VideoFrame === 'function' ? new VideoFrame(video) : null;
      try {
        const converted = frame && (await cameraFrame(frame, frame.colorSpace.toJSON(), table));
        if (converted) {
          try {
            g.drawImage(converted, 0, 0, canvas.width, canvas.height);
          } finally {
            converted.close();
          }
        } else {
          g.drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = g.getImageData(0, 0, canvas.width, canvas.height);
          applyLook(table, image);
          g.putImageData(image, 0, 0);
        }
      } finally {
        frame?.close();
      }
    }
    if (!signal.aborted) pending = video.requestVideoFrameCallback(() => void draw());
  }
  signal.addEventListener('abort', () => video.cancelVideoFrameCallback(pending), { once: true });
  await draw();
}
(window as Window & { mogaReferenceLook?: typeof referenceLook }).mogaReferenceLook = referenceLook;
