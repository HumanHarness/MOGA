// Two small questions about files on disk, asked by the media and storage operations. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';

/** Whether two files hold the same bytes (read a megabyte at a time). */
export function sameBytes(a: string, b: string) {
  if (fs.statSync(a).size !== fs.statSync(b).size) return false;
  const [fa, fb] = [fs.openSync(a, 'r'), fs.openSync(b, 'r')];
  try {
    const [x, y] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)];
    for (let at = 0; ;) {
      const n = fs.readSync(fa, x, 0, x.length, at);
      if (n === 0) return true;
      if (fs.readSync(fb, y, 0, n, at) !== n || !x.subarray(0, n).equals(y.subarray(0, n))) return false;
      at += n;
    }
  } finally {
    fs.closeSync(fa);
    fs.closeSync(fb);
  }
}

/** Bytes under a file or folder. */
export const sizeOf = (f: string): number => {
  const st = fs.statSync(f);
  return st.isDirectory() ? fs.readdirSync(f).reduce((n, x) => n + sizeOf(path.join(f, x)), 0) : st.size;
};
