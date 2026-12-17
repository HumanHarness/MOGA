// The metadata an ONNX model file carries (ModelProto.metadata_props, field 14: key/value strings), read straight from
// its protobuf bytes, since the runtime does not hand it over. The speech model keeps its front end's settings there
// (sense-voice.ts), so the model file stays the one source of them. Only the top level is walked: every other field is
// skipped by its length, the graph's hundreds of megabytes included.

const td = new TextDecoder();

function varint(b: Uint8Array, at: number): [number, number] {
  let v = 0;
  let mul = 1;
  for (let i = at; i < b.length && i < at + 10; i++) {
    const x = b[i]!;
    v += (x & 0x7f) * mul;
    if (x < 0x80) return [v, i + 1];
    mul *= 128;
  }
  throw new Error('onnx: a varint runs past the end');
}

/** Walks the fields of one message in b[from, to), calling each with its number, wire type and value. */
function fields(b: Uint8Array, from: number, to: number, each: (n: number, value: number | Uint8Array) => void) {
  let at = from;
  while (at < to) {
    const [key, a] = varint(b, at);
    at = a;
    const n = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === 0) {
      const [v, next] = varint(b, at);
      each(n, v);
      at = next;
    } else if (wire === 2) {
      const [len, next] = varint(b, at);
      if (next + len > to) throw new Error('onnx: a field runs past the end');
      each(n, b.subarray(next, next + len));
      at = next + len;
    } else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else throw new Error(`onnx: wire type ${wire} is not read`);
  }
}

/** The model's metadata, key to value. */
export function onnxMetadata(model: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  fields(model, 0, model.length, (n, v) => {
    if (n !== 14 || typeof v === 'number') return;
    let key = '';
    let value = '';
    fields(v, 0, v.length, (m, x) => {
      if (typeof x === 'number') return;
      if (m === 1) key = td.decode(x);
      else if (m === 2) value = td.decode(x);
    });
    if (key) out[key] = value;
  });
  return out;
}
