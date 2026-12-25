// Plain values read from TSX source without running it: what a file declares of itself (`params`, `meta`).

/** The value of a literal written in source (`{ type: 'number', default: 0.2, min: -1 }`): strings, numbers, booleans,
 * null, and lists and objects of them; anything else (an expression) is undefined. */
export function literalOf(src: string): unknown {
  let i = 0;
  const space = () => {
    while (i < src.length) {
      if (/\s|,/.test(src[i]!)) i++;
      else if (src.startsWith('//', i)) i = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i);
      else if (src.startsWith('/*', i)) i = src.indexOf('*/', i) < 0 ? src.length : src.indexOf('*/', i) + 2;
      else break;
    }
  };
  const fail = () => {
    throw new Error('not a literal');
  };
  const string = (q: string) => {
    let out = '';
    for (i++; i < src.length && src[i] !== q; i++)
      if (src[i] !== '\\') out += src[i];
      else {
        const said = /^u[\da-fA-F]{4}|^[bfnrtu]/.exec(src.slice(++i))?.[0];
        out += said ? JSON.parse(`"\\${said}"`) : src[i];
        i += (said?.length ?? 1) - 1;
      }
    i++;
    return out;
  };
  const value = (): unknown => {
    space();
    const c = src[i];
    if (c === '{') {
      i++;
      const o: Record<string, unknown> = {};
      for (space(); src[i] !== '}'; space()) {
        if (i >= src.length) fail();
        const word = /^[\w$]+/.exec(src.slice(i))?.[0];
        const key = src[i] === '"' || src[i] === "'" ? string(src[i]!) : (word ?? fail());
        if (word !== undefined && src[i] !== '"' && src[i] !== "'") i += word.length;
        space();
        if (src[i++] !== ':') fail();
        o[key as string] = value();
      }
      i++;
      return o;
    }
    if (c === '[') {
      i++;
      const a: unknown[] = [];
      for (space(); src[i] !== ']'; space()) {
        if (i >= src.length) fail();
        a.push(value());
      }
      i++;
      return a;
    }
    if (c === '"' || c === "'") return string(c);
    const word = /^(-?\d*\.?\d+(?:e[+-]?\d+)?|true|false|null)/.exec(src.slice(i))?.[0] ?? fail();
    i += (word as string).length;
    return /\d/.test(word as string) ? Number(word) : JSON.parse(word as string);
  };
  try {
    const v = value();
    space();
    return i >= src.replace(/;\s*$/, '').length ? v : undefined;
  } catch {
    return undefined;
  }
}
