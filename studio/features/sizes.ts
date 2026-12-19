// How the Studio writes a number of bytes: a transfer's progress, a space's use, an error's numbers (error-words.ts).

/** 340 KB, 12 MB, 2 GB: whole numbers, a size to glance at. */
export function size(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${Math.max(1, Math.round(v))} ${units[u]}`;
}
