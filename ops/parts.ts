// Reading what a child process answers in length-prefixed parts ([u32 LE n][n bytes]…: the engine's `--serve`,
// ops/engine-session.ts, and the page server, server/pages.ts). A 4K frame is 33 MB and comes in hundreds of chunks:
// each part is given its whole size once, when its length is known, and every chunk is copied straight into place.
// Joining what came so far on each chunk instead costs the square of the frame's size.

/** Takes chunks as they come, cut anywhere; calls `part` with each whole part, in order. The part's memory is its own
 * (nothing else reads it), so whoever gets it may keep it or move it to another thread. */
export function partReader(part: (b: Buffer<ArrayBuffer>) => void): (chunk: Buffer) => void {
  const head = Buffer.alloc(4);
  let headed = 0;
  let body: Buffer<ArrayBuffer> | null = null;
  let filled = 0;
  return (chunk) => {
    let i = 0;
    while (i < chunk.length) {
      if (!body) {
        const n = chunk.copy(head, headed, i, i + 4 - headed);
        i += n;
        headed += n;
        if (headed < 4) return;
        headed = 0;
        filled = 0;
        body = Buffer.allocUnsafeSlow(head.readUInt32LE(0));
      }
      const n = chunk.copy(body, filled, i);
      i += n;
      filled += n;
      if (filled === body.length) {
        const whole = body;
        body = null;
        part(whole);
      }
    }
  };
}
