// A value's fingerprint: FNV-1a twice over, 16 hex digits, the same in the Studio as here. Not a secret. What a file
// read says it was read at (read_tsx, a recorded take), and what a cover's frame is kept under (ops/covers.ts).

// Two JavaScript engines (Node's and the Studio's QuickJS) can disagree on the last bit of an eased value: a fraction is
// rounded to a millionth first, so both give the same fingerprint.
const settle = (_: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v);

export function fingerprint(v: unknown): string {
  const s = JSON.stringify(v, settle) ?? '';
  let a = 0x811c9dc5,
    b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    a = Math.imul(a ^ ch, 0x01000193);
    b = Math.imul(b ^ ch, 0x5bd1e995);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
