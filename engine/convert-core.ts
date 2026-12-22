// The JSON → TSX converter itself (issue #1373), with no Node in it, so the CLI (engine/convert.ts), convert_project
// and the web version all run the same code: a MOGA 0.x project (JSON compositions) into the engine's source format
// (TSX), built only from the engine's basic elements: <Rect>, <Path>, <Text>, <Image>, <Video>, <Audio>, <Group> (time,
// clip, mask), <Camera>, <Morph> and components. A nested composition becomes a file of its own, imported where it is
// placed; an <m3e-shape> becomes a <Morph> between the M3 shapes of engine/library/m3e.
//
// Time is read through core (compile, layerProps), so presets, springs and tokens come out exactly as the stage draws
// them. A layer's own keyed value is written with the eases its author gave it (convert-keys.ts), when those keys
// draw every frame within a small tolerance of core; anything else that moves is sampled on every frame and written
// as linear keys, as few as keep it within that tolerance. What the engine does not draw yet is listed, element by
// element, in `missing`.
//
// A group of shapes is written as a <Layer> with its <Draw> and <Output>, every wire written out (engine/explicit.ts).
//
// Everything outside is the host's: it reads the project's files and MOGA's own (engine/library, tokens), lists
// folders, gives a component's page module and the host page's script, and imports a project component's helpers.
// What the converter writes comes back as files by path; it writes nothing itself. A part it can only show as baked
// frames comes back as a bake: the composition to draw and the folder its frames go in, which the host draws (the CLI
// with `moga still`, the web version with its own stage). Paths are POSIX with forward slashes (engine/convert-path.ts).
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { groundOf } from "../core/ground.ts";
import {
  compile,
  duration,
  flattenTokens,
  groupsAt,
  isRef,
  layerProps,
  nestedTime,
  resolve,
  typeTimes,
  TYPE_FADE_FRAMES,
} from "../core/core.ts";
import { fitNested, nestedSize } from "../core/fit.ts";
import {
  cameraProps,
  FOCUS_REF,
  focusRefs,
  onCard,
  zAt,
} from "../core/depth.ts";
import { FLAT_EYE } from "../runtime/depth.ts";
import { drawsPath, pathOf } from "../core/shapes.ts";
import { isTrackComposition } from "../core/tracks.ts";
import { allOn } from "../core/layer-switches.ts";
import { LABELS } from "../core/labels.ts";
import type {
  Compiled,
  CompiledGroup,
  CompiledLayer,
  Doc,
  TokenTree,
} from "../core/types.ts";
import { motionCtx, seeded, typedProps } from "../runtime/component-ctx.ts";
import { eIO, groupLook } from "../runtime/transitions.ts";
import {
  ACCENTS as iuAccents,
  alpha as iuAlpha,
  bezier as iuBezier,
  palette as iuPalette,
  rows,
  type Palette as IuPalette,
} from "../examples/industrial-ui/components/hud-chrome/kit.ts";
import {
  authoredKeys,
  sampleKeys,
  writeKeys,
  type Key,
} from "./convert-keys.ts";
import { explicitLayers } from "./explicit.ts";
import { FIRST_FORMAT, migrateFrom } from "../core/tsx-migrate.ts";
import { stageLook } from "./stage-look.ts";
import { codePage, declare, htmlPage } from "./convert-pages.ts";
import { printTree } from "../core/tsx-tree.ts";
import { parseTsx } from "../ops/tsx-parse.ts";

import {
  basename,
  dirname,
  join,
  relative,
  resolveFrom,
} from "./convert-path.ts";

/** What the converter reaches outside itself. Every path is absolute. */
export type ConvertHost = {
  /** a file's bytes (a project's, or MOGA's own under `repo`), or null when there is no file there */
  read(file: string): Uint8Array | null;
  /** a folder's entries, each with whether it is a folder; null when there is no folder there */
  list(folder: string): { name: string; dir: boolean }[] | null;
  /** Compare with MOGA's build-time example when the example folder is unavailable. */
  matchesExample?(
    pack: string,
    tag: string,
    files: Record<string, Uint8Array>,
  ): boolean;
  /** a project component's page module (ops/components.ts moduleCode) */
  moduleCode(tag: string): string;
  /** the component host page's script (runtime/component-host.ts, bundled for a page) */
  hostJs(): string;
  /** a project component's own module, for the pure helpers some translations use */
  importModule(file: string): Promise<any>;
};

/** A part drawn as frames: `composition` (a JSON composition document) drawn frame 0 to frames − 1 into `into` as
 * f00000.png…, and a file `done` written there last, which says the folder is whole. */
export type Bake = {
  composition: {
    meta: { width: number; height: number; fps: number };
  } & Record<string, unknown>;
  into: string;
  frames: number;
};

export type ConvertOptions = {
  /** the composition, compiled by core with every switch on ([convertible]) */
  compiled: Compiled;
  /** its name in the project */
  composition: string;
  /** the project's folder, the folder the files are written for, and MOGA's own folder (the repository) */
  dir: string;
  out: string;
  repo: string;
  /** what relative paths start from; / by default */
  cwd?: string;
  /** where the files say they were converted from, as written in each file's first line */
  from: string;
  host: ConvertHost;
  theme?: string;
  /** values the Studio tuned and has not written, drawn in place of the element's own at every time */
  tune?: Record<string, Record<string, unknown>>;
  /** a project's own components drawn live by the outside renderer, rather than baked */
  live?: boolean;
  /** Temporary standalone pages load the stage sheets over HTTP, or the web build's bundled stylesheets. */
  pageStyles?: "stage" | string[];
  /** groups of shapes written as they were before explicit layers (test/explicit-frames.test.ts) */
  groups?: boolean;
  /** where the clips and pictures it names are, when not in `dir`: an older version written out apart from its
   * project (ops/engine-history.ts versionProject) names the project's own files, by their absolute paths */
  files?: string;
};

export type ConvertResult = {
  /** every file written, by its absolute path */
  files: Map<string, string | Uint8Array>;
  missing: { composition: string; id: string; why: string }[];
  bakes: Bake[];
  /** the compositions written, the asked one last */
  written: string[];
  theme: string;
};

/** A stage doc (ops/project.ts stageDoc) compiled for the converter: with every switch on, so what is off, not solo or
 * muted is still converted, and the converter writes the switches as the document has them (core/layer-switches.ts). */
export const convertible = (doc: Doc, tokens: TokenTree): Compiled =>
  compile(allOn(doc), tokens);

/** One composition of a project, and every one it nests, as TSX. */
export async function convertComposition(
  o: ConvertOptions,
): Promise<ConvertResult> {
  // the converter's world, all through the host: what it reads, writes and runs (see ConvertHost)
  const { dir, composition, host } = o;
  const top = o.compiled;
  const path = {
    join,
    relative,
    basename,
    dirname,
    resolve: (...ps: string[]) => resolveFrom(o.cwd ?? "/", ...ps),
  };
  const here = path.join(o.repo, "engine");
  const files = new Map<string, string | Uint8Array>();
  const bakes: Bake[] = [];
  const text = new TextDecoder();
  /** A file as the converter left it, else as the host has it. */
  const bytesOf = (f: string): Uint8Array | null => {
    const w = files.get(path.resolve(f));
    return w === undefined
      ? host.read(path.resolve(f))
      : typeof w === "string"
        ? new TextEncoder().encode(w)
        : w;
  };
  // the few calls of node:fs it makes, over the host (writes kept in files, and read back from there)
  const fs = {
    existsSync: (f: string) =>
      bytesOf(f) !== null || host.list(path.resolve(f)) !== null,
    readFileSync(f: string, enc?: "utf8") {
      const b = bytesOf(f);
      if (b === null) throw new Error(`no file ${f}`);
      return (enc ? text.decode(b) : b) as any;
    },
    readdirSync: ((f: string, opt?: { withFileTypes: true }) => {
      const es = host.list(path.resolve(f)) ?? [];
      return opt
        ? es.map((e) => ({
            name: e.name,
            isDirectory: () => e.dir,
            isFile: () => !e.dir,
          }))
        : es.map((e) => e.name);
    }) as {
      (f: string): string[];
      (
        f: string,
        opt: { withFileTypes: true },
      ): { name: string; isDirectory(): boolean; isFile(): boolean }[];
    },
    statSync: (f: string) => ({ isFile: () => bytesOf(f) !== null }),
    writeFileSync: (f: string, data: string | Uint8Array) =>
      void files.set(path.resolve(f), data),
    mkdirSync: (_f: string, _o?: object) => {},
  };
  if (o.tune) tuneIn(top, o.tune);
  const theme = o.theme ?? top.meta.theme ?? "light";
  // the colour tokens the engine knows (M3 Expressive's, engine/format/src/eval/tokens.rs), in this film's scheme
  const m3e = flattenTokens(
    JSON.parse(fs.readFileSync(path.join(o.repo, "tokens/m3e.json"), "utf8")),
    {
      seed: top.meta.seed,
      variant: top.meta.variant,
    },
  );
  /** A colour token written as it is, so the engine reads it in light and dark: one the project leaves as M3 Expressive has it. */
  const engineToken = (v: unknown, c: Compiled): string | null => {
    if (typeof v !== "string" || !isRef(v)) return null;
    const name = v.slice(1, -1),
      ours = c.tokens[name],
      theirs = m3e[name];
    return theirs?.type === "color" &&
      ours &&
      ours.value === theirs.value &&
      ours.dark === theirs.dark
      ? v
      : null;
  };
  /** A layer's colour as a token, when it is one the engine knows and nothing animates it. */
  const layerToken = (
    l: CompiledLayer,
    k: string,
    c: Compiled,
  ): { ref: string; value: string } | null => {
    const ref = l.anim.some((s) => s.prop === k)
      ? null
      : engineToken(l.props[k], c);
    return ref ? { ref, value: String(resolve(ref, c.tokens, theme)) } : null;
  };
  /** The Composition's scheme and theme, when they are not the defaults. */
  const look = [
    theme !== "light" ? `theme=${JSON.stringify(theme)}` : "",
    top.meta.seed ? `seed=${JSON.stringify(top.meta.seed)}` : "",
    top.meta.variant ? `variant=${JSON.stringify(top.meta.variant)}` : "",
  ]
    .filter(Boolean)
    .map((a) => " " + a)
    .join("");
  const out = path.resolve(o.out);
  const library = path.relative(out, path.resolve(here, "library/m3e"));
  const known: Record<string, { path?: string }> = (() => {
    const f = path.join(dir, "library/media.json");
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
  })();
  /** a file the project names (by its path, or "media:<id>" from its library), from where the converted files are */
  const media = (src: string) => {
    const id = /^media:(.+)$/.exec(src)?.[1];
    const file = id ? (known[id]?.path ?? src) : src;
    const rel = file.replace(/^\.?\//, "");
    // named where the project keeps it, whole: the engine opens a relative path from the folder it is given, which
    // for an older version is the project's, not the one it was converted in
    return o.files
      ? path.resolve(o.files, rel)
      : path.relative(out, path.resolve(dir, rel));
  };

  /** how far a written value may stray from the frame it stands for */
  const TOLERANCE: Record<string, number> = {
    opacity: 0.002,
    scale: 0.0005,
    progress: 0.002,
    trimStart: 0.001,
    trimEnd: 0.001,
    volume: 0.002,
    // the engine floors a composition's own time onto its frames: a line a millionth off lands on another frame
    time: 0.000001,
    typed: 0.005,
    caret: 0.01,
  };
  // a page parameter is read by code, not drawn: kept close to its value
  const tolerance = (prop: string) =>
    TOLERANCE[prop] ?? (prop.startsWith("param:") ? 0.0005 : 0.05);
  const num = (v: number) => String(+v.toFixed(Math.abs(v) < 10 ? 4 : 2));
  /** a time in seconds, to the microsecond: a frame's start at any rate (29.97 included) is read back as that frame */
  const sec = (v: number) => String(+v.toFixed(6));
  const str = (s: string) => JSON.stringify(s);
  /** a string as a JSX attribute's value: quoted, or in braces when it needs an escape (a JSX string reads none) */
  const attr_ = (s: string) =>
    JSON.stringify(s).includes("\\")
      ? `{${JSON.stringify(s)}}`
      : JSON.stringify(s);
  const tagOf = (name: string) =>
    name
      .replace(/(^|[-_ ])(\w)/g, (_, _d, c: string) => c.toUpperCase())
      .replace(/\W/g, "");

  type Track = (n: number) => number;
  /** the attributes that are there (an attribute at its default is left out) */
  const some = (xs: (string | null | undefined | false)[]): string[] =>
    xs.filter((x): x is string => !!x);
  type Missing = { id: string; why: string };

  /** The fewest linear keys (time, value) within `tol` of every sample: Douglas–Peucker on the samples. */
  function simplify(
    ts: number[],
    vs: number[],
    tol: number,
  ): [number, number][] {
    const keep = new Uint8Array(vs.length);
    keep[0] = keep[vs.length - 1] = 1;
    const stack: [number, number][] = [[0, vs.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      let worst = -1,
        err = tol;
      for (let i = a + 1; i < b; i++) {
        const u = (ts[i]! - ts[a]!) / (ts[b]! - ts[a]!);
        const e = Math.abs(vs[a]! + (vs[b]! - vs[a]!) * u - vs[i]!);
        if (e > err) {
          err = e;
          worst = i;
        }
      }
      if (worst > 0) {
        keep[worst] = 1;
        stack.push([a, worst], [worst, b]);
      }
    }
    const out: [number, number][] = [];
    for (let i = 0; i < vs.length; i++) if (keep[i]) out.push([ts[i]!, vs[i]!]);
    // a step (a value that jumps between frames) keeps its frame before the jump
    return out;
  }

  /** A number attribute over frames n0..n1 (inclusive) of a composition at fps, read at local times. */
  function attr(
    name: string,
    f: Track,
    n0: number,
    n1: number,
    fps: number,
    t0: number,
    fallback?: number,
    authored?: Key[] | null,
  ): string | null {
    const ts: number[] = [],
      vs: number[] = [];
    for (let n = n0; n <= n1; n++) {
      ts.push(n / fps - t0);
      vs.push(f(n));
    }
    const first = vs[0]!;
    // a composition's own time is a time, written to the microsecond like one
    const val = name === "time" ? sec : num;
    if (vs.every((v) => Math.abs(v - first) <= tolerance(name) / 4)) {
      if (fallback !== undefined && Math.abs(first - fallback) < 1e-9)
        return null;
      return `${name}={${val(first)}}`;
    }
    // the keys as the author wrote them, when they draw every frame as core does (opacity is drawn clamped)
    const keys = simplify(ts, vs, tolerance(name));
    // (unless they are only straight lines, already baked, and fewer keys draw the same)
    if (
      authored &&
      !(
        authored.every((k) => !k.written || k.written === 'ease: "hold"') &&
        authored.length > keys.length
      )
    ) {
      const drawn =
        name === "opacity"
          ? (v: number) => Math.max(0, Math.min(1, v))
          : (v: number) => v;
      if (
        ts.every(
          (t, i) =>
            Math.abs(drawn(sampleKeys(authored, t)) - vs[i]!) <=
            tolerance(name),
        )
      )
        return `${name}={${writeKeys(authored)}}`;
    }
    return `${name}={[${keys.map(([t, v]) => `{ at: ${sec(Math.max(0, t))}, value: ${val(v)} }`).join(", ")}]}`;
  }

  /** A CSS colour as [r, g, b, a] (0–255, alpha 0–1); null for one this cannot read. */
  function rgba(c: string): [number, number, number, number] | null {
    const hex = /^#([0-9a-f]{3,8})$/i.exec(c.trim())?.[1];
    if (hex) {
      const full = hex.length <= 4 ? [...hex].map((x) => x + x).join("") : hex;
      const [r, g, b] = [0, 2, 4].map((i) =>
        parseInt(full.slice(i, i + 2), 16),
      ) as [number, number, number];
      return [
        r,
        g,
        b,
        full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1,
      ];
    }
    const m = /^rgba?\(([^)]*)\)$/i.exec(c.trim())?.[1];
    if (m) {
      const [r, g, b, a = "1"] = m.split(/[\s,/]+/).filter(Boolean);
      return [
        Number(r),
        Number(g),
        Number(b),
        a.endsWith("%") ? parseFloat(a) / 100 : Number(a),
      ];
    }
    if (c === "transparent" || c === "none") return [0, 0, 0, 0];
    return null;
  }

  /** A colour attribute over frames: one value, or colour keys where it changes (null when it never shows). */
  function colorAttr(
    name: string,
    f: (n: number) => string | undefined,
    n0: number,
    n1: number,
    fps: number,
    t0: number,
    token?: { ref: string; value: string } | null,
  ): string | null {
    // a colour token drawn the whole time is written as the token, which the engine reads in light and dark
    if (token) {
      let same = true;
      for (let n = n0; n <= n1 && same; n++) same = f(n) === token.value;
      if (same) return `${name}=${attr_(token.ref)}`;
    }
    const vs: (string | undefined)[] = [];
    for (let n = n0; n <= n1; n++) vs.push(f(n));
    const first = vs[0];
    if (vs.every((v) => v === first))
      return first && first !== "none" && first !== "transparent"
        ? `${name}=${attr_(first)}`
        : null;
    const cs = vs.map((v) => rgba(v ?? "transparent"));
    if (cs.some((c) => !c)) return first ? `${name}=${attr_(first)}` : null;
    const ts = vs.map((_, i) => (n0 + i) / fps - t0);
    // keys where any channel needs one
    const keep = new Set<number>([0, vs.length - 1]);
    for (let ch = 0; ch < 4; ch++)
      for (const [t] of simplify(
        ts,
        cs.map((c) => c![ch]! / (ch === 3 ? 1 / 255 : 1)),
        1,
      ))
        keep.add(ts.indexOf(t));
    const keys = [...keep]
      .sort((a, b) => a - b)
      .map((i) => {
        const [r, g, b, a] = cs[i]!;
        return `{ at: ${sec(Math.max(0, ts[i]!))}, value: "rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})" }`;
      });
    return `${name}={[${keys.join(", ")}]}`;
  }

  class Writer {
    lines: string[] = [];
    imports = new Map<string, string>();
    missing: Missing[] = [];
    c: Compiled;
    /** the composition it writes (its file under compositions/) */
    name: string;
    constructor(c: Compiled, name: string) {
      this.c = c;
      this.name = name;
    }
    line(depth: number, s: string) {
      this.lines.push("  ".repeat(depth) + s);
    }
    import(tag: string, file: string) {
      this.imports.set(tag, file);
      return tag;
    }
  }

  const written = new Map<string, string>();

  /** The file with its dark translucent layers raised to the stage's look (engine/stage-look.ts) and each group of shapes
   * written as a layer with its Draw and Output (engine/explicit.ts), printed as live sync prints it. A file the tree
   * cannot read (two siblings with one id) is written as it is; lint says why. */
  function explicit(text: string, c: Compiled): string {
    let tree;
    try {
      tree = parseTsx(text);
    } catch {
      return text;
    }
    const colourOf = (v: string) => {
      const r: unknown = resolve(v, c.tokens, theme);
      return typeof r === "string" ? r : undefined;
    };
    const looked = stageLook(tree, colourOf);
    // written in today's format (core/tsx-migrate.ts): every layer with its own time, a text standing where the stage
    // stood it
    const timed = migrateFrom(looked, FIRST_FORMAT).tree;
    // the form before this one, which test/explicit-frames.test.ts draws to compare
    const after = o.groups ? timed : explicitLayers(timed);
    return JSON.stringify(after) === JSON.stringify(tree)
      ? text
      : printTree(after);
  }

  /**
   * What a composition plays, as the stage plays it: the sounds core collects (core/core.ts meta.sounds: its audio
   * audio elements, each placed, trimmed, faded and at its volume or keyframed gain; a video plays its own, written on
   * its <Video>, so it is left out here). Each is written at its
   * time in the composition, for as long as it plays, `offset` seconds into its file, and a keyframed volume as keys
   * joined by straight lines (as a mixer joins core's gain points). A nested composition's sounds are in its own file,
   * heard through its instance, so only the composition's own (those with an element's id) are written here.
   */
  function sounds(w: Writer, depth: number) {
    const els = rawDoc(w.name)?.elements;
    const top = new Set(
      (Array.isArray(els) ? els : []).map(
        (e: Record<string, unknown>) => e?.id,
      ),
    );
    // the elements inside a group that is off, solo or muted, whose switches a sound written at the top does not reach
    const under = new Set<string>();
    const walk = (list: unknown, switched: boolean) => {
      for (const e of Array.isArray(list)
        ? (list as Record<string, any>[])
        : []) {
        if (switched && typeof e?.id === "string") under.add(e.id);
        walk(e?.elements, switched || !!(e?.off || e?.solo || e?.muted));
      }
    };
    walk(els, false);
    for (const s of w.c.meta.sounds ?? []) {
      if (!s.id || s.video) continue;
      const from = w.lines.length;
      sound(w, s, depth);
      // its element's switches; solo only among the elements it was solo among, the composition's own
      const own = switchAttrs(w, s.id, rawElement(w.name, s.id)).filter(
        (a) => !a.startsWith("solo=") || top.has(s.id),
      );
      if (under.has(s.id))
        w.missing.push({
          id: s.id,
          why: "its sound is written at the composition's top, where the switches of the groups that hold it do not reach",
        });
      switchOn(w, from, s.id, own);
    }
  }

  /** One sound, at its time in the composition, for as long as it plays, `offset` seconds into its file. */
  function sound(
    w: Writer,
    s: NonNullable<Compiled["meta"]["sounds"]>[number],
    depth: number,
  ) {
    const at = s.at ?? 0;
    const time = [
      `start={${sec(at)}}`,
      ...(s.dur !== undefined && Number.isFinite(s.dur)
        ? [`duration={${sec(s.dur)}}`]
        : []),
    ];
    const level = (v: number) => num(Math.max(0, Math.min(10, v)));
    const volume = s.gain?.length
      ? `volume={[${s.gain.map(([t, v]) => `{ at: ${sec(Math.max(0, t))}, value: ${level(v)} }`).join(", ")}]}`
      : s.volume !== undefined && s.volume !== 1
        ? `volume={${level(s.volume)}}`
        : "";
    const a = [
      `src=${attr_(media(s.src))}`,
      s.in ? `offset={${sec(Math.max(0, s.in))}}` : "",
      volume,
      s.fadeIn ? `fadeIn={${sec(s.fadeIn)}}` : "",
      s.fadeOut ? `fadeOut={${sec(s.fadeOut)}}` : "",
    ].filter(Boolean);
    w.line(depth, `<Group id=${attr_(`${s.id}@time`)} ${time.join(" ")}>`);
    w.line(depth + 1, `<Audio id=${attr_(s.id!)} ${a.join(" ")} />`);
    w.line(depth, "</Group>");
  }

  /** One composition as a file; its nested compositions first. Answers the component name it is imported by. */
  function convert(name: string, c: Compiled): string {
    const file = `${name}.tsx`;
    if (written.has(name)) return written.get(name)!;
    written.set(name, tagOf(name));
    const w = new Writer(c, name);
    const g0 = c.groups.find((g) => g.parent === null)!;
    // the film itself paints the surface when it names no ground, as it always did (core/ground.ts); one inside it paints
    // only what it names
    const ground =
      name === composition ? groundOf(c.meta.background) : c.meta.background;
    const bg = engineToken(ground, c) ?? resolve(ground, c.tokens, theme);
    const fps = c.meta.fps;
    const tracked = isTrackComposition(c.doc);
    w.line(
      1,
      `<Composition id=${attr_(name)}${tracked ? ' timeline="tracks"' : ""} width={${c.meta.width}} height={${c.meta.height}} fps={${fps}} duration={${sec(c.frames / fps)}}${typeof bg === "string" ? ` background=${attr_(bg)}` : ""}${look}>`,
    );
    group(w, g0, 2);
    // a track composition's sounds are clips on its tracks (tracks)
    if (!tracked) sounds(w, 2);
    w.line(1, "</Composition>");
    const head = [
      `// Converted by engine/convert.ts from ${o.from}, composition "${name}". Do not edit; edit the source and convert again.`,
      ...[...w.imports].map(([tag, f]) => `import ${tag} from ${str(f)};`),
      "",
      "export default (",
      ...w.lines,
      ");",
      "",
    ];
    fs.writeFileSync(path.join(out, file), explicit(head.join("\n"), c));
    report.push(...w.missing.map((m) => ({ composition: name, ...m })));
    return tagOf(name);
  }

  /** Each composition file's elements by id, as written (their own props and anim, not compiled). */
  const rawDocs = new Map<string, Record<string, any> | undefined>();
  /** A composition file as written: the switches, tracks and names compile leaves out. */
  function rawDoc(name: string): Record<string, any> | undefined {
    if (!rawDocs.has(name)) {
      const f = path.join(dir, "compositions", `${name}.json`);
      rawDocs.set(
        name,
        fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : undefined,
      );
    }
    return rawDocs.get(name);
  }
  const rawElements = new Map<string, Map<string, Record<string, any>>>();
  function rawElement(
    name: string,
    id: string,
  ): Record<string, any> | undefined {
    if (!rawElements.has(name)) {
      const byId = new Map<string, Record<string, any>>();
      const walk = (els: unknown) => {
        for (const e of Array.isArray(els)
          ? (els as Record<string, any>[])
          : []) {
          if (typeof e?.id === "string" && !byId.has(e.id)) byId.set(e.id, e);
          walk(e?.elements);
        }
      };
      walk(rawDoc(name)?.elements);
      rawElements.set(name, byId);
    }
    return rawElements.get(name)!.get(id);
  }

  /** What the engine places itself (where, how large, turned, faded, blurred, in depth): left out of a baked picture. */
  const PLACED = new Set([
    "x",
    "y",
    "z",
    "scale",
    "scaleX",
    "scaleY",
    "rotate",
    "rotateX",
    "rotateY",
    "rotateZ",
    "opacity",
    "blur",
    "skewX",
    "skewY",
    "motionBlur",
  ]);

  /**
   * A project's own component, which the converter does not translate: an <Html> element the outside renderer draws
   * (docs/decisions/gpu-engine.md#browser-content). For now its frames are baked by the stage, the component alone in its
   * own box with only its own attributes moving, into out/baked/<hash>/ (kept: the same component, attributes and
   * frames are not drawn twice); the engine places, fades and films the picture as it does any other.
   */
  function html(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    n0: number,
    n1: number,
  ) {
    if (o.live && liveHtml(w, l, depth, place, n0, n1)) return;
    const raw = rawElement(w.name, l.id);
    const props = (raw?.props ?? l.props) as Record<string, any>;
    const W = Math.max(1, Math.round(Number(props.w) || 100)),
      H = Math.max(1, Math.round(Number(props.h) || 100));
    const frames = n1 - n0 + 1;
    const fps = w.c.meta.fps;
    // a box that grows (a shape that carries a cut grows into what it becomes) is baked on a canvas of its largest size,
    // the component centred in it at each frame's size as the stage lays it out; the engine centres the canvas where the
    // box's centre is. A box that keeps its size is baked as before, so its frames are not baked again.
    let CW = W,
      CH = H;
    for (let n = n0; n <= n1; n++) {
      const at = layerProps(l, n / fps - l.start, w.c, theme) as Record<
        string,
        unknown
      >;
      CW = Math.max(CW, Math.ceil(Number(at.w) || 0));
      CH = Math.max(CH, Math.ceil(Number(at.h) || 0));
    }
    const own = Object.fromEntries(
      Object.entries(props).filter(([k]) => !PLACED.has(k)),
    );
    const element = {
      id: "html",
      type: l.type,
      props: { ...own, x: CW / 2, y: CH / 2, w: W, h: H },
      anim: ((raw?.anim ?? []) as { prop: string }[]).filter(
        (a) => !PLACED.has(a.prop),
      ),
      start: "0f",
      end: `${frames}f`,
    };
    const bake = {
      version: 2,
      meta: {
        width: CW,
        height: CH,
        fps,
        duration: frames / fps,
        background: "transparent",
        theme,
      },
      elements: [element],
    };
    // what the page is made of besides the element: a component's folder, a kept site's piece
    const tag = String(props.tag);
    const folder =
      l.type === "component" ? path.join(dir, "components", tag) : null;
    const sources = folder
      ? fs
          .readdirSync(folder)
          .sort()
          .map((f) => {
            const file = path.join(folder, f);
            return fs.statSync(file).isFile()
              ? (fs.readFileSync(file) as Uint8Array)
              : new Uint8Array(0);
          })
      : l.type === "html" &&
          props.src &&
          fs.existsSync(path.join(dir, String(props.src)))
        ? [fs.readFileSync(path.join(dir, String(props.src))) as Uint8Array]
        : [];
    const h = sha256
      .create()
      .update(new TextEncoder().encode(JSON.stringify(bake)));
    for (const s of sources) h.update(s);
    const hash = bytesToHex(h.digest()).slice(0, 16);
    const into = path.join(path.resolve(dir), "out/baked", hash);
    if (!fs.existsSync(path.join(into, "done")))
      bakes.push({ composition: bake, into, frames });
    w.line(
      depth,
      `<Html id=${attr_(l.id)} ${place.join(" ")} w={${CW}} h={${CH}}${folder ? ` src=${attr_(`components/${tag}`)}` : ""} frames=${attr_(path.relative(out, path.join(into, "f{n}.png")))} />`,
    );
  }

  /**
   * A project's own component drawn live (`--live-components`): an <Html> page the outside renderer draws at export
   * (docs/decisions/html-pages.md), no frames baked. The page is components/<tag>/index.html beside the converted film:
   * the component's module and runtime/component-host.ts, which draws it with renderAt as the stage does. Its props are
   * the element's `param:<name>` attributes, as the stage types them at each frame: a number or a boolean (0/1) keyed
   * where it moves, a colour keyed or not, a string, an array or object as JSON. False (baked instead) when a prop the
   * page cannot be given moves: a string or an array that changes, or a name that is not one.
   */
  function liveHtml(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    n0: number,
    n1: number,
  ): boolean {
    const c = w.c,
      fps = c.meta.fps;
    const raw = rawElement(w.name, l.id);
    const props0 = (raw?.props ?? l.props) as Record<string, any>;
    const W = Math.max(1, Math.round(Number(props0.w) || 100)),
      H = Math.max(1, Math.round(Number(props0.h) || 100));
    const tag = String(props0.tag);
    const schemaFile = path.join(dir, "components", tag, "schema.json");
    const schema =
      (fs.existsSync(schemaFile)
        ? JSON.parse(fs.readFileSync(schemaFile, "utf8")).properties
        : null) ?? {};
    const mine = {
      name: tag,
      props: schema,
      defaults: Object.fromEntries(
        Object.entries(schema).map(([k, p]) => [
          k,
          (p as { default?: unknown }).default,
        ]),
      ),
    };
    // the element's own time: frame n of it is n / fps seconds in
    const at = new Map<number, Record<string, unknown>>();
    const P = (n: number) =>
      at.get(n) ??
      (at.set(
        n,
        typedProps(
          mine as never,
          layerProps(l, n / fps - l.start, c, theme),
          c.tokens,
          theme,
        ),
      ),
      at.get(n)!);
    const keys = new Set<string>();
    for (let n = n0; n <= n1; n++)
      for (const k of Object.keys(P(n))) keys.add(k);
    const params: string[] = [];
    const t0 = n0 / fps;
    // the box's size, keyed where it moves (a shape that carries a cut grows into what it becomes): the page is laid
    // out at each frame's size, as the stage lays the component out in its box
    const L = new Map<number, Record<string, unknown>>();
    const size = (k: "w" | "h", fallback: number) => (n: number) => {
      if (!L.has(n))
        L.set(
          n,
          layerProps(l, n / fps - l.start, c, theme) as Record<string, unknown>,
        );
      return Math.max(1, Number(L.get(n)![k]) || fallback);
    };
    const box = [
      attr("w", size("w", W), n0, n1, fps, t0) ?? `w={${W}}`,
      attr("h", size("h", H), n0, n1, fps, t0) ?? `h={${H}}`,
    ];
    for (const k of [...keys].sort()) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) return false;
      const vs: unknown[] = [];
      for (let n = n0; n <= n1; n++) vs.push(P(n)[k]);
      const first = vs[0];
      const same = vs.every((v) => JSON.stringify(v) === JSON.stringify(first));
      if (same && JSON.stringify(first) === JSON.stringify(mine.defaults[k]))
        continue;
      if (first === undefined || first === null) continue;
      const name = `param:${k}`;
      if (vs.every((v) => typeof v === "number" || typeof v === "boolean")) {
        const a = attr(name, (n) => Number(P(n)[k]), n0, n1, fps, t0);
        if (a) params.push(a);
      } else if (vs.every((v) => typeof v === "string" && rgba(v))) {
        const a = colorAttr(name, (n) => String(P(n)[k]), n0, n1, fps, t0);
        if (a) params.push(a);
      } else if (!same) return false;
      else {
        // text, or JSON: a template literal, so a `{` in it is not read as a token
        const text = typeof first === "string" ? first : JSON.stringify(first);
        params.push(
          `${name}={\`${text.replace(/[\\`$]/g, (m) => "\\" + m)}\`}`,
        );
      }
    }
    const seed = Number(props0.seed);
    if (seed) params.push(`param:__seed={${seed}}`);
    try {
      hostPage(
        tag,
        c,
        params.map((a) => a.slice("param:".length, a.indexOf("="))),
      );
    } catch (e) {
      throw new Error(
        `${w.name}/${l.id}: cannot preserve component <${tag}>: ${e instanceof Error ? e.message : String(e)}`,
        { cause: e },
      );
    }
    w.line(
      depth,
      `<Html id=${attr_(l.id)} ${place.join(" ")} ${box.join(" ")} src=${attr_(`components/${tag}/index.html`)} ${params.join(" ")} />`,
    );
    return true;
  }

  /**
   * A code or html element as a page the outside renderer draws (docs/decisions/html-pages.md), written to
   * pages/<composition>-<id>/index.html beside the converted film. The engine's page clock (engine/src/outside/shim.js)
   * stands in for the stage's (runtime/code.ts): the same virtual rAF, timers, Date and animations, at the element's own
   * time. A code page also gets what the stage gives it: MOGA_CODE (its size, seed, theme, the colour tokens, its
   * params and time), Math.random seeded as the stage seeds it, its own seek(t, params) or renderAt waited for, and its
   * `drive` (clock: stepped even with a seek). An html element is its kept site's piece (`src`), scaled to the box's
   * width and revealed block by block by `build`, as the stage lays it out (runtime/runtime.ts). Its corners are a mask
   * of the box; a code page's `start` holds its time at 0 until then.
   */
  function page(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const P = (n: number) =>
      layerProps(l, n / fps - l.start, c, theme) as Record<string, any>;
    const p0 = P(n0);
    const W = Math.max(1, Math.round(Number(p0.w) || 100)),
      H = Math.max(1, Math.round(Number(p0.h) || 100));
    if (l.type === "html" && !p0.src) {
      why_(w, l, "an html element with no src: the stage draws nothing for it");
      return;
    }
    if (l.type === "html" && !Number(p0.h))
      why_(
        w,
        l,
        "an html element with no height: the stage sizes it to its piece",
      );
    const folder = path.join(
      out,
      "pages",
      `${w.name}-${l.id}`.replace(/[^\w.-]+/g, "_"),
    );
    const base = path.relative(folder, path.resolve(dir)) + "/";
    const vary = (k: string) =>
      [...Array(n1 - n0 + 1).keys()].some(
        (j) => JSON.stringify(P(n0 + j)[k]) !== JSON.stringify(p0[k]),
      );
    for (const k of ["drive", "seed", "html", "src"])
      if (vary(k)) why_(w, l, `its ${k} changes over time (kept at its first)`);
    const attrs: string[] = [];
    // what the page declares it may be keyed by (its application/moga+json block): every param:* written below
    const declared: Record<
      string,
      { type: "number" | "color" | "string"; default: unknown }
    > = {};
    let text: string;
    if (l.type === "code") {
      const colors: Record<string, string> = {};
      for (const [k, tok] of Object.entries(c.tokens))
        if (tok.type === "color")
          colors[k] = String(
            theme === "dark" && tok.dark ? tok.dark : tok.value,
          );
      const drive = ["seek", "adapter", "clock"].includes(String(p0.drive))
        ? String(p0.drive)
        : "auto";
      const cfg = {
        fps,
        width: W,
        height: H,
        seed: Number(p0.seed) || 1,
        drive,
        theme,
        colors,
      };
      text = codePage(String(p0.html ?? ""), cfg, base);
      // its params as the page reads them, keyed like any prop
      const names = new Set<string>();
      for (let n = n0; n <= n1; n++)
        for (const k of Object.keys(P(n)))
          if (k.startsWith("param:")) names.add(k);
      for (const k of [...names].sort()) {
        if (!/^param:[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
          why_(w, l, `its ${k} is no name a page can read`);
          continue;
        }
        const vs = [...Array(n1 - n0 + 1).keys()].map((j) => P(n0 + j)[k]);
        const name = k.slice("param:".length);
        if (vs.every((v) => typeof v === "number" || typeof v === "boolean")) {
          declared[name] = { type: "number", default: Number(vs[0]) };
          attrs.push(attr(k, (n) => Number(P(n)[k]), n0, n1, fps, t0) ?? "");
        } else if (vs.every((v) => typeof v === "string" && rgba(v))) {
          declared[name] = { type: "color", default: String(vs[0]) };
          attrs.push(
            colorAttr(k, (n) => String(P(n)[k]), n0, n1, fps, t0) ?? "",
          );
        } else {
          if (vs.some((v) => JSON.stringify(v) !== JSON.stringify(vs[0])))
            why_(w, l, `its ${k} changes over time (kept at its first)`);
          const t = typeof vs[0] === "string" ? vs[0] : JSON.stringify(vs[0]);
          declared[name] = { type: "string", default: t };
          attrs.push(`${k}={\`${t.replace(/[\\`$]/g, (m) => "\\" + m)}\`}`);
        }
      }
    } else {
      const src = String(p0.src);
      const piece = fs.existsSync(path.join(dir, src))
        ? (fs.readFileSync(path.join(dir, src), "utf8") as string)
        : "";
      if (!piece) why_(w, l, `its piece ${src} is not in the project`);
      text = htmlPage(
        piece.replace(/(["(])\/sites\//g, `$1${base}sites/`),
        c.meta.fonts ?? [],
        base,
        W,
        Number(p0.h) || 0,
      );
      for (const k of ["build", "buildGap"]) {
        if (p0[k] === undefined && !vary(k)) continue;
        declared[k] = { type: "number", default: k === "buildGap" ? 0.12 : -1 };
        attrs.push(
          attr(
            `param:${k}`,
            (n) => Number(P(n)[k] ?? (k === "buildGap" ? 0.12 : -1)),
            n0,
            n1,
            fps,
            t0,
          ) ?? `param:${k}={${num(Number(p0[k]))}}`,
        );
      }
    }
    if (
      Object.keys(declared).length &&
      /<script\s+type=["']application\/moga\+json["']/i.test(text)
    )
      why_(
        w,
        l,
        "its page declares its own parameters: its params are passed only as far as that declaration names them",
      );
    fs.writeFileSync(path.join(folder, "index.html"), declare(text, declared));
    const src = `src=${attr_(path.relative(out, path.join(folder, "index.html")))}`;
    // its size as the stage gives it at each frame (a page shown at another size loads again at that size)
    const side = (k: "w" | "h", first: number) =>
      attr(
        k,
        (n) => Math.max(1, Math.round(Number(P(n)[k]) || first)),
        n0,
        n1,
        fps,
        t0,
      ) ?? `${k}={${first}}`;
    const box = `${side("w", W)} ${side("h", H)}`;
    const start = l.type === "code" ? Number(p0.start) || 0 : 0;
    const radius = Number(p0.radius) || 0;
    let d = depth;
    const open: string[] = [];
    if (radius || start) {
      w.line(
        d,
        `<Group id=${attr_(l.id)} ${place.join(" ")}${radius ? ' mask="alpha"' : ""}>`,
      );
      open.push("</Group>");
      if (radius)
        w.line(
          d + 1,
          `<Rect id="corners" ${box} radius={${num(Math.min(radius, W / 2, H / 2))}} fill="#fff" />`,
        );
      d++;
      if (start) {
        // its page holds its first frame until its start (scene seconds), then plays from 0
        w.line(d, `<Group id="clock" time={(t) => max(t - ${sec(start)}, 0)}>`);
        open.push("</Group>");
        d++;
      }
      w.line(
        d,
        `<Html id="page" ${[box, src, ...attrs].filter(Boolean).join(" ")} />`,
      );
    } else
      w.line(
        d,
        `<Html id=${attr_(l.id)} ${[...place, box, src, ...attrs].filter(Boolean).join(" ")} />`,
      );
    for (const close of open.reverse()) w.line(--d, close);
  }
  const why_ = (w: Writer, l: CompiledLayer, why: string) =>
    w.missing.push({ id: l.id, why });

  /** components/<tag>/ beside the converted film, once a conversion: the page, the component's module and the host. */
  const hosted = new Map<string, Set<string>>();
  function hostPage(tag: string, c: Compiled, used: string[]) {
    const into = path.join(out, "components", tag);
    const names = hosted.get(tag) ?? new Set<string>();
    const before = names.size;
    for (const n of used) names.add(n);
    if (hosted.has(tag) && names.size === before) return;
    const first = !hosted.has(tag);
    hosted.set(tag, names);
    fs.mkdirSync(into, { recursive: true });
    if (first) {
      fs.writeFileSync(path.join(into, "component.js"), host.moduleCode(tag));
      fs.writeFileSync(path.join(into, "host.js"), host.hostJs());
    }
    const schemaFile = path.join(dir, "components", tag, "schema.json");
    const props: Record<string, { type?: string; default?: unknown }> =
      (fs.existsSync(schemaFile)
        ? JSON.parse(fs.readFileSync(schemaFile, "utf8")).properties
        : null) ?? {};
    // the parameters it declares (docs/decisions/html-pages.md): every prop of its schema and every one an element
    // passes; a number or a boolean (0/1) as a number, anything else as text (a colour passed to text arrives as hex)
    const declared: Record<string, { type: string; default: unknown }> = {};
    for (const k of [...new Set([...Object.keys(props), ...names])].sort()) {
      if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k)) continue;
      const p = props[k],
        d = p?.default;
      declared[k] =
        p?.type === "number" || p?.type === "boolean" || k === "__seed"
          ? {
              type: "number",
              default: typeof d === "number" ? d : d === true ? 1 : 0,
            }
          : {
              type: "string",
              default:
                typeof d === "string"
                  ? d
                  : d === undefined
                    ? ""
                    : JSON.stringify(d),
            };
    }
    const repo = path.join(here, "..");
    const rel = (f: string) =>
      o.pageStyles === "stage"
        ? "/" + f
        : path.relative(into, path.join(repo, f));
    const faces = [
      "roboto/400",
      "roboto/500",
      "roboto/600",
      "roboto/700",
      "roboto/800",
      "noto-sans-sc/400",
      "noto-sans-sc/500",
      "noto-sans-sc/600",
      "noto-sans-sc/700",
      "noto-sans-sc/800",
      "noto-serif/400",
      "noto-serif/500",
      "jetbrains-mono/400",
      "jetbrains-mono/500",
    ];
    const styles = Array.isArray(o.pageStyles)
      ? o.pageStyles
      : [
          ...faces.map((f) => rel(`node_modules/@fontsource/${f}.css`)),
          rel("runtime/m3e.css"),
        ];
    const config = {
      tag,
      props,
      theme,
      tokens: c.tokens,
      project: path.relative(into, path.resolve(dir)) + "/",
    };
    const page = `<!doctype html>
<!-- <${tag}> drawn live by the engine's outside renderer: written by engine/convert.ts --live-components -->
<html>
  <head>
    <meta charset="utf-8" />
${styles.map((href) => `    <link rel="stylesheet" href="${href.replace(/"/g, "&quot;")}" />`).join("\n")}
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { width: 100%; height: 100%; overflow: hidden; background: transparent; }
      #stage { position: absolute; left: 0; top: 0; width: var(--moga-width, 100%); height: var(--moga-height, 100%); color: #000; font-family: Roboto, 'Noto Sans SC', 'Noto Color Emoji', sans-serif; }
    </style>
    <script type="application/moga+json">${JSON.stringify({ params: declared }).replace(/</g, "\\u003c")}</script>
    <script type="application/json" id="moga-host">${JSON.stringify(config).replace(/</g, "\\u003c")}</script>
    <script type="module" src="host.js"></script>
  </head>
  <body><div id="stage"></div></body>
</html>
`;
    fs.writeFileSync(path.join(into, "index.html"), page);
  }

  /** A group's camera and elements, painted in order. */
  function group(w: Writer, g: CompiledGroup, depth: number) {
    const c = w.c,
      fps = c.meta.fps;
    const n0 = g.startFrame,
      n1 = Math.max(n0, g.endFrame - 1);
    // a scene filmed in depth films a container of its own: the ground its parent paints beside it stays still and under
    // it (a fixed ground would be drawn in front of everything a camera in depth films)
    const shot = g.parent !== null && deep(w, g);
    if (shot) w.line(depth++, `<Group id=${attr_(`${g.id}-shot`)}>`);
    if (g.camera) {
      const cam = g.camera;
      // every attribute below reads the same frame's props, so each frame's are worked out once
      const props = new Map<number, Record<string, any>>();
      const p = (n: number) => {
        let v = props.get(n);
        if (!v)
          props.set(
            n,
            (v = cameraProps(cam, n / fps - g.start, n / fps, c, theme)),
          );
        return v;
      };
      // a focus that follows an element ("@hero") is that element's depth when it starts there (checked on every frame
      // below, as all authored keys are), until it is written as a live key reading depthOf("id")
      const zOf = (v: unknown, at: number) => {
        const id = typeof v === "string" ? FOCUS_REF.exec(v)?.[1] : undefined;
        return id === undefined ? v : (zAt(c, id, at) ?? 0);
      };
      const keyed: CompiledLayer = focusRefs(cam).length
        ? {
            ...cam,
            props: {
              ...cam.props,
              focus: zOf(
                cam.props.focus,
                g.start,
              ) as CompiledLayer["props"][string],
            },
            anim: cam.anim.map((s) =>
              s.prop === "focus"
                ? {
                    ...s,
                    from: zOf(s.from, g.start + s.at) as typeof s.from,
                    to: zOf(s.to, g.start + s.at + (s.dur ?? 0)) as typeof s.to,
                  }
                : s,
            ),
          }
        : cam;
      // its keys as the author wrote them, when they draw every frame as core does
      const C = (k: string, d: number, f: Track) =>
        attr(
          k,
          f,
          n0,
          n1,
          fps,
          g.start,
          d,
          authoredKeys(keyed, k, c, theme, g.start),
        );
      // the engine's camera stands at its eye, `lens` in front of core's z (life size at z 0), and focuses a distance
      // ahead of that eye (docs/decisions/camera.md, points 2 and 4); the authored keys carry over when the lens holds
      const lens = (n: number) => Number(p(n).lens) || 0;
      let held: number | null = lens(n0);
      for (let n = n0; n <= n1 && held !== null; n++)
        if (lens(n) !== held) held = null;
      const eye = (n: number) => (Number(p(n).z) || 0) + lens(n);
      // how far in front of the lens it focuses: never behind it (the engine takes no distance below 0)
      const focusAt = (n: number) =>
        Math.max(0, eye(n) - (Number(p(n).focus) || 0));
      const zKeys =
        held === null
          ? null
          : (authoredKeys(keyed, "z", c, theme, g.start)?.map((k) => ({
              ...k,
              value: k.value + held!,
            })) ?? null);
      const a = [
        C("x", 0, (n) => Number(p(n).x) || 0),
        C("y", 0, (n) => Number(p(n).y) || 0),
        attr("z", eye, n0, n1, fps, g.start, held ?? undefined, zKeys),
        C("lens", 0, lens),
        C("zoom", 1, (n) => (p(n).zoom === undefined ? 1 : Number(p(n).zoom))),
        C("roll", 0, (n) => Number(p(n).roll) || 0),
        C("aperture", 0, (n) => Number(p(n).aperture) || 0),
        attr(
          "focusDistance",
          focusAt,
          n0,
          n1,
          fps,
          g.start,
          held ?? undefined,
          null,
        ),
      ].filter(Boolean);
      // a focus at or behind the lens: the stage blurs everything as far as it blurs (core/depth.ts lensBlur), which no
      // distance the engine takes says
      for (let n = n0; n <= n1; n++)
        if (
          Number(p(n).aperture) > 0 &&
          eye(n) - (Number(p(n).focus) || 0) <= 0
        ) {
          w.missing.push({
            id: cam.id,
            why: "a focus at or behind the lens, where the stage blurs everything",
          });
          break;
        }
      const shutter = Number(p(n0).motionBlur) || 0;
      if (shutter) a.push(`shutter={${num(shutter)}}`);
      const live = liveFocus(c, cam, g, n0, n1, eye, focusAt);
      const at = w.lines.length;
      w.line(depth, `<Camera id="camera" ${a.join(" ")} />`);
      if (live) {
        children(w, g, depth);
        // every element it reads is written once under the camera's container, where the engine's depthOf finds it
        const beside = live.ids.every(
          (id) =>
            w.lines
              .slice(at + 1)
              .filter(
                (l) =>
                  l.trimStart().startsWith("<") &&
                  l.includes(` id=${attr_(id)}`),
              ).length === 1,
        );
        if (beside) {
          const rest = a.filter((x) => !x?.startsWith("focusDistance="));
          w.lines[at] =
            "  ".repeat(depth) +
            `<Camera id="camera" ${[...rest, `focusDistance={${live.keys}}`].join(" ")} />`;
        }
        if (shot) w.line(depth - 1, "</Group>");
        return;
      }
    }
    children(w, g, depth);
    if (shot) w.line(depth - 1, "</Group>");
  }

  /** Whether a group's camera films in depth (a lens on any of its frames) rather than flat. */
  function deep(w: Writer, g: CompiledGroup) {
    if (!g.camera) return false;
    const fps = w.c.meta.fps;
    for (let n = g.startFrame; n <= Math.max(g.startFrame, g.endFrame - 1); n++)
      if (
        Number(
          cameraProps(g.camera, n / fps - g.start, n / fps, w.c, theme).lens,
        ) > 0
      )
        return true;
    return false;
  }

  /**
   * A camera whose focus follows elements all along ("@title", then a pull to "@hero"), as live keys reading
   * depthOf("id") on each frame (docs/decisions/camera.md, point 4a): its keys as authored, each element's key reading
   * where it is, when they draw every frame as core does. Null when any focus is a number or the keys draw otherwise.
   */
  function liveFocus(
    c: Compiled,
    cam: CompiledLayer,
    g: CompiledGroup,
    n0: number,
    n1: number,
    eye: (n: number) => number,
    drawn: (n: number) => number,
  ) {
    const segs = cam.anim.filter((s) => s.prop === "focus");
    const values = [
      segs.length && segs[0]!.from !== undefined
        ? segs[0]!.from
        : cam.props.focus,
      ...segs.flatMap((s) => [s.from, s.to]),
    ].filter((v) => v !== undefined);
    const refs = values.map((v) =>
      typeof v === "string" ? FOCUS_REF.exec(v)?.[1] : undefined,
    );
    if (!values.length || refs.some((r) => r === undefined)) return null;
    const ids = [...new Set(refs as string[])];
    // each element stands in as a number no depth has, then reads where it is
    const stand = (id: string) => 1e9 + ids.indexOf(id);
    const as = (v: unknown) =>
      (typeof v === "string"
        ? stand(FOCUS_REF.exec(v)![1]!)
        : v) as CompiledLayer["props"][string];
    const keyed: CompiledLayer = {
      ...cam,
      props: { ...cam.props, focus: as(cam.props.focus) },
      anim: cam.anim.map((s) =>
        s.prop === "focus"
          ? {
              ...s,
              from:
                s.from === undefined
                  ? undefined
                  : (as(s.from) as typeof s.from),
              to: as(s.to) as typeof s.to,
            }
          : s,
      ),
    };
    const keys = authoredKeys(keyed, "focus", c, theme, g.start);
    if (!keys) return null;
    const fps = c.meta.fps;
    for (let n = n0; n <= n1; n++) {
      const now: Key[] = keys.map((k) =>
        k.value >= 1e9
          ? {
              ...k,
              value: eye(n) - (zAt(c, ids[k.value - 1e9]!, n / fps) ?? 0),
            }
          : k,
      );
      if (
        Math.abs(sampleKeys(now, n / fps - g.start) - drawn(n)) >
        tolerance("focusDistance")
      )
        return null;
    }
    let text = writeKeys(keys);
    ids.forEach(
      (id, i) =>
        (text = text.replaceAll(
          `value: ${1e9 + i}`,
          `value: depthOf(${str(id)})`,
        )),
    );
    return { ids, keys: text };
  }

  /**
   * A composition element placed in its parent (core/placement.ts: x, y, rotate, scale, opacity and its anchor, each
   * possibly keyed), as the stage places its frame (runtime/transitions.ts applyGroupLook): the frame's point at the
   * anchor goes to (x, y), turned and scaled about it, and the whole frame, transitions included, faded as one. In the
   * engine's terms a group at (x, y) turned and scaled, holding one at (−anchorX, −anchorY) that `inner` draws in.
   */
  function placed(
    w: Writer,
    g: CompiledGroup,
    sub: CompiledGroup,
    depth: number,
    inner: (depth: number) => void,
  ) {
    const c = w.c,
      fps = c.meta.fps,
      W = c.meta.width,
      H = c.meta.height;
    if (deep(w, g)) {
      // in a depth space the stage lays the frame out as a flat plane at life size, which this does not write yet
      w.missing.push({ id: sub.id, why: "group placement in a depth space" });
      return inner(depth);
    }
    // sampled to the parent's end: a scene plays on past its own under the next one's transition
    const n0 = sub.startFrame,
      n1 = Math.max(n0, g.endFrame - 1);
    const cache = new Map<number, Record<string, unknown>>();
    const P = (n: number) => {
      let p = cache.get(n);
      if (!p)
        cache.set(
          n,
          (p = layerProps(
            sub.transform!,
            n / fps - sub.start,
            c,
            theme,
          ) as Record<string, unknown>),
        );
      return p;
    };
    const N = (k: string, fallback: number) => (n: number) => {
      const v = Number(P(n)[k]);
      return Number.isFinite(v) ? v : fallback;
    };
    // an absent anchor is the frame's centre (runtime/props.ts anchorOffset)
    const anchor = (k: "anchorX" | "anchorY", half: number) => (n: number) =>
      P(n)[k] == null ? half : N(k, half)(n);
    const A = (name: string, f: Track, fallback?: number) =>
      attr(name, f, n0, n1, fps, g.start, fallback);
    const place = some([
      A("x", N("x", W / 2)),
      A("y", N("y", H / 2)),
      A("rotate", N("rotate", 0), 0),
      A("scale", N("scale", 1), 1),
      A("opacity", (n) => Math.max(0, Math.min(1, N("opacity", 1)(n))), 1),
    ]);
    w.line(depth, `<Group id=${attr_(`${sub.id}-place`)} ${place.join(" ")}>`);
    w.line(
      depth + 1,
      `<Group id=${attr_(`${sub.id}-anchor`)} ${some([A("x", (n) => -anchor("anchorX", W / 2)(n)), A("y", (n) => -anchor("anchorY", H / 2)(n))]).join(" ")}>`,
    );
    inner(depth + 2);
    w.line(depth + 1, "</Group>");
    w.line(depth, "</Group>");
  }

  /** What a group holds, painted in order: its ground, then its scenes and elements. */
  function children(w: Writer, g: CompiledGroup, depth: number) {
    const c = w.c;
    // a group under its own flat camera paints its ground over the whole frame, under what it holds and not moved by the
    // camera (its parent paints the ground of any other: one in depth or one with no camera, below)
    const ground =
      g.parent !== null && g.background && g.camera && !deep(w, g)
        ? resolve(g.background, c.tokens, theme)
        : undefined;
    if (typeof ground === "string" && ground !== "transparent")
      w.line(
        depth,
        `<Rect id=${attr_(`${g.id}-ground`)} fixed x={${num(c.meta.width / 2)}} y={${num(c.meta.height / 2)}} w={${c.meta.width}} h={${c.meta.height}} fill=${attr_(ground)} />`,
      );
    if (g.parent === null && isTrackComposition(c.doc))
      return tracks(w, g, depth);
    const layers = new Map(g.layers.map((l) => [l.id, l]));
    const groups = new Map(c.groups.map((x) => [x.id, x]));
    for (const ch of g.children) {
      if (ch.group) {
        const sub = groups.get(ch.group)!;
        switched(w, sub.id, () => scene(w, g, sub, depth));
      } else if (ch.layer) {
        const l = layers.get(ch.layer)!;
        switched(w, l.id, () => layer(w, l, g, depth));
      }
    }
  }

  /** A scene (a group element) in what holds it, on its own ground. */
  function scene(
    w: Writer,
    g: CompiledGroup,
    sub: CompiledGroup,
    depth: number,
  ) {
    const c = w.c;
    // a scene's own ground, as core paints it under its elements
    const bg =
      sub.background === undefined
        ? undefined
        : resolve(sub.background, c.tokens, theme);
    let ground: string | null = null;
    // under a flat camera the scene paints its own, fixed (children)
    if (typeof bg === "string" && sub.camera && !deep(w, sub)) ground = null;
    else if (typeof bg === "string" && bg !== "transparent")
      ground = `<Rect id=${attr_(`${sub.id}-ground`)} x={${num(c.meta.width / 2)}} y={${num(c.meta.height / 2)}} w={${c.meta.width}} h={${c.meta.height}} fill=${attr_(bg)} />`;
    else if (sub.background !== undefined && bg !== "transparent")
      w.missing.push({ id: sub.id, why: "background" });
    if (sub.transform)
      placed(w, g, sub, depth, (d) => transitioned(w, g, sub, d, ground));
    else transitioned(w, g, sub, depth, ground);
  }

  /**
   * A track composition's elements on their tracks (docs/decisions/tsx-format.md#tracks): a `<Track>` for each of the
   * document's, bottom first, with the track's switches, holding its clips in the order they play, each with its own
   * switches. A video's sound stays in its clip as the video's own (docs/decisions/timeline.md#own-sound), as everywhere. What breaks
   * the tracks' rules is kept and said: clips that overlap on a track go on a track of their own above it, and what is
   * on no track goes on a track of its own under the others.
   */
  function tracks(w: Writer, g: CompiledGroup, depth: number) {
    const c = w.c,
      fps = c.meta.fps;
    const listed = rawDoc(w.name)?.tracks;
    const own: Record<string, any>[] = Array.isArray(listed)
      ? listed
      : (c.doc.tracks ?? []);
    type Clip = {
      id: string;
      from: number;
      to: number;
      write: (depth: number) => void;
    };
    const on = new Map<string, Clip[]>(own.map((t) => [String(t.id), []]));
    const loose: Clip[] = [];
    const trackOf = new Map((c.doc.elements ?? []).map((e) => [e.id, e.track]));
    const add = (clip: Clip) => {
      const t = trackOf.get(clip.id);
      ((t === undefined ? undefined : on.get(t)) ?? loose).push(clip);
    };
    const layers = new Map(g.layers.map((l) => [l.id, l]));
    const groups = new Map(c.groups.map((x) => [x.id, x]));
    for (const ch of g.children) {
      if (ch.layer) {
        const l = layers.get(ch.layer)!;
        add({
          id: l.id,
          from: l.startFrame,
          to: Math.min(l.endFrame, g.endFrame),
          write: (d) => switched(w, l.id, () => layer(w, l, g, d)),
        });
      } else if (ch.group) {
        const sub = groups.get(ch.group)!;
        add({
          id: sub.id,
          from: sub.startFrame,
          to: sub.endFrame,
          write: (d) => switched(w, sub.id, () => scene(w, g, sub, d)),
        });
      }
    }
    for (const s of c.meta.sounds ?? []) {
      // a video's sound is its <Video>'s own (layer)
      if (!s.id || s.video) continue;
      const from = Math.round((s.at ?? 0) * fps);
      const to =
        s.dur !== undefined && Number.isFinite(s.dur)
          ? Math.round(((s.at ?? 0) + s.dur) * fps)
          : g.endFrame;
      add({
        id: s.id,
        from,
        to,
        write: (d) => switched(w, s.id!, () => sound(w, s, d)),
      });
    }
    const taken = new Set<string>([...on.keys(), ...trackOf.keys()]);
    const free = (base: string) => {
      let id = base;
      for (let k = 2; taken.has(id); k++) id = `${base}-${k}`;
      taken.add(id);
      return id;
    };
    // the clips in the order they play, each on the first of the track's lanes where it overlaps nothing (whole frames)
    const lanes = (clips: Clip[]): Clip[][] => {
      const out: Clip[][] = [];
      for (const k of [...clips].sort((a, b) => a.from - b.from)) {
        const lane = out.find((l) => l[l.length - 1].to <= k.from);
        if (lane) lane.push(k);
        else out.push([k]);
      }
      return out.length ? out : [[]];
    };
    const write = (id: string, attrs: string[], clips: Clip[]) =>
      lanes(clips).forEach((lane, k) => {
        const at = k ? free(`${id}-${k + 1}`) : id;
        if (k)
          w.missing.push({
            id,
            why: `${lane.map((x) => x.id).join(", ")} overlap clips before them on it, so they are on a track of their own above it ("${at}")`,
          });
        const head = `<Track id=${attr_(at)}${attrs.map((a) => " " + a).join("")}`;
        if (!lane.length) return void w.line(depth, head + " />");
        w.line(depth, head + ">");
        for (const x of lane) x.write(depth + 1);
        w.line(depth, "</Track>");
      });
    if (g.camera)
      w.missing.push({
        id: g.id,
        why: "its camera: a track composition holds only its tracks",
      });
    if (loose.length) {
      const id = free("untracked");
      for (const x of loose)
        w.missing.push({
          id: x.id,
          why: `it is on no track of the composition, so it is on a track of its own under the others ("${id}")`,
        });
      write(id, [], loose);
    }
    for (const t of own) {
      const id = String(t.id);
      if (typeof t.name === "string" && t.name)
        w.missing.push({
          id,
          why: `its name "${t.name}": a track is named by its place ("track 1")`,
        });
      write(
        id,
        [
          ...switchAttrs(w, id, t),
          ...(t.sync === false ? ["sync={false}"] : []),
        ],
        on.get(id) ?? [],
      );
    }
  }

  /** The timeline's switches the document gives an element or a track, as their attributes (tsx-format.md#switches). */
  function switchAttrs(
    w: Writer,
    id: string,
    raw: Record<string, any> | undefined,
  ): string[] {
    if (!raw) return [];
    const a = (["off", "solo", "muted", "locked"] as const)
      .filter((k) => raw[k] === true)
      .map((k) => `${k}={true}`);
    if (raw.label !== undefined) {
      if ((LABELS as readonly unknown[]).includes(raw.label))
        a.push(`label=${attr_(String(raw.label))}`);
      else
        w.missing.push({
          id,
          why: `its label ${JSON.stringify(raw.label)}, which is not one of the label colours`,
        });
    }
    return a;
  }

  /** An element written by `write`, with the switches the document gives it. */
  function switched(w: Writer, id: string, write: () => void) {
    const from = w.lines.length;
    write();
    switchOn(w, from, id, switchAttrs(w, id, rawElement(w.name, id)));
  }

  /** Switches written on the first line from `from` on that opens the element `id` (the element itself, inside what
   * times and places it), else on the first line written. */
  function switchOn(w: Writer, from: number, id: string, attrs: string[]) {
    if (!attrs.length || from >= w.lines.length) return;
    const head = /^(\s*<[\w.]+ id=(?:"(?:[^"\\]|\\.)*"|\{"(?:[^"\\]|\\.)*"\}))/;
    const named = [str(id), attr_(id)].map((v) => ` id=${v}`);
    let k = w.lines.findIndex(
      (l, i) => i >= from && named.some((n) => head.exec(l)?.[1].endsWith(n)),
    );
    if (k < 0) k = from;
    const m = head.exec(w.lines[k]);
    if (!m)
      return void w.missing.push({
        id,
        why: `its switches (${attrs.join(" ")})`,
      });
    w.lines[k] = m[1] + " " + attrs.join(" ") + w.lines[k].slice(m[1].length);
  }

  /** How a scene looks on one frame of a transition, as runtime/transitions.ts lays it out, in the engine's terms. */
  type Look = {
    tx: number;
    slide: number;
    scale: number;
    turn: number;
    perspective: number;
    originZ: number;
    op: number;
    blur: number;
    world: number;
    drift: number;
    glow: number;
  };

  /** A transform as groupLook writes one, in the engine's terms: `perspective(p) scale(s) translateZ(−a) rotateY(θ)
   * translateZ(a)` is a group scaled by s (in x and y, so it commutes with the perspective), turned θ about a pivot a
   * behind it, seen from p. */
  function lookOf(tr: string): Pick<
    Look,
    "tx" | "scale" | "turn" | "perspective" | "originZ"
  > & {
    hidden: boolean;
  } {
    let tx = 0,
      scale = 1;
    for (const m of tr.matchAll(/translateX\(([-\d.]+)px\)/g))
      tx += Number(m[1]);
    for (const m of tr.matchAll(/(?<![a-zA-Z])scale\(([-\d.]+)\)/g))
      scale *= Number(m[1]);
    const turn = Number(/rotateY\(([-\d.]+)deg\)/.exec(tr)?.[1] ?? 0);
    const p = Number(/perspective\(([\d.]+)px\)/.exec(tr)?.[1] ?? 0);
    const originZ = Number(/translateZ\(([-\d.]+)px\)/.exec(tr)?.[1] ?? 0);
    // a card turned past edge-on shows its back, which is hidden (backface-visibility: hidden)
    const hidden = Math.cos((turn * Math.PI) / 180) < 0;
    return { tx, scale, turn, perspective: p, originZ, hidden };
  }

  /**
   * A scene among its siblings, with the transitions it comes in and goes out by (core/core.ts groupsAt, runtime/
   * transitions.ts groupLook): it plays on past its end for the next one's transition, and while either runs it is
   * moved, scaled, faded, blurred, burnt to white, or shown through a growing shape, sampled on every frame. A scene
   * with no transition either way is written as it was.
   */
  function transitioned(
    w: Writer,
    g: CompiledGroup,
    sub: CompiledGroup,
    depth: number,
    ground: string | null,
  ) {
    const c = w.c,
      fps = c.meta.fps,
      W = c.meta.width,
      H = c.meta.height;
    const sibs = g.children
      .filter((x) => x.group !== undefined)
      .map((x) => x.group!);
    const i = sibs.indexOf(sub.id);
    const next =
      i + 1 < sibs.length
        ? c.groups.find((x) => x.id === sibs[i + 1])
        : undefined;
    const outType =
      next?.transition && next.transition.type !== "cut"
        ? next.transition.type
        : null;
    const inType =
      sub.transition && sub.transition.type !== "cut" && i > 0
        ? sub.transition.type
        : null;
    const end = outType ? next!.start + (next!.transition!.dur || 0) : sub.end;
    // the next scene's transition is over before this one starts (it starts earlier): the stage never shows this one
    // (groupsAt), and neither does this, saying so for each of its elements
    if (end <= sub.start) {
      const all = (x: CompiledGroup): string[] => [
        ...x.layers.map((l) => l.id),
        ...x.children.flatMap((k) =>
          k.group ? all(c.groups.find((y) => y.id === k.group)!) : [],
        ),
      ];
      for (const id of [sub.id, ...all(sub)])
        w.missing.push({
          id,
          why: "its scene never shows: the next scene comes in before it starts, as on the stage",
        });
      return;
    }
    // an element that ends with the scene stays on under the next one's transition, as the stage keeps it
    if (end > sub.end) playsOn.set(sub.id, end - sub.end);
    const z = outType === "uncover" ? " z={1}" : "";
    w.line(
      depth,
      `<Group id=${attr_(sub.id)} start={${num(sub.start - g.start)}} duration={${num(end - sub.start)}}${z}>`,
    );
    if (!inType && !outType) {
      if (ground) w.line(depth + 1, ground);
      group(w, sub, depth + 1);
      w.line(depth, "</Group>");
      return;
    }
    const n0 = Math.round(sub.start * fps),
      n1 = Math.max(n0, Math.ceil(end * fps - 1e-6) - 1);
    const cache = new Map<number, Look & { pin: number; hidden: boolean }>();
    const at = (n: number) => {
      let v = cache.get(n);
      if (v) return v;
      const live = groupsAt(c, n / fps).find((x) => x.group.id === sub.id);
      const pin = live?.pin ?? 1;
      const of = (only?: (t: string | null) => boolean) =>
        groupLook({
          inType:
            only && !only(live?.inType ?? null) ? null : (live?.inType ?? null),
          outType:
            only && !only(live?.outType ?? null)
              ? null
              : (live?.outType ?? null),
          pin,
          pout: live?.pout ?? 0,
          W,
          H,
          fps,
          inDur: sub.transition?.dur || 0.001,
          outDur: next?.transition?.dur || 0.001,
        });
      const look = of();
      const placed = lookOf(look.tr);
      // the slide-show family's move is smeared by motion blur, on a group of its own so no other move is
      const slide = lookOf(
        of((t) => t === "slide" || t === "cover" || t === "uncover").tr,
      ).tx;
      const blurOf = (f: string) =>
        Number(/blur\(([\d.]+)px\)/.exec(f)?.[1] ?? 0);
      const glow =
        Number(/brightness\(([\d.]+)\)/.exec(look.filter)?.[1] ?? 1) - 1;
      v = {
        ...placed,
        tx: placed.tx - slide,
        slide,
        op: placed.hidden ? 0 : look.op,
        // a moving shot's smear along x is drawn as motion blur (the engine smears along the move itself)
        blur: blurOf(look.filter) + look.round,
        world: blurOf(look.worldFilter),
        drift: look.drift,
        // contrast(1 − g) brightness(1 + g) takes mid grey to white as a white veil of g does
        glow,
        pin,
      };
      cache.set(n, v);
      return v;
    };
    const A = (name: string, f: (n: number) => number, fallback?: number) =>
      attr(name, f, n0, n1, fps, sub.start, fallback);
    let d = depth + 1;
    const masked =
      inType === "iris" ||
      inType === "split" ||
      inType === "clock" ||
      inType === "wipe";
    if (masked) {
      w.line(d, `<Group id=${attr_(`${sub.id}-shown`)} mask="alpha">`);
      const k = (n: number) => eIO(at(n).pin);
      const R = Math.hypot(W, H) / 2 + 2;
      if (inType === "iris")
        w.line(
          d + 1,
          `<Ellipse id="iris" x={${num(W / 2)}} y={${num(H / 2)}} ${A("w", (n) => 2 * R * k(n))} ${A("h", (n) => 2 * R * k(n))} fill="#000" />`,
        );
      if (inType === "split")
        w.line(
          d + 1,
          `<Rect id="split" x={${num(W / 2)}} y={${num(H / 2)}} ${A("w", (n) => (W + 4) * k(n))} h={${H}} fill="#000" />`,
        );
      if (inType === "clock") {
        // a ring as wide as its radius, swept from 12 o'clock: a wedge of the frame
        const r = R / 2;
        const ring = `M ${num(W / 2)} ${num(H / 2 - r)} A ${num(r)} ${num(r)} 0 1 1 ${num(W / 2)} ${num(H / 2 + r)} A ${num(r)} ${num(r)} 0 1 1 ${num(W / 2)} ${num(H / 2 - r)}`;
        w.line(
          d + 1,
          `<Path id="hand" d=${attr_(ring)} stroke="#000" strokeWidth={${num(R)}} ${A("trimEnd", k, 1)} />`,
        );
      }
      if (inType === "wipe") {
        // the edge at x (−10 % to 100 % of the width), solid to its left and fading over the next tenth
        const edge = (n: number) => (-0.1 + 1.1 * k(n)) * W;
        w.line(
          d + 1,
          `<Rect id="wipe" ${A("x", (n) => edge(n) - 0.45 * W)} y={${num(H / 2)}} w={${num(1.1 * W)}} h={${H}} fill="linear-gradient(90deg, #000 90.909%, transparent)" />`,
        );
      }
      d++;
    }
    const look = [
      A("x", (n) => W / 2 + at(n).tx),
      `y={${num(H / 2)}}`,
      A("scale", (n) => at(n).scale, 1),
      A("rotateY", (n) => at(n).turn, 0),
      A("perspective", (n) => at(n).perspective, 0),
      A("originZ", (n) => at(n).originZ, 0),
      A("opacity", (n) => at(n).op, 1),
      A("blur", (n) => at(n).blur, 0),
    ].filter(Boolean);
    const slides = ["slide", "cover", "uncover"].some(
      (t) => t === inType || t === outType,
    );
    w.line(d, `<Group id=${attr_(`${sub.id}-look`)} ${look.join(" ")}>`);
    if (slides)
      w.line(
        ++d,
        `<Group id=${attr_(`${sub.id}-slide`)} ${A("x", (n) => at(n).slide)} motionBlur={180}>`,
      );
    w.line(
      d + 1,
      `<Group id=${attr_(`${sub.id}-frame`)} x={${num(-W / 2)}} y={${num(-H / 2)}}>`,
    );
    if (ground) w.line(d + 2, ground);
    const world = [
      A("x", (n) => at(n).drift, 0),
      A("blur", (n) => at(n).world, 0),
    ].filter(Boolean);
    w.line(d + 2, `<Group id=${attr_(`${sub.id}-world`)} ${world.join(" ")}>`);
    group(w, sub, d + 3);
    w.line(d + 2, "</Group>");
    const veil = A("opacity", (n) => Math.max(0, at(n).glow), 1);
    if ([...Array(n1 - n0 + 1).keys()].some((j) => at(n0 + j).glow > 0.001))
      w.line(
        d + 2,
        `<Rect id=${attr_(`${sub.id}-burn`)} x={${num(W / 2)}} y={${num(H / 2)}} w={${W}} h={${H}} fill="#fff" ${veil ?? ""} />`,
      );
    w.line(d + 1, "</Group>");
    if (slides) w.line(d--, "</Group>");
    w.line(d, "</Group>");
    if (masked) w.line(depth + 1, "</Group>");
    w.line(depth, "</Group>");
  }

  /** How long a scene plays on past its end, under the next one's transition (`transitioned`), by its id. */
  const playsOn = new Map<string, number>();

  /** An element's shadow, as the stage's box-shadow draws it (runtime/runtime.ts): two soft boxes, each moved down,
   * shrunk by its spread and blurred (a CSS shadow blur of B is a Gaussian of B / 2), shown only outside the element's box
   * as CSS draws an outer shadow, so a box that is clear or partly clear does not show it through; the element's opacity
   * over it and the element together. `N` reads the element's props at a frame. */
  function boxShadow(
    w: Writer,
    depth: number,
    N: (k: string) => Track,
    n0: number,
    n1: number,
    fps: number,
    t0: number,
  ) {
    const box = (q: string, less = 0) =>
      attr(q, (n) => Math.max(0, N(q)(n) - less), n0, n1, fps, t0, 0);
    w.line(depth, '<Group id="shadow" mask="inverse">');
    w.line(
      depth + 1,
      `<Rect id="cut" ${[box("w"), box("h"), box("radius")].filter(Boolean).join(" ")} fill="#fff" />`,
    );
    for (const [k, dy, b, spread, alpha] of [
      [1, 30, 80, 30, 0.35],
      [2, 8, 24, 12, 0.18],
    ] as const) {
      const at = [
        box("w", 2 * spread),
        box("h", 2 * spread),
        box("radius", spread),
      ]
        .filter(Boolean)
        .join(" ");
      w.line(
        depth + 1,
        `<Rect id="shadow${k}" y={${dy}} ${at} fill="rgba(15, 17, 21, ${alpha})" blur={${b / 2}} />`,
      );
    }
    w.line(depth, "</Group>");
  }

  /** One element: its window as a group's time range when it is not the whole composition's, then the element. */
  function layer(w: Writer, l: CompiledLayer, g: CompiledGroup, depth: number) {
    const c = w.c,
      fps = c.meta.fps;
    // frames it shows on, and its own time at each
    const n0 = l.startFrame,
      n1 = Math.max(n0, Math.min(l.endFrame, g.endFrame) - 1);
    // a pack's instance is timed by its own duration, which would end it with the scene: one that ends with a scene
    // that plays on under a transition is held at its end there, as the stage keeps drawing it past its end
    const past =
      l.endFrame >= g.endFrame && libraryFile(String(l.props.tag ?? ""))
        ? (playsOn.get(g.id) ?? 0)
        : 0;
    const windowed = past > 0 || n0 > g.startFrame || n1 < g.endFrame - 1;
    const t0 = windowed ? l.start : g.start;
    // an element on a card travels, turns, scales and fades with it as one plane: its props at each frame are where the
    // stage draws it on the card (core/depth.ts onCard), so the card's motion is sampled into its own
    const at = (n: number) =>
      onCard(l, layerProps(l, n / fps - l.start, c, theme), g.layers, (m) =>
        layerProps(m, n / fps - m.start, c, theme),
      );
    const cache = new Map<number, Record<string, any>>();
    const P = (n: number) =>
      cache.get(n) ?? (cache.set(n, at(n)), cache.get(n)!);
    const N =
      (k: string, d = 0) =>
      (n: number) => {
        const v = P(n)[k];
        return v === undefined || v === null || v === "" ? d : Number(v);
      };
    const A = (k: string, name = k, d = 0, f: Track = N(k, d)) =>
      attr(name, f, n0, n1, fps, t0, d, authoredKeys(l, k, c, theme, t0));
    if (windowed) {
      const start = n0 / fps - g.start,
        offset = n0 / fps - l.start;
      const held =
        past > 0
          ? ` time={(t) => min(t + ${sec(offset - start)}, ${sec(Number(l.end) - l.start - 1e-4)})}`
          : "";
      w.line(
        depth,
        `<Group id=${attr_(l.id + "@time")} start={${sec(start)}} duration={${sec((n1 + 1 - n0) / fps + past)}} offset={${sec(offset)}}${held}>`,
      );
      depth++;
    }
    // an idle element bobs, as the stage's paintLayer bobs it: 6 px, 0.3 times a second, phased by its id's length
    if (l.idle) {
      w.line(
        depth,
        `<Group id=${attr_(l.id + "@idle")} y={(t) => sin((t + ${sec(t0 - l.start)}) * ${sec(Math.PI * 2 * 0.3)} + ${l.id.length}) * 6}>`,
      );
      depth++;
    }
    const p0 = P(n0);
    const xy = some([A("x"), A("y")]);
    const place = some([
      ...xy,
      A("rotate"),
      A("scale", "scale", 1),
      A("opacity", "opacity", 1, (n) =>
        Math.max(0, Math.min(1, N("opacity", 1)(n))),
      ),
      A("z"),
      A("blur"),
      A("front"),
    ]);
    if (l.fixed) place.push("fixed");
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    if (l.motionBlur)
      place.push(
        `motionBlur={${l.motionBlur === true ? 180 : Number(l.motionBlur) || 180}}`,
      );
    const varies = (k: string) => {
      const v = P(n0)[k];
      for (let n = n0; n <= n1; n++) if (P(n)[k] !== v) return true;
      return false;
    };
    // clip: the element shows only inside a rounded box in its container's space (clipX, clipY its centre), when the
    // box has an area; a mask of that box
    const clipped = (n: number) => !!(Number(P(n).clipW) && Number(P(n).clipH));
    let clip = false;
    for (let n = n0; n <= n1 && !clip; n++) clip = clipped(n);
    const before = w.lines.length;
    if (clip) {
      const C = (k: string, open: number) => (n: number) =>
        clipped(n) ? Number(P(n)[k]) || 0 : open;
      const box = [
        attr("x", C("clipX", 0), n0, n1, fps, t0, 0),
        attr("y", C("clipY", 0), n0, n1, fps, t0, 0),
        attr("w", C("clipW", 1e5), n0, n1, fps, t0),
        attr("h", C("clipH", 1e5), n0, n1, fps, t0),
        attr("radius", C("clipR", 0), n0, n1, fps, t0, 0),
      ].filter(Boolean);
      w.line(depth, `<Group id=${attr_(l.id + "@clip")} mask="alpha">`);
      w.line(depth + 1, `<Rect id="box" ${box.join(" ")} fill="#fff" />`);
      depth++;
    }
    const id = str(l.id);
    const opened = w.lines.length;
    // an anchor off the box's centre: x and y place the anchor, and the element turns and scales about it (runtime/props.ts
    // anchorOffset: the box drawn at w/2 − anchorX, h/2 − anchorY from it). The engine places an element by its centre,
    // so a group takes the element's place at the anchor and the element is drawn that far from it, unturned
    // a tilt: the element turned about its own horizontal (tiltX) and vertical (tiltY) axes through its anchor, in
    // perspective, before it turns and scales in its plane (runtime/runtime.ts paintLayer: perspective(2000px)
    // rotateX(−tiltX) rotateY(tiltY), FLAT_EYE). A group at the element's place is turned so in depth (the engine's
    // rotateX, rotateY and perspective are CSS's), the element drawn flat in it
    const tilts = (["tiltX", "tiltY"] as const).filter((a) =>
      [...Array(n1 - n0 + 1).keys()].some((k) => Number(P(n0 + k)[a])),
    );
    const tilted = tilts.length > 0;
    // in a depth space each tilt is reported where it comes from: the element's own, or its card's
    const own = (a: string) =>
      [...Array(n1 - n0 + 1).keys()].some((k) =>
        Number(layerProps(l, (n0 + k) / fps - l.start, c, theme)[a]),
      );
    if (tilted && deep(w, g))
      for (const a of tilts)
        why(
          own(a)
            ? `${a} in a depth space`
            : `${a} of its card in a depth space`,
        );
    else if (tilted) {
      const turn = some([
        attr("rotateX", (n) => -N("tiltX")(n), n0, n1, fps, t0, 0),
        attr(
          "rotateY",
          N("tiltY"),
          n0,
          n1,
          fps,
          t0,
          0,
          authoredKeys(l, "tiltY", c, theme, t0),
        ),
      ]);
      w.line(
        depth,
        `<Group id=${attr_(l.id + "@tilt")} ${[...xy, ...turn, `perspective={${FLAT_EYE}}`].join(" ")}>`,
      );
      depth++;
      const rest = place.filter((a) => !xy.includes(a));
      place.length = 0;
      place.push(...rest);
    }
    const anchored = [...Array(n1 - n0 + 1).keys()].some(
      (k) => P(n0 + k).anchorX != null || P(n0 + k).anchorY != null,
    );
    // a box the stage measures (a text or a page with no size) has no centre known here
    // (a text's height is always measured: the stage lays its lines out)
    const measured = (k: "w" | "h") =>
      [...Array(n1 - n0 + 1).keys()].some(
        (i) =>
          (!(Number(P(n0 + i)[k]) > 0) || (k === "h" && l.type === "text")) &&
          P(n0 + i)[k === "w" ? "anchorX" : "anchorY"] != null,
      );
    const unknown = anchored && (measured("w") || measured("h"));
    // each axis set is left out with why (one axis alone would place it wrong too)
    if (unknown)
      for (const a of ["anchorX", "anchorY"] as const)
        if ([...Array(n1 - n0 + 1).keys()].some((k) => P(n0 + k)[a] != null))
          why(`${a} on a box the stage measures`);
    if (anchored && !unknown) {
      const off = (k: "w" | "h", a: "anchorX" | "anchorY") => (n: number) =>
        P(n)[a] == null ? 0 : (Number(P(n)[k]) || 0) / 2 - Number(P(n)[a]);
      w.line(depth, `<Group id=${attr_(l.id + "@anchor")} ${place.join(" ")}>`);
      depth++;
      place.length = 0;
      place.push(
        ...some([
          attr("x", off("w", "anchorX"), n0, n1, fps, t0, 0),
          attr("y", off("h", "anchorY"), n0, n1, fps, t0, 0),
        ]),
      );
    }
    const inner = w.lines.length;
    switch (l.type) {
      case "rect":
      case "shape": {
        const colour = (k: string) => (n: number) => {
          const v = P(n)[k];
          return v === undefined || v === null
            ? undefined
            : String(resolve(v, c.tokens, theme) ?? v);
        };
        const fillA = colorAttr(
            "fill",
            colour("fill"),
            n0,
            n1,
            fps,
            t0,
            layerToken(l, "fill", c),
          ),
          strokeA = colorAttr(
            "stroke",
            colour("stroke"),
            n0,
            n1,
            fps,
            t0,
            layerToken(l, "stroke", c),
          );
        const fill = fillA ? " " + fillA : "",
          stroke = strokeA ? " " + strokeA : "";
        const draw = [
          A("drawStart", "trimStart", 0),
          A("draw", "trimEnd", 1),
        ].filter(Boolean);
        // a line through points is drawn only where a camera films in depth (runtime/depth.ts placeInDepth); in a flat
        // composition the stage draws the shape's kind, path or box and leaves its points out, as here
        if (Array.isArray(p0.points) && p0.points.length >= 2 && deep(w, g)) {
          // a line through points, which may lie in depth
          if (varies("points"))
            why("points change over time (kept at their first)");
          // core draws it as a Catmull-Rom curve through them (core/depth.ts smooth): the points along that curve are written
          const pts = catmullRom(
            (p0.points as number[][]).map((q) =>
              [0, 1, 2].map((j) => Number(q[j]) || 0),
            ),
          )
            .map((q) => `[${q.map((v) => num(v)).join(", ")}]`)
            .join(", ");
          const sw = A("strokeWidth", "strokeWidth", 8, N("strokeWidth", 8));
          // its draw is how much is drawn after drawStart, not where it ends
          const ends = [
            A("drawStart", "trimStart", 0),
            A("draw", "trimEnd", 1, (n) =>
              Math.min(1, N("drawStart")(n) + N("draw", 1)(n)),
            ),
          ];
          w.line(
            depth,
            `<Path id=${id} ${place.join(" ")} points={[${pts}]}${stroke}${stroke ? ` ${sw ?? ""}` : ""} ${ends.filter(Boolean).join(" ")} />`,
          );
        } else if (drawsPath(p0)) {
          // the path is drawn from its kind, sides, inner, radius, d and box (core/shapes.ts pathOf): any of them moving
          // moves the path, which is kept at its first
          const drawn = (q: Record<string, any>) =>
            pathOf(q, Number(q.w) || 0, Number(q.h) || 0);
          const first = drawn(p0);
          for (const k of ["kind", "sides", "inner", "radius", "d", "w", "h"])
            for (let n = n0 + 1; n <= n1; n++)
              if (drawn({ ...p0, [k]: P(n)[k] }) !== first) {
                why(`its ${k} changes its path over time (kept at its first)`);
                break;
              }
          const wd = Number(p0.w) || 0,
            ht = Number(p0.h) || 0;
          // a path is drawn in its w × h box, placed by its centre
          w.line(depth, `<Group id=${id} ${place.join(" ")}>`);
          w.line(
            depth + 1,
            `<Path id="path" x={${num(-wd / 2)}} y={${num(-ht / 2)}} d=${attr_(pathOf(p0, wd, ht))}${fill}${stroke ? `${stroke} ${A("strokeWidth", "strokeWidth", 8, N("strokeWidth", 8)) ?? "strokeWidth={8}"}` : ""} ${draw.join(" ")} />`,
          );
          w.line(depth, "</Group>");
        } else {
          // a box's border is inside it; a path's stroke is centred on its outline
          const sw = stroke ? N("strokeWidth", 2) : () => 0;
          const size = [
            A("w", "w", 0, (n) => Math.max(0, N("w")(n) - sw(n))),
            A("h", "h", 0, (n) => Math.max(0, N("h")(n) - sw(n))),
            A("radius", "radius", 0, (n) =>
              Math.max(0, N("radius")(n) - sw(n) / 2),
            ),
          ].filter(Boolean);
          const box = `${size.join(" ")}${fill}${stroke ? `${stroke} ${A("strokeWidth", "strokeWidth", 2, sw) ?? ""}` : ""} ${draw.join(" ")}`;
          if (!p0.shadow)
            w.line(depth, `<Rect id=${id} ${place.join(" ")} ${box} />`);
          else {
            if (varies("shadow"))
              why("its shadow turns on or off over time (kept as at first)");
            w.line(depth, `<Group id=${id} ${place.join(" ")}>`);
            boxShadow(w, depth + 1, N, n0, n1, fps, t0);
            w.line(depth + 1, `<Rect id="box" ${box} />`);
            w.line(depth, "</Group>");
          }
        }
        break;
      }
      case "text": {
        // typed out (core: cadenced typing, or a typed share) with its caret: how many characters show, the one typing in
        // fading over TYPE_FADE_FRAMES, the caret solid while typing and blinking half a second on and off while it waits
        const typing: string[] = [];
        let typedAny = !!l.typing,
          caretAny = false;
        for (let n = n0; n <= n1; n++) {
          typedAny ||=
            P(n).typed !== undefined &&
            P(n).typed !== null &&
            P(n).typed !== "";
          caretAny ||= !!P(n).caret;
        }
        if (typedAny || caretAny) {
          const chars = Array.from(String(p0.text ?? ""));
          const beats = l.typing
            ? typeTimes(String(p0.text ?? ""), l.typing, fps)
            : null;
          const lt = (n: number) => n / fps - l.start;
          const typed = (n: number): number => {
            if (beats) {
              const k = beats.filter((b) => b <= lt(n) + 1e-9).length;
              if (!k) return 0;
              return (
                k -
                1 +
                Math.max(
                  0,
                  Math.min(
                    1,
                    ((lt(n) - beats[k - 1]!) * fps) / TYPE_FADE_FRAMES,
                  ),
                )
              );
            }
            const share = P(n).typed;
            if (share === undefined || share === null || share === "")
              return chars.length;
            return Math.round(
              Math.max(0, Math.min(1, Number(share))) * chars.length,
            );
          };
          typing.push(attr("typed", typed, n0, n1, fps, t0, -1) ?? "");
          if (p0.hold === true) typing.push("hold");
          if (caretAny) {
            const on = (n: number) => {
              if (!P(n).caret) return 0;
              const k = typed(n);
              const busy = beats
                ? k > 0 && lt(n) < beats[beats.length - 1]! + 2 / fps
                : k > 0 && k < chars.length;
              return busy || Math.floor(lt(n) * 2) % 2 === 0 ? 1 : 0;
            };
            typing.push(attr("caret", on, n0, n1, fps, t0, 0) ?? "");
          }
        }
        // a split text: each unit plays the same move, one stagger after another (core/core.ts unitDelays)
        const units: string[] = [];
        if (p0.split && !l.typing && !p0.caret && p0.typed === undefined) {
          if (l.props.staggerFrom || l.props.staggerEase)
            why("stagger from or eased (drawn in order)");
          const each =
            Number(resolve(l.props.stagger, c.tokens, theme)) || 1 / 30;
          units.push(
            `split=${attr_(/word/.test(String(p0.split)) ? "words" : "chars")}`,
            `stagger={${num(each)}}`,
          );
          for (const [k, name, d] of [
            ["char:opacity", "unitOpacity", 1],
            ["char:y", "unitY", 0],
            ["char:scale", "unitScale", 1],
            ["char:blur", "unitBlur", 0],
          ] as const) {
            const a = A(k, name, d, N(k, d));
            if (a) units.push(a);
          }
          // a weight wave: each unit at its own weight, unset units at the text's
          const base = Number(p0.fontWeight) || 700;
          const wave = A(
            "char:fontWeight",
            "unitWeight",
            base,
            N("char:fontWeight", base),
          );
          if (wave) units.push(wave);
        }
        const a = [
          A("fontSize", "size", 16),
          `weight={${Number(p0.fontWeight) || 700}}`,
          colorAttr(
            "color",
            (n) =>
              String(
                resolve(P(n).color, c.tokens, theme) ?? P(n).color ?? "#000",
              ),
            n0,
            n1,
            fps,
            t0,
            layerToken(l, "color", c),
          ) ?? 'color="transparent"',
          `align=${attr_(String(p0.align || "center"))}`,
          p0.w ? `w={${num(Number(p0.w))}}` : "",
          p0.wrap ? "wrap" : "",
          // keyed tracking (a tracking-in) moves; unset it is the stage's -0.01em
          A("letterSpacing", "letterSpacing", -0.01),
          p0.font ? `font=${attr_(String(p0.font))}` : "",
          ...units,
          ...typing,
        ].filter(Boolean);
        // the stage's `.layer.text` shows a line break as a space (`white-space: nowrap` or `normal`); in the format one breaks the line
        w.line(
          depth,
          `<Text id=${id} text=${attr_(String(p0.text ?? "").replace(/[ \t]*[\r\n]+[ \t]*/g, " "))} ${[...place, ...a].join(" ")} />`,
        );
        break;
      }
      case "image":
      case "video": {
        const a = [
          A("w", "w", 0, (n) => Math.max(0, N("w")(n))),
          A("h", "h", 0, (n) => Math.max(0, N("h")(n))),
          A("radius"),
          `src=${attr_(media(String(p0.src ?? "")))}`,
          p0.fit ? `fit=${attr_(String(p0.fit))}` : "",
        ];
        if (l.type === "video") {
          a.push(
            `start={${sec(Number(p0.start) || 0)}}`,
            `offset={${sec(Number(p0.in) || 0)}}`,
            `speed={${num(p0.rate === undefined ? 1 : Number(p0.rate))}}`,
          );
          // a track composition's track: what a real-time preview holds while the clip cut to is not decoded yet (#1534)
          const track = isTrackComposition(c.doc)
            ? c.doc.elements?.find((e) => e.id === l.id)?.track
            : undefined;
          if (track) a.push(`track=${attr_(track)}`);
          // its own sound, which the <Video> plays (engine/format/src/sounds.rs): its level, keyed or not, its fades, and
          // a sound the JSON turned off (props.muted) as the switch that turns it off, unless the element has it already
          a.push(
            A("volume", "volume", 1, (n) =>
              Math.max(0, Math.min(10, N("volume", 1)(n))),
            ),
            typeof p0.fadeIn === "number" && p0.fadeIn > 0
              ? `fadeIn={${sec(p0.fadeIn)}}`
              : "",
            typeof p0.fadeOut === "number" && p0.fadeOut > 0
              ? `fadeOut={${sec(p0.fadeOut)}}`
              : "",
            p0.muted === true && rawElement(w.name, l.id)?.muted !== true
              ? "muted={true}"
              : "",
          );
        }
        const tag = l.type === "image" ? "Image" : "Video";
        // the stage draws a picture as a box (runtime/runtime.ts): its fill is the ground under the picture, its stroke a
        // border inside the box that the picture fits within, its shadow the box's; a group draws them in that order
        const colour = (k: string) => (n: number) => {
          const v = P(n)[k];
          return v === undefined || v === null || v === ""
            ? undefined
            : String(resolve(v, c.tokens, theme) ?? v);
        };
        const fillA = colorAttr(
            "fill",
            colour("fill"),
            n0,
            n1,
            fps,
            t0,
            layerToken(l, "fill", c),
          ),
          strokeA = colorAttr(
            "stroke",
            colour("stroke"),
            n0,
            n1,
            fps,
            t0,
            layerToken(l, "stroke", c),
          );
        if (!fillA && !strokeA && !p0.shadow) {
          w.line(
            depth,
            `<${tag} id=${id} ${[...place, ...a].filter(Boolean).join(" ")} />`,
          );
          break;
        }
        if (p0.shadow && varies("shadow"))
          why("its shadow turns on or off over time (kept as at first)");
        const sw = strokeA ? N("strokeWidth", 2) : () => 0;
        const inset = (k: "w" | "h" | "radius", by: number) =>
          attr(k, (n) => Math.max(0, N(k)(n) - by * sw(n)), n0, n1, fps, t0, 0);
        w.line(depth, `<Group id=${id} ${place.join(" ")}>`);
        if (p0.shadow) boxShadow(w, depth + 1, N, n0, n1, fps, t0);
        if (fillA)
          w.line(
            depth + 1,
            `<Rect id="ground" ${[A("w"), A("h"), A("radius"), fillA].filter(Boolean).join(" ")} />`,
          );
        a.splice(0, 3, inset("w", 2), inset("h", 2), inset("radius", 1));
        w.line(
          depth + 1,
          `<${tag} id="picture" ${a.filter(Boolean).join(" ")} />`,
        );
        if (strokeA)
          w.line(
            depth + 1,
            `<Rect id="border" ${[inset("w", 1), inset("h", 1), inset("radius", 0.5), strokeA, attr("strokeWidth", sw, n0, n1, fps, t0)].filter(Boolean).join(" ")} />`,
          );
        w.line(depth, "</Group>");
        break;
      }
      case "composition": {
        const name = String(p0.composition);
        const child = c.nested?.[name];
        if (!child) {
          why(`nested composition ${name} not found`);
          break;
        }
        const tag = w.import(convert(name, child), `./${name}.tsx`);
        const cw = child.meta.width,
          ch = child.meta.height;
        // its own time, as core reads it (held on its first frame before it starts); past its end it is gone. Core
        // floors it onto the child's frames, a stair no line follows: the line is written, and the engine floors it the
        // same way (a composition used as a component keeps its own frames)
        const end = duration(child) - 1 / child.meta.fps;
        const tf = (n: number) => {
          const on = nestedTime(P(n), n / fps - l.start, child);
          if (on === null) return null;
          const q = P(n);
          const t =
            (Number(q.in) || 0) +
            Math.max(0, n / fps - l.start - (Number(q.start) || 0)) *
              (q.rate === undefined ? 1 : Number(q.rate));
          if (q.loop) return on;
          return Math.max(0, q.hold ? Math.min(t, end) : t);
        };
        let last = n1;
        while (last >= n0 && tf(last) === null) last--;
        if (last < n0) break;
        const time = attr("time", (n) => tf(n) ?? 0, n0, last, fps, t0);
        // its box (w × h, else its crop's size or its own: core/fit.ts nestedSize), rounded by radius, shows the picture
        // fitted into it (fitNested: the crop, else the whole picture, scaled by fit and centred) and nothing past it, as
        // the stage's box (overflow hidden) shows it; its shadow is the box's
        const box = (n: number) => {
          const q = P(n),
            size = nestedSize(q, cw, ch);
          const bw = Number(q.w) || size.w,
            bh = Number(q.h) || size.h;
          return {
            bw,
            bh,
            r: Math.max(0, Math.min(Number(q.radius) || 0, bw / 2, bh / 2)),
            ...fitNested(q, bw, bh, cw, ch),
          };
        };
        const B = (f: (b: ReturnType<typeof box>) => number) => (n: number) =>
          f(box(n));
        const T = (
          k: string,
          f: (b: ReturnType<typeof box>) => number,
          d?: number,
        ) => attr(k, B(f), n0, n1, fps, t0, d);
        const whole = [...Array(n1 - n0 + 1).keys()].every((k) => {
          const b = box(n0 + k);
          return (
            !b.crop &&
            !b.r &&
            Math.abs(b.sx * cw - b.bw) < 0.01 &&
            Math.abs(b.sy * ch - b.bh) < 0.01
          );
        });
        if (p0.shadow && varies("shadow"))
          why("its shadow turns on or off over time (kept as at first)");
        w.line(
          depth,
          `<Group id=${id} ${place.join(" ")}${last < n1 ? ` duration={${sec((last + 1) / fps - t0)}}` : ""}>`,
        );
        let d = depth + 1;
        if (p0.shadow)
          boxShadow(
            w,
            d,
            (k) =>
              k === "w"
                ? B((b) => b.bw)
                : k === "h"
                  ? B((b) => b.bh)
                  : k === "radius"
                    ? B((b) => b.r)
                    : N(k),
            n0,
            n1,
            fps,
            t0,
          );
        if (!whole) {
          w.line(d, '<Group id="box" mask="alpha">');
          w.line(
            d + 1,
            `<Rect id="shape" ${[T("w", (b) => b.bw), T("h", (b) => b.bh), T("radius", (b) => b.r, 0)].filter(Boolean).join(" ")} fill="#fff" />`,
          );
          d++;
        }
        const uniform = [...Array(n1 - n0 + 1).keys()].every(
          (k) => Math.abs(box(n0 + k).sx - box(n0 + k).sy) < 1e-9,
        );
        const scale = uniform
          ? [T("scale", (b) => b.sx, 1)]
          : [T("scaleX", (b) => b.sx, 1), T("scaleY", (b) => b.sy, 1)];
        w.line(
          d,
          `<Group id="fit" ${[T("x", (b) => b.ox - b.bw / 2, 0), T("y", (b) => b.oy - b.bh / 2, 0), ...scale].filter(Boolean).join(" ")}>`,
        );
        d++;
        // a crop shows only its region, in the composition's own pixels
        const cropped = [...Array(n1 - n0 + 1).keys()].some(
          (k) => box(n0 + k).crop,
        );
        if (cropped) {
          const C = (
            f: (q: { x: number; y: number; w: number; h: number }) => number,
            open: number,
          ) => B((b) => (b.crop ? f(b.crop) : open));
          const at = (k: string, f: Track) => attr(k, f, n0, n1, fps, t0);
          const region = [
            at(
              "x",
              C((q) => q.x + q.w / 2, cw / 2),
            ),
            at(
              "y",
              C((q) => q.y + q.h / 2, ch / 2),
            ),
            at(
              "w",
              C((q) => q.w, cw),
            ),
            at(
              "h",
              C((q) => q.h, ch),
            ),
          ];
          w.line(d, '<Group id="crop" mask="alpha">');
          w.line(
            d + 1,
            `<Rect id="region" ${region.filter(Boolean).join(" ")} fill="#fff" />`,
          );
          d++;
        }
        w.line(d, `<Group id="clock"${time ? " " + time : ""}>`);
        w.line(d + 1, `<${tag} id="c" />`);
        w.line(d, "</Group>");
        while (d > depth) w.line(--d, "</Group>");
        break;
      }
      case "component": {
        if (useProjectSource(String(p0.tag))) html(w, l, depth, place, n0, n1);
        else if (p0.tag === "m3e-shape")
          m3eShape(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "m3e-loading-indicator")
          loader(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "m3e-icon-button")
          iconButton(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "m3e-text-field")
          textField(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "m3e-chip") chip(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "m3e-list")
          m3eList(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "m3e-button")
          button(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "expressive-shape")
          expressiveShape(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "shape-beat")
          shapeBeat(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "pill-headline")
          pillHeadline(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "chat-bubble")
          chatBubble(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "night-ground")
          nightGround(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "taste-card")
          tasteCard(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "web-preview")
          webPreview(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "studio-window")
          studioWindow(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "kiko-agent")
          kikoAgent(w, l, depth, place, P, n0, n1, t0);
        else if (transitionKit.has(String(p0.tag)))
          transition(w, l, depth, place, P, n0, n1, t0);
        else if (p0.tag === "subtitle-track")
          subtitleTrack(w, l, depth, place, P, n0, n1, t0);
        else if (libraryFile(String(p0.tag))) {
          libraryComponent(w, l, depth, place, P, n0, n1, t0);
        } else why(`component <${p0.tag}>`);
        break;
      }
      case "adjustment": {
        // grades everything drawn before it in its container, as core/grade.ts does
        const g = [
          A("opacity", "opacity", 1, (n) =>
            P(n).opacity === undefined ? 1 : Number(P(n).opacity),
          ),
          A("exposure"),
          A("contrast"),
          A("saturation", "saturation", 1, (n) =>
            P(n).saturation === undefined ? 1 : Number(P(n).saturation),
          ),
          A("temperature"),
          A("tint"),
          A("lutMix", "lutMix", 1, (n) =>
            P(n).lutMix === undefined ? 1 : Number(P(n).lutMix),
          ),
          p0.lut ? `lut=${attr_(media(String(p0.lut)))}` : "",
        ].filter(Boolean);
        // the master curve, [in, out] points as core/grade.ts takes them (not keyed)
        const curve = p0.curve;
        if (
          Array.isArray(curve) &&
          curve.every(
            (q) =>
              Array.isArray(q) &&
              q.length === 2 &&
              q.every((v) => typeof v === "number"),
          )
        )
          g.push(`curve={${JSON.stringify(curve)}}`);
        else if (curve !== undefined) why("adjustment curve");
        w.line(depth, `<Grade id=${id} ${g.join(" ")} />`);
        break;
      }
      case "code":
      case "html":
        if (o.live) page(w, l, depth, place, n0, n1, t0);
        else html(w, l, depth, place, n0, n1);
        break;
      default:
        why(`${l.type} element`);
    }
    if (anchored && !unknown) {
      if (w.lines.length === inner) w.lines.length = inner - 1;
      else w.line(depth - 1, "</Group>");
      depth--;
    }
    if (tilted && !deep(w, g)) {
      if (w.lines.length === opened + 1) w.lines.length = opened;
      else w.line(depth - 1, "</Group>");
      depth--;
    }
    // nothing drawn (an element the engine does not draw yet): no mask either
    if (clip && w.lines.length === opened) {
      w.lines.length = before;
      depth--;
    } else if (clip) w.line(--depth, "</Group>");
    if (l.idle) w.line(--depth, "</Group>");
    if (windowed) w.line(depth - 1, "</Group>");
  }

  /** A <subtitle-track> as its lines: one engine/library/motion/subtitle-line.tsx instance each, shown from the frame its
   * line cuts on to the frame it cuts off, as the track times them (its spans: a cue keeps its time, a line without one
   * follows the last; each stays its reading time, cut two frames before the next). */
  function subtitleTrack(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const lines = (
      Array.isArray(a(n0, "lines"))
        ? (a(n0, "lines") as unknown[])
        : [
            "Place one element.",
            "Key the few things it exposes.",
            "Then say what to change.",
          ]
    ).map(String);
    const cues = Array.isArray(a(n0, "cues"))
      ? (a(n0, "cues") as unknown[]).map(Number)
      : [];
    const cjk = /[぀-ヿ㐀-鿿가-힯＀-￯]/g;
    const readTime = (s: string) =>
      Math.max(
        1.5,
        0.6 +
          s.replace(cjk, " ").split(/\s+/).filter(Boolean).length / 3 +
          (s.match(cjk) ?? []).length / 6,
      );
    const gap = 2 / fps;
    const spans: { at: number; to: number }[] = [];
    let t = 0;
    for (const [i, text] of lines.entries()) {
      const at = Math.max(Number.isFinite(cues[i]) ? cues[i]! : t, t);
      spans.push({ at, to: at + readTime(text) });
      t = at + readTime(text) + gap;
    }
    spans.forEach((s, i) => {
      const next = spans[i + 1];
      if (next && s.to > next.at - gap) s.to = next.at - gap;
    });
    const Tag = w.import(
      "SubtitleLine",
      path.relative(
        out,
        path.resolve(here, "library/motion/subtitle-line.tsx"),
      ),
    );
    const size = Number(a(n0, "size")) || 40;
    const k = (Number(P(n0).h) || 1080) / 1080;
    const lift = attr(
      "lift",
      (n) => Number(a(n, "lift")) || 0,
      n0,
      n1,
      fps,
      t0,
      0,
    );
    // the element's own time at the parent's t (its frames: on and off on whole frames)
    const local = sec(l.start - t0);
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    for (const [i, s] of spans.entries()) {
      const attrs = [
        `text=${attr_(lines[i]!)}`,
        size !== 40 ? `size={${num(size)}}` : "",
        a(n0, "position") === "top" ? 'edge="top"' : "",
        lift ?? "",
        k !== 1 ? `scale={${num(k)}}` : "",
        `when={(t) => { const f = floor((t - ${local}) * ${fps} + 0.5) / ${fps}; return f >= ${sec(s.at)} && f < ${sec(s.to)}; }}`,
      ].filter(Boolean);
      w.line(
        depth + 1,
        `<${Tag} id=${attr_(`line-${i + 1}`)} ${attrs.join(" ")} />`,
      );
    }
    w.line(depth, "</Group>");
  }

  /** Native translations apply to the matching source, including its schema and helper files. */
  function libraryFile(tag: string): string | null {
    if (tag in officialFiles) return officialFiles[tag]!;
    const root = path.resolve(here, "library");
    let found: string | null = null;
    for (const pack of fs.readdirSync(root, { withFileTypes: true })) {
      const f = path.join(root, pack.name, `${tag}.tsx`);
      if (pack.isDirectory() && fs.existsSync(f) && isOfficial(pack.name, tag))
        found = f;
    }
    return (officialFiles[tag] = found);
  }
  const officialFiles: Record<string, string | null> = Object.create(null);
  /** Every file under a folder by its path in it, as ops/packages.ts folderFiles reads one (dot files and node_modules
   * left out). */
  function folderFiles(root: string): Record<string, Uint8Array> {
    const out: Record<string, Uint8Array> = {};
    const walk = (d: string) => {
      for (const e of [...(host.list(d) ?? [])].sort((x, y) =>
        x.name.localeCompare(y.name),
      )) {
        if (e.name.startsWith(".") || e.name === "node_modules") continue;
        const f = path.join(d, e.name);
        if (e.dir) walk(f);
        else
          out[path.relative(path.resolve(root), f)] = fs.readFileSync(
            f,
          ) as Uint8Array;
      }
    };
    walk(path.resolve(root));
    return out;
  }
  const same = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((x, i) => x === b[i]);
  const checkedSources = new Map<string, boolean>();
  function isOfficial(pack: string, tag: string): boolean {
    const key = pack + "/" + tag;
    if (!checkedSources.has(key))
      checkedSources.set(key, matchesSource(pack, tag));
    return checkedSources.get(key)!;
  }

  function matchesSource(pack: string, tag: string): boolean {
    const mine = path.join(dir, "components", tag);
    const theirs = path.resolve(here, "../examples", pack, "components", tag);
    if (!fs.existsSync(mine)) return false;
    const a = folderFiles(mine);
    const names = Object.keys(a);
    if (!names.length) return false;
    if (fs.existsSync(theirs)) {
      const b = folderFiles(theirs);
      return (
        names.length === Object.keys(b).length &&
        names.every((n) => b[n] && same(a[n]!, b[n]!))
      );
    }
    // A modified copy can be repacked with a valid hash of its own. Only MOGA's reference identifies the original.
    return host.matchesExample?.(pack, tag, a) ?? false;
  }

  function useProjectSource(tag: string): boolean {
    // Some old built-ins supply only a schema. Their native translation reads those defaults directly.
    const files = host.list(path.join(dir, "components", tag));
    if (!files?.some((f) => !f.dir && /^component\.[jt]sx?$/.test(f.name)))
      return false;
    if (tag.startsWith("m3e-")) return !isOfficial("sample", tag);
    if (tag === "expressive-shape" || tag === "shape-beat")
      return !isOfficial("components", tag);
    if (tag === "subtitle-track") return !isOfficial("motion", tag);
    return !transitionKit.has(tag) && !libraryFile(tag);
  }

  /** A component's parameters as its file declares them (`name: { type: 'number', default: 0.2, … }`). */
  function libraryParams(
    file: string,
  ): { name: string; type: string; default: string | number | string[] }[] {
    const block =
      /export const params = \{([\s\S]*?)\n\};/.exec(
        fs.readFileSync(file, "utf8"),
      )?.[1] ?? "";
    return [
      ...block.matchAll(
        /^\s*(\w+): \{ type: '(\w+)', default: ('[^']*'|\[[^\]]*\]|[-\d.]+)/gm,
      ),
    ].map((m) => ({
      name: m[1]!,
      type: m[2]!,
      default: m[3]!.startsWith("'")
        ? m[3]!.slice(1, -1)
        : m[3]!.startsWith("[")
          ? [...m[3]!.matchAll(/'([^']*)'/g)].map((x) => x[1]!)
          : Number(m[3]),
    }));
  }

  /** A component's props named otherwise in its TSX (one taken by a group's own attribute). */
  const renamed: Record<string, Record<string, string>> = {
    "title-card": { start: "delay" },
    "lower-third": { start: "delay" },
    "end-card": { start: "delay" },
    "quote-card": { start: "delay" },
    "list-reveal": { start: "delay" },
    "chapter-card": { start: "delay" },
    "arrow-note": { start: "delay" },
    "shape-beat": { start: "delay" },
    "expressive-shape": { scale: "grow" },
    "tile-dissolve": { x: "fromX", y: "fromY" },
    "shape-reveal": { x: "fromX", y: "fromY" },
    "marker-text": { start: "delay" },
    "step-flow": { start: "delay" },
    "ring-stat": { start: "delay", value: "amount" },
    "unit-grid": { start: "delay", value: "amount" },
    "count-up": { start: "delay" },
    "bar-chart": { start: "delay" },
    "line-chart": { start: "delay" },
    "dumbbell-chart": { start: "delay" },
    "spot-light": { x: "spotX", y: "spotY", w: "spotW", h: "spotH" },
    "toast-note": { time: "stamp" },
    "stat-tile": { start: "delay" },
    "countdown-flip": { start: "delay" },
    "decode-text": { start: "delay" },
    "name-reveal": { start: "delay" },
    "word-swap": { start: "delay" },
    "type-writer": { start: "delay" },
    "mesh-gradient": { speed: "flow" },
    "film-grain": { speed: "flow" },
    "dot-field": { speed: "flow", x: "originX", y: "originY" },
    "halftone-dots": { speed: "flow" },
    "light-sweep": { speed: "flow" },
    "logo-draw": { start: "delay" },
    "url-reveal": { start: "delay" },
    "kinetic-line": { start: "delay" },
    "stagger-list": { start: "delay" },
    "nav-pill": { start: "delay" },
    "claim-slam": { start: "delay" },
    "keyword-captions": { position: "place" },
    // industrial-ui's own size (a group's `scale` would scale it about its centre, not its corner)
    "section-head": { scale: "zoom" },
    "spec-table": { scale: "zoom", step: "pace" },
    "record-list": { scale: "zoom", step: "pace" },
    "boot-readout": { scale: "zoom", step: "pace" },
    "ledger-table": { scale: "zoom" },
    "curve-plot": { step: "pace" },
    "terminal-card": { scale: "zoom" },
    "wide-title": { scale: "zoom" },
    "swatch-row": { names: "showNames" },
    "ticker-band": { speed: "pace" },
  };
  /** a screenshot a device frame shows: its path from the converted file, and its size */
  const shot = (a: (k: string) => unknown, i: 0 | 1) => {
    const size = a("src")
      ? pictureSize(path.resolve(out, media(String(a("src")))))
      : null;
    return size ? String(i ? size.h : size.w) : "1";
  };
  const screens = {
    srcW: (a: (k: string) => unknown) => shot(a, 0),
    srcH: (a: (k: string) => unknown) => shot(a, 1),
  };
  /** A chart's rows from the stage's data ("Q1: 12, Q2: 18.5", "Render: 12 > 41"), as data-motion's parseRows reads
   * them; null when the instance leaves its data to the default. */
  function chartRows(
    a: (k: string) => unknown,
  ): { label: string; value: number; from?: number }[] | null {
    const text = a("data");
    if (text == null) return null;
    const num = (s: string) => {
      const m = s.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/-?\d+(?:\.\d+)?/);
      return m ? Number(m[0]) : NaN;
    };
    const rows: { label: string; value: number; from?: number }[] = [];
    for (const part of String(text)
      .split(/\n|;|,(?!\d{3}\b)/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const at = part.lastIndexOf(":");
      const label = at >= 0 ? part.slice(0, at).trim() : "";
      const [x, y] = (at >= 0 ? part.slice(at + 1) : part).split(">");
      if (y !== undefined) {
        if (Number.isFinite(num(x!)) && Number.isFinite(num(y)))
          rows.push({ label, value: num(y), from: num(x!) });
      } else if (Number.isFinite(num(x!))) rows.push({ label, value: num(x!) });
    }
    return rows;
  }
  const placesOf = (vs: number[]) =>
    Math.max(0, ...vs.map((v) => (String(v).split(".")[1] ?? "").length));
  /** What a chart's TSX reads from its data: the labels, the values (and where each came from), the largest, the
   * decimals, the highlighted row and the value's text with its unit. */
  const chart = {
    lists: {
      items: (a: (k: string) => unknown) =>
        chartRows(a)?.map((r) => r.label) ?? null,
      values: (a: (k: string) => unknown) =>
        chartRows(a)?.map((r) => String(r.value)) ?? null,
      froms: (a: (k: string) => unknown) =>
        chartRows(a)?.map((r) => String(r.from ?? 0)) ?? null,
      // each change as the stage writes it: signed, in the rows' places and unit
      chips: (a: (k: string) => unknown) => {
        const rows = chartRows(a);
        if (!rows) return null;
        const places = placesOf(rows.flatMap((r) => [r.value, r.from ?? 0]));
        const unit = String(a("unit") ?? "");
        return rows.map((r) => {
          const d = r.value - (r.from ?? 0);
          return `${d >= 0 ? "+" : "\u2212"}${Math.abs(d).toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places })}${unit}`;
        });
      },
    },
    implied: {
      peak: (a: (k: string) => unknown) =>
        chartRows(a)?.reduce(
          (m, r) => Math.max(m, r.value, r.from ?? -Infinity),
          1e-9,
        ),
      places: (a: (k: string) => unknown) => {
        const rows = chartRows(a);
        return rows
          ? placesOf(
              rows.flatMap((r) =>
                r.from == null ? [r.value] : [r.value, r.from],
              ),
            )
          : undefined;
      },
      hi: (a: (k: string) => unknown) => {
        const rows = chartRows(a);
        return rows
          ? rows.findIndex((r) => a("highlight") && r.label === a("highlight"))
          : undefined;
      },
      valueText: (a: (k: string) => unknown) =>
        a("unit") == null ? undefined : `{}${String(a("unit"))}`,
    },
  };
  /** A line chart's axis from its rows, as the stage works it out: from 0 (or the lowest value, when below), up a round
   * height in four steps (`niceMax`), and each value's tangent for the stage's monotone curve (Fritsch–Carlson, in values
   * per step: the curve's shape does not change with its scale). */
  function lineAxis(a: (k: string) => unknown) {
    const rows = chartRows(a);
    if (!rows) return null;
    const vs = rows.map((r) => r.value);
    const lo = Math.min(0, ...vs);
    const span = Math.max(1e-9, ...vs) - lo;
    const raw = span / 4;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10]
      .map((m) => m * p)
      .find((s) => s * 4 >= span)!;
    const tickPlaces = placesOf([step, lo]);
    const ticks = [0, 1, 2, 3, 4].map((i) =>
      (lo + step * i).toLocaleString("en-US", {
        minimumFractionDigits: tickPlaces,
        maximumFractionDigits: tickPlaces,
      }),
    );
    const n = vs.length;
    const m: number[] = [];
    for (let i = 0; i < n - 1; i++) m.push(vs[i + 1]! - vs[i]!);
    const tan = n > 1 ? [m[0]!] : [0];
    for (let i = 1; i < n - 1; i++)
      tan.push(m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2);
    if (n > 1) tan.push(m[n - 2]!);
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) {
        tan[i] = 0;
        tan[i + 1] = 0;
        continue;
      }
      const x = tan[i]! / m[i]!,
        y = tan[i + 1]! / m[i]!,
        r = x * x + y * y;
      if (r > 9) {
        tan[i] = (3 / Math.sqrt(r)) * x * m[i]!;
        tan[i + 1] = (3 / Math.sqrt(r)) * y * m[i]!;
      }
    }
    return {
      lo,
      peak: step * 4,
      ticks,
      tans: tan.map((v) => String(+v.toFixed(6))),
    };
  }
  /** A step flow's steps from the stage's one string ("Write: a sentence, Render: in the cloud"): each label and detail. */
  const stepsOf = (a: (k: string) => unknown) =>
    a("steps") == null
      ? null
      : String(a("steps"))
          .split(/,|\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => {
            const at = s.indexOf(":");
            return at < 0
              ? { label: s, detail: "" }
              : {
                  label: s.slice(0, at).trim(),
                  detail: s.slice(at + 1).trim(),
                };
          });
  /** A parameter the stage works out from other props when it is not given: a notification's icon letter. */
  const implied: Record<
    string,
    Record<string, (a: (k: string) => unknown) => unknown>
  > = {
    // white on an accent of one's own, the scheme's on-primary on its primary
    "callout-note": {
      onAccent: (a) => (a("accent") ? "#fff" : "{md.sys.color.on-primary}"),
    },
    "step-flow": {
      room: (a) => {
        const steps = stepsOf(a);
        return steps ? (steps.some((s) => s.detail) ? 1 : 0) : undefined;
      },
    },
    "bar-chart": chart.implied,
    "line-chart": {
      ...chart.implied,
      lo: (a: (k: string) => unknown) => lineAxis(a)?.lo,
      peak: (a: (k: string) => unknown) => lineAxis(a)?.peak,
      high: (a: (k: string) => unknown) =>
        chartRows(a)?.reduce((m, r) => Math.max(m, r.value), -Infinity),
    },
    "dumbbell-chart": {
      ...chart.implied,
      peak: (a: (k: string) => unknown) => {
        const top = chartRows(a)?.reduce(
          (m, r) => Math.max(m, r.value, r.from ?? 0),
          1e-9,
        );
        if (top == null) return undefined;
        const p = 10 ** Math.floor(Math.log10(top / 4));
        return (
          [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s * 4 >= top)! * 4
        );
      },
    },
    "phone-frame": screens,
    "laptop-frame": screens,
    "browser-frame": screens,
    "toast-note": {
      letter: (a) => {
        const icon = String(a("icon") ?? "");
        // app and title as the stage has them when unset (its schema's defaults)
        const app = String(a("app") ?? "Studio"),
          title = String(a("title") ?? "Render finished");
        return (
          (icon && !/[./]/.test(icon)
            ? icon
            : (app || title || "•").trim().charAt(0).toUpperCase()) || "•"
        );
      },
    },
  };
  /** A list the component's TSX takes otherwise than the stage, from this instance's props: a chart's rows, a step
   * flow's steps, items the stage takes as one string ("Figma, Slack" as ["Figma", "Slack"]), a cursor's arrival times
   * (missing ones 1.2 s apart); null leaves the TSX's default. */
  const splitList = (v: unknown, by: RegExp) =>
    v == null
      ? null
      : (Array.isArray(v) ? v.map(String) : String(v).split(by))
          .map((s) => s.trim())
          .filter(Boolean);
  const portedLists: Record<
    string,
    Record<string, (own: (k: string) => unknown) => string[] | null>
  > = {
    "bar-chart": chart.lists,
    "line-chart": {
      ...chart.lists,
      ticks: (own) => lineAxis(own)?.ticks ?? null,
      tans: (own) => lineAxis(own)?.tans ?? null,
    },
    "dumbbell-chart": chart.lists,
    "hub-spokes": { items: (own) => splitList(own("items"), /,|\n/) },
    "step-flow": {
      items: (own) => stepsOf(own)?.map((s) => s.label) ?? null,
      details: (own) => stepsOf(own)?.map((s) => s.detail) ?? null,
    },
    "marker-text": { marks: (own) => splitList(own("marks"), /,/) },
    "cursor-click": {
      at: (own) => {
        const v = own("at");
        if (v == null && own("stops") == null) return null;
        const given = Array.isArray(v) ? v.map(Number) : [];
        const stops = own("stops");
        const times: number[] = [];
        for (let i = 0; i < (Array.isArray(stops) ? stops.length : 0); i++)
          times.push(
            Number.isFinite(given[i])
              ? given[i]!
              : i
                ? times[i - 1]! + 1.2
                : 0.4,
          );
        return times.map(String);
      },
    },
  };
  /** A given prop the component's TSX takes as another value (an empty accent as the primary colour, a screenshot from
   * where the converted file is); not given, the TSX's default. */
  const given = (f: (v: unknown) => string) => (v: unknown) =>
    v == null ? null : f(v);
  const portedValues: Record<
    string,
    Record<string, (v: unknown) => string | null>
  > = {
    "callout-note": {
      accent: given((v) => String(v) || "{md.sys.color.primary}"),
    },
    "phone-frame": { src: given((v) => (v ? media(String(v)) : "")) },
    "laptop-frame": { src: given((v) => (v ? media(String(v)) : "")) },
    "cursor-click": {
      ring: given((v) => String(v) || "{md.sys.color.primary}"),
    },
    // an empty tab title reads New tab
    "browser-frame": {
      src: given((v) => (v ? media(String(v)) : "")),
      title: given((v) => String(v) || "New tab"),
    },
    // the stage uppercases it with CSS (text-transform)
    "chapter-card": { kicker: given((v) => String(v).toUpperCase()) },
  };
  /** A prop the component's TSX takes as another value (given or not: the prop, else undefined): an accent named by its
   * role, as the colour token it is; null leaves the TSX's default (an empty logo-draw mark is its built-in one). */
  const valued: Record<
    string,
    Record<string, (v: unknown, own: (k: string) => unknown) => string | null>
  > = {
    ...portedValues,
    "lower-third": {
      accent: (v) => (v == null ? null : `{md.sys.color.${String(v)}}`),
    },
    // a picture the project names, from where the converted file is
    "screen-card": {
      src: (v) => (v == null ? null : v ? media(String(v)) : ""),
    },
    "logo-draw": { d: (v) => String(v ?? "").trim() || null },
    // the set a scramble cycles through, by the stage's name for it (auto: CJK for a Chinese line), and the font by the
    // engine's name
    "decode-text": {
      glyphs: (v, own) => {
        const name = !(String(v) in GLYPH_SETS)
          ? /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(
              String(own("text") ?? "ACCESS GRANTED"),
            )
            ? "cjk"
            : "latin"
          : String(v);
        return GLYPH_SETS[name]!;
      },
      font: (v) => (v === "sans" ? "flex" : null),
    },
    // a mesh's four pools from the colours named (repeating in order), or the tone's own in this theme; the theme itself
    "mesh-gradient": {
      c0: (_, own) => meshPool(own, 0),
      c1: (_, own) => meshPool(own, 1),
      c2: (_, own) => meshPool(own, 2),
      c3: (_, own) => meshPool(own, 3),
      theme: () => (theme === "dark" ? "dark" : null),
    },
    "halftone-dots": {
      ink: (v) => (v == null || v === "" ? null : roleToken(String(v))),
    },
    "type-writer": {
      theme: () => (theme === "dark" ? "dark" : null),
    },
    "light-sweep": {
      theme: () => (theme === "dark" ? "dark" : null),
      top: () => (theme === "dark" ? "{md.sys.color.surface-container}" : null),
      bottom: () =>
        theme === "dark" ? "{md.sys.color.surface-container-lowest}" : null,
    },
  };
  /** Components whose lists are beats in seconds: sorted, as the stage sorts them. */
  const beatLists = new Set(["dot-field", "light-sweep"]);
  /** A list the component's TSX takes that the stage worked out from other props: a type-writer's keystrokes. */
  const listed: Record<
    string,
    Record<
      string,
      (own: (k: string) => unknown, duration: number) => string[] | null
    >
  > = {
    ...portedLists,
    "type-writer": {
      keys: (own) =>
        keystrokes(
          String(own("text") ?? "trymoga.app"),
          Number(own("cps")) || 14,
        ).map((s) => String(Number(s.toFixed(4)))),
    },
    // the claim's phrases, split after . ! ? or at | as the stage splits them
    "claim-slam": {
      phrases: (own) =>
        String(own("text") ?? "Faster. Simpler. Yours.")
          .split(/(?<=[.!?。！？])\s*|\s*\|\s*/)
          .map((p) => p.trim())
          .filter(Boolean),
    },
    // the stage's { at, to } steps as "at,to", in time order
    "nav-pill": {
      steps: (own) =>
        (
          (own("steps") as { at: number; to: number }[] | undefined) ?? [
            { at: 1.2, to: 2 },
            { at: 2.2, to: 1 },
            { at: 3, to: 3 },
          ]
        )
          .map((s) => ({ at: Number(s.at) || 0, to: Number(s.to) || 0 }))
          .sort((a, b) => a.at - b.at)
          .map((s) => `${s.at},${s.to}`),
    },
    "keyword-captions": {
      units: (own, d) => captionUnits(own, d).map((u) => u.text),
      info: (own, d) =>
        captionUnits(own, d).map(
          (u) =>
            `${u.page},${Number(u.at.toFixed(4))},${u.key ? 1 : 0},${u.space ? 1 : 0}`,
        ),
      spans: (own, d) =>
        captionTiming(own, d).spans.map(
          (s) => `${Number(s.at.toFixed(4))},${Number(s.to.toFixed(4))}`,
        ),
    },
  };
  /** keyword-captions' captions as the stage parses and times them (its component.ts): the spoken units of every caption
   * in order, each with its caption, when it is said, whether it is a [keyword] and whether a space comes before it. */
  const CAPTION_CJK = "\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef";
  const captionCjk = (s: string) => new RegExp(`[${CAPTION_CJK}]`).test(s);
  type CaptionUnit = { text: string; key: boolean; space: boolean };
  function parseCaption(line: string): CaptionUnit[] {
    const out: CaptionUnit[] = [];
    for (const part of line.split(/(\[[^\]]+\])/)) {
      if (!part) continue;
      if (/^\[[^\]]+\]$/.test(part))
        out.push({ text: part.slice(1, -1), key: true, space: false });
      else
        for (const u of part.match(
          new RegExp(`[${CAPTION_CJK}]|[^\\s${CAPTION_CJK}]+|\\s+`, "g"),
        ) ?? [])
          out.push({ text: u, key: false, space: /^\s+$/.test(u) });
    }
    return out;
  }
  const sayOf = (u: CaptionUnit, pace: number) =>
    u.space ? 0 : (captionCjk(u.text) ? [...u.text].length * 0.5 : 1) / pace;
  function captionTiming(own: (k: string) => unknown, end: number) {
    const lines = (
      (own("lines") as string[] | undefined) ?? [
        "One element per [caption]",
        "Words land as they are [said]",
        "Keywords [pop]",
      ]
    ).map(String);
    const cues = ((own("cues") as number[] | undefined) ?? []).map(Number);
    const pace = Math.min(6, Math.max(1, Number(own("pace")) || 2.6));
    const spans: { at: number; to: number }[] = [];
    let t = 0;
    let last = 0;
    lines.forEach((line, i) => {
      const cue = Number(cues[i]);
      const at = Math.max(Number.isFinite(cue) ? cue : t, last);
      last = at;
      const say = parseCaption(line).reduce((s, u) => s + sayOf(u, pace), 0);
      spans.push({ at, to: at + say + 0.6 });
      t = at + say + 0.6;
    });
    spans.forEach((s, i) => {
      const next = spans[i + 1];
      if (next) s.to = Math.min(s.to, next.at);
      else if (Number.isFinite(end) && end > s.at) s.to = Math.max(s.to, end);
    });
    return { lines, pace, spans };
  }
  function captionUnits(own: (k: string) => unknown, end: number) {
    const { lines, pace, spans } = captionTiming(own, end);
    return lines.flatMap((line, page) => {
      let said = spans[page]!.at;
      let space = false;
      const out: (CaptionUnit & { page: number; at: number })[] = [];
      for (const u of parseCaption(line)) {
        const at = said;
        said += sayOf(u, pace);
        if (u.space) space = true;
        else {
          out.push({ ...u, space, page, at });
          space = false;
        }
      }
      return out;
    });
  }
  /** type-writer's keystrokes (its component.ts): seconds from the start of typing to each character's, 0.7–1.3 of a
   * beat at random (the stage's hash), a beat longer after a space or a stop. */
  function keystrokes(text: string, cps: number): number[] {
    const chars = [...text];
    const beat = 1 / Math.min(40, Math.max(4, cps));
    const at: number[] = [];
    let t = 0;
    chars.forEach((c, i) => {
      at.push(t);
      const pause = /[.,!?;:。，！？；：、]/.test(c)
        ? 2.6
        : /\s/.test(c)
          ? 1.35
          : 1;
      t +=
        beat *
        (0.7 + 0.6 * stageHash(i, chars.length)) *
        (i === chars.length - 1 ? 1 : pause);
    });
    return at;
  }
  /** The stage components' hash: a number in [0, 1) from two integers. */
  function stageHash(a: number, b = 0): number {
    let x =
      (Math.imul(a | 0, 0x9e3779b1) ^
        Math.imul((b | 0) + 0x632be5ab, 0x85ebca6b)) >>>
      0;
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
    x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
    return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
  }
  /** A number prop the component's TSX takes as another value, from the instance's other props: a kinetic line's size
   * when it gave none (the stage's autoSize, for the longest the line gets). */
  const numbered: Record<
    string,
    Record<string, (v: number, own: (k: string) => unknown) => number>
  > = {
    "word-swap": {
      size: (v, own) => {
        if (v > 0) return v;
        const words = (own("words") as unknown[] | undefined) ?? [
          "faster",
          "clearer",
          "yours",
        ];
        const longest = words
          .map(String)
          .reduce((a, w) => (w.length > a.length ? w : a), "");
        return autoSize(
          `${String(own("lead") ?? "Make it")}${longest}${String(own("trail") ?? "")}`,
        );
      },
    },
  };
  /** The kinetic-type stage's type size at 1080p for a line no size was given for (kinetic.ts autoSize). */
  function autoSize(text: string): number {
    const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(
      text,
    );
    const n = [...text].length * (cjk ? 1.8 : 1);
    return n <= 10 ? 200 : n <= 18 ? 160 : n <= 30 ? 112 : n <= 48 ? 80 : 60;
  }
  /** A scheme role ("primary") as its colour token; a colour written out stays as it is. */
  const roleToken = (r: string) =>
    /^(#|rgb)/i.test(r.trim()) ? r.trim() : `{md.sys.color.${r.trim()}}`;
  /** mesh-gradient's pool i, as the stage picks it (component.ts): the named colours in turn, else the tone's in this theme. */
  function meshPool(own: (k: string) => unknown, i: number): string | null {
    const named = String(own("colors") ?? "")
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
    const fallback =
      own("tone") === "vivid"
        ? theme === "dark"
          ? [
              "primary-container",
              "tertiary-container",
              "primary",
              "secondary-container",
            ]
          : ["primary", "tertiary", "secondary-container", "primary-container"]
        : [
            "primary-container",
            "tertiary-container",
            "secondary-container",
            "surface-container-high",
          ];
    const list = named.length ? named : fallback;
    const v = roleToken(list[i % list.length]!);
    return v ===
      roleToken(
        [
          "primary-container",
          "tertiary-container",
          "secondary-container",
          "surface-container-high",
        ][i]!,
      )
      ? null
      : v;
  }
  const GLYPH_SETS: Record<string, string> = {
    latin: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
    digits: "0123456789",
    symbols: "!<>-_\\/[]{}=+*^?#%&$@",
    cjk: "永字八法山水日月风云光影声色天地人和动静开合",
  };
  /** A component sized by its own box rather than scaled from 1080p: its TSX takes the box as `boxW` × `boxH`. */
  const boxed = new Set(["stat-tile", "stagger-list", "nav-pill"]);

  /** @moga/industrial-ui's components (examples/industrial-ui): their colours are the pack's palette for the
   * instance's `theme` (auto follows the film: light-dark), `accent` and `paper`, worked out here and passed as colour
   * parameters, since a TSX colour cannot yet be chosen by a string parameter. Each component declares the ones it uses. */
  const industrialUi = new Set([
    "big-word",
    "boot-readout",
    "chip-grid",
    "curve-plot",
    "cut-button",
    "hud-chrome",
    "ledger-table",
    "outline-word",
    "record-list",
    "screen-card",
    "section-head",
    "shutter-wipe",
    "spec-table",
    "swatch-row",
    "terminal-card",
    "ticker-band",
    "wide-title",
  ]);
  /** A picture's size in pixels from its header (PNG, JPEG, WebP), or null. */
  function pictureSize(file: string): { w: number; h: number } | null {
    let b: Uint8Array;
    try {
      b = fs.readFileSync(file) as Uint8Array;
    } catch {
      return null;
    }
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const ascii = (from: number, to: number) =>
      String.fromCharCode(...b.subarray(from, to));
    const u24le = (i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
    if (b.length >= 24 && v.getUint32(0) === 0x89504e47)
      return { w: v.getUint32(16), h: v.getUint32(20) };
    if (b.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
      const kind = ascii(12, 16);
      if (kind === "VP8X") return { w: 1 + u24le(24), h: 1 + u24le(27) };
      if (kind === "VP8L") {
        const x = v.getUint32(21, true);
        return { w: (x & 0x3fff) + 1, h: ((x >> 14) & 0x3fff) + 1 };
      }
      return {
        w: v.getUint16(26, true) & 0x3fff,
        h: v.getUint16(28, true) & 0x3fff,
      };
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i + 9 < b.length; ) {
        if (b[i] !== 0xff) return null;
        const m = b[i + 1]!;
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
          return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) };
        i += 2 + v.getUint16(i + 2);
      }
    }
    return null;
  }

  /** industrial-ui's props that are lists written as one string, as the lists its TSX takes. */
  function industrialLists(
    tag: string,
    a: (k: string) => unknown,
  ): Record<string, string[]> {
    // big-word: its word a character at a time
    if (tag === "big-word")
      return { letters: [...String(a("word") ?? "MOTION")] };
    // chip-grid: its tiles, `no|label` a row
    if (tag === "chip-grid") {
      const r = rows(String(a("tiles") ?? schemaDefault(tag, "tiles") ?? ""));
      return {
        numbers: r.map((x) => x[0] ?? ""),
        labels: r.map((x) => x[1] ?? ""),
      };
    }
    // spec-table: its header row (a first row starting with #), and its cells a row at a time, each in the one list
    // its kind draws (a short Chinese name, a wide English label, or a value), the others holding "" there
    if (tag === "spec-table") {
      const t = specTable(a);
      const pick = (kind: string) =>
        t.body.flatMap((r) =>
          t.cols.map((_, j) =>
            t.kind(r[j] ?? "") === kind ? (r[j] ?? "") : "",
          ),
        );
      return {
        head: t.head,
        cn: pick("cn"),
        en: pick("en"),
        v: pick("v"),
        tags: t.body.map((_, i) => String(i + 1).padStart(2, "0")),
      };
    }
    // boot-readout: its rows, `LABEL|中文|value`, the value in `vals` or, when Chinese, in `cjkVals`
    if (tag === "boot-readout") {
      const r = rows(String(a("rows") ?? schemaDefault(tag, "rows") ?? ""));
      const cjk = (v: string) => /[\u4e00-\u9fff]/.test(v);
      return {
        tags: r.map((_, i) => String(i + 1).padStart(2, "0")),
        labels: r.map((c) =>
          c[1] ? `${c[0] ?? ""}\u2002\u2009${c[1]}` : (c[0] ?? ""),
        ),
        vals: r.map((c) => (cjk(c[2] ?? "") ? "" : (c[2] ?? ""))),
        cjkVals: r.map((c) => (cjk(c[2] ?? "") ? (c[2] ?? "") : "")),
      };
    }
    // ledger-table: its header row, and its cells under it a row at a time, figures in `figs` and words in `words`
    if (tag === "ledger-table") {
      const r = rows(String(a("cells") ?? schemaDefault(tag, "cells") ?? ""));
      const nc = Math.max(1, ...r.map((x) => x.length));
      const body = r
        .slice(1)
        .flatMap((x) => Array.from({ length: nc }, (_, j) => x[j] ?? ""));
      const isFigure = (v: string) =>
        /^[\d.,:%/+\-\s]+[A-Za-z%]*\s*[A-Za-z]*$/.test(v.trim()) &&
        /\d/.test(v);
      const fig = (v: string, j: number) => j % nc > 0 && isFigure(v);
      return {
        heads: Array.from({ length: nc }, (_, j) => r[0]?.[j] ?? ""),
        words: body.map((v, j) => (fig(v, j) ? "" : v)),
        figs: body.map((v, j) => (fig(v, j) ? v : "")),
      };
    }
    // curve-plot: its curves, `LABEL|中文|curve`, each plotted as the stage plots it, `sz` square (curvePlot)
    if (tag === "curve-plot") {
      const r = rows(String(a("curves") ?? schemaDefault(tag, "curves") ?? ""));
      const { sz } = curvePlot(a, r.length);
      return {
        labels: r.map((c) => c[0] ?? ""),
        cns: r.map((c) => c[1] ?? ""),
        kinds: r.map((c) =>
          ["snap", "mech", "ease"].includes(c[2] ?? "") ? c[2]! : "snap",
        ),
        paths: r.map((c) => curvePath(c[2] ?? "snap", sz)),
      };
    }
    // terminal-card: its answer lines, a row's cells joined as the stage joins them
    if (tag === "terminal-card")
      return {
        outs: rows(
          String(a("output") ?? schemaDefault(tag, "output") ?? ""),
        ).map((r) => r.join(" | ")),
      };
    // swatch-row: its colours, named (an accent's name) or written, and their names
    if (tag === "swatch-row") {
      const names = swatchNames(a);
      return { labels: names, colours: names.map((n) => iuAccents[n] ?? n) };
    }
    // wide-title: its meta lines, `label|value` a row
    if (tag === "wide-title") {
      const r = rows(String(a("meta") ?? schemaDefault(tag, "meta") ?? ""));
      return {
        metaLabels: r.map((c) => c[0] ?? ""),
        metaValues: r.map((c) => c[1] ?? ""),
      };
    }
    // record-list: its records, `tag|date|name|count` a row, and its totals, `value|unit|LABEL` a row
    if (tag === "record-list") {
      const r = rows(String(a("rows") ?? schemaDefault(tag, "rows") ?? ""));
      const ts = rows(
        String(a("totals") ?? schemaDefault(tag, "totals") ?? ""),
      );
      const col = (x: string[][], j: number) => x.map((c) => c[j] ?? "");
      return {
        tags: col(r, 0),
        dates: col(r, 1),
        names: col(r, 2),
        counts: col(r, 3),
        tfinal: col(ts, 0),
        tunits: col(ts, 1),
        tlabels: col(ts, 2),
      };
    }
    return {};
  }

  /** spec-table's rows and columns, as its stage copy lays them out: the header if there is one, the rows under it,
   * how a cell is drawn, and each column's left edge and width in a box `w` wide (CSS grid: `px` columns as written,
   * `fr` ones sharing the rest, 24 apart, after a 64-wide tag column when numbered) */
  function specTable(a: (k: string) => unknown, w = 0) {
    const all = rows(
      String(a("rows") ?? schemaDefault("spec-table", "rows") ?? ""),
    );
    const hasHead = !!all[0]?.[0]?.startsWith("#");
    const head = hasHead
      ? all[0]!.map((x, i) => (i === 0 ? x.slice(1).trim() : x))
      : [];
    const body = hasHead ? all.slice(1) : all;
    const nc = Math.max(1, ...all.map((r) => r.length));
    const k = Number(a("scale") ?? 1) || 1;
    const numbered = a("numbered") !== false;
    const spec = String(a("columns") ?? "").trim();
    const tracks = spec
      ? spec.split(/\s+/)
      : Array.from({ length: nc }, (_, i) => (i === nc - 1 ? "2fr" : "1fr"));
    const all2 = [...(numbered ? [`${64 * k}px`] : []), ...tracks];
    const gap = 24 * k;
    const fixed = all2.reduce(
      (s, x) => s + (x.endsWith("fr") ? 0 : parseFloat(x) || 0),
      0,
    );
    const frs = all2.reduce(
      (s, x) => s + (x.endsWith("fr") ? parseFloat(x) || 1 : 0),
      0,
    );
    const free = Math.max(0, w - fixed - gap * (all2.length - 1));
    const widths = all2.map((x) =>
      x.endsWith("fr")
        ? frs
          ? (free * (parseFloat(x) || 1)) / frs
          : 0
        : parseFloat(x) || 0,
    );
    const lefts = widths.map((_, i) =>
      widths.slice(0, i).reduce((s, x) => s + x + gap, 0),
    );
    const off = numbered ? 1 : 0;
    const cols = Array.from({ length: nc }, (_, j) => ({
      x: lefts[j + off] ?? w,
      w: widths[j + off] ?? 0,
    }));
    const kind = (v: string) =>
      /[\u4e00-\u9fff]/.test(v) && v.length <= 8
        ? "cn"
        : /^[A-Z][A-Z0-9 /&.+-]*$/.test(v)
          ? "en"
          : "v";
    return { head, body, cols, kind };
  }

  /** curve-plot's square: its plots side by side across the box, 40 apart at 640 wide, at most half its height */
  function curvePlot(a: (k: string) => unknown, n: number) {
    const W = Number(a("@w")) || 800,
      H = Number(a("@h")) || 460;
    const gap = 40 * (W / 640);
    return {
      sz: Math.min((W - gap * (Math.max(1, n) - 1)) / Math.max(1, n), H * 0.5),
    };
  }
  /** A cubic-bezier easing (snap, mech, ease, or x1,y1,x2,y2) plotted in a square `sz` wide, its start at the bottom left,
   * at 48 steps across as the stage samples it. */
  function curvePath(curve: string, sz: number): string {
    const named: Record<string, number[]> = {
      snap: [0.16, 1, 0.3, 1],
      mech: [0.7, 0, 0.2, 1],
      ease: [0.2, 0.7, 0.1, 1],
    };
    const nums = curve.split(",").map(Number);
    const [x1, y1, x2, y2] =
      nums.length === 4 && nums.every(Number.isFinite)
        ? nums
        : (named[curve] ?? named.snap!);
    const fn = iuBezier(x1!, y1!, x2!, y2!);
    return Array.from(
      { length: 49 },
      (_, j) =>
        `${j ? "L" : "M"}${((j / 48) * sz).toFixed(1)} ${(sz - fn(j / 48) * sz).toFixed(1)}`,
    ).join("");
  }

  /** swatch-row's colours as the stage lists them: comma or line separated */
  function swatchNames(a: (k: string) => unknown): string[] {
    return rows(
      String(a("swatches") ?? schemaDefault("swatch-row", "swatches") ?? ""),
    )
      .flat()
      .flatMap((x) => x.split(","))
      .map((x) => x.trim())
      .filter(Boolean);
  }

  /** industrial-ui texts that keep their spaces as written (CSS white-space: pre). */
  const preformatted = new Set([
    "section-head.cn",
    "shutter-wipe.label",
    "ticker-band.run",
  ]);
  /** A prop's default in the project's own copy of the component (its schema.json). */
  function schemaDefault(tag: string, prop: string): unknown {
    try {
      return JSON.parse(
        fs.readFileSync(
          path.join(dir, "components", tag, "schema.json"),
          "utf8",
        ),
      ).properties?.[prop]?.default;
    } catch {
      return undefined;
    }
  }
  function industrialColours(
    tag: string,
    a: (k: string) => unknown,
  ): Record<string, string> {
    const pal = (th: "light" | "dark") =>
      iuPalette(
        th,
        String(a("accent") ?? "yellow"),
        String(a("paper") ?? "neutral"),
      );
    const th = a("theme");
    const pick = (f: (p: IuPalette) => string) => {
      if (th === "light" || th === "dark") return f(pal(th));
      const [l, d] = [f(pal("light")), f(pal("dark"))];
      return l === d ? l : `light-dark(${l}, ${d})`;
    };
    const own: Record<string, (p: IuPalette) => string> = {
      paperColor: (p) => p.paper,
      panel: (p) => p.panel,
      ink: (p) => p.ink,
      ink2: (p) => p.ink2,
      rule: (p) => p.rule,
      chip: (p) => p.chip,
      signal: (p) => p.signal,
      onSignal: (p) => p.onSignal,
      trace: (p) => p.trace,
      tagBg: (p) => p.tagBg,
      tagFg: (p) => p.tagFg,
      bar: (p) => p.bar,
      barText: (p) => p.barText,
    };
    if (tag === "shutter-wipe") {
      const which = String(a("palette") ?? "ink");
      // what the slabs are, and the label on them
      own.slab = (p) =>
        which === "accent" ? p.signal : which === "paper" ? p.paper : p.bar;
      own.labelColor = (p) => (which === "accent" ? p.onSignal : p.signal);
      own.panelLabel = (p) => (which === "accent" ? p.onSignal : p.barText);
    }
    if (tag === "hud-chrome") {
      const grid = a("ground") === "grid";
      own.groundLine = (p) => iuAlpha(p.ink, grid ? 0.07 : 0.13);
      own.frameLine = (p) => iuAlpha(p.ink, 0.28);
      own.tickLine = (p) => iuAlpha(p.ink, 0.55);
      own.hatchLine = (p) => iuAlpha(p.ink, 0.22);
    }
    if (tag === "outline-word")
      own.line = (p) => iuAlpha(p.ink, Number(a("strength") ?? 0.16));
    const words: Record<string, string> = {};
    if (tag === "ticker-band") {
      // the run as the stage writes it: each item as `//  item  `, repeated to cover the band twice over
      const items = rows(
        String(a("items") ?? schemaDefault(tag, "items") ?? ""),
      ).map((r) => r.join(" "));
      const one = items.map((x) => `//  ${x}  `).join("");
      const W = Number(a("@w")) || 1920,
        H = Number(a("@h")) || 40;
      const copies = Math.max(
        2,
        Math.ceil((2 * W) / Math.max(1, one.length * H * 0.5)) + 1,
      );
      words.run = one.repeat(copies);
      words.copies = String(copies);
    }
    if (tag === "spec-table") {
      // its columns, at most six, across its box
      const { cols } = specTable(a, Number(a("@w")) || 1100);
      words.ncols = String(cols.length);
      for (let j = 0; j < 6; j++) {
        words[`x${j}`] = String(cols[j]?.x ?? 0);
        words[`w${j}`] = String(cols[j]?.w ?? 0);
      }
    }
    if (tag === "record-list") {
      // the counter padded to its digits, and the first four totals' values (and their decimals) to count up to
      const ends = [a("from") ?? 2600, a("to") ?? 2780].map(
        (x) => String(Math.round(Math.abs(Number(x) || 0))).length,
      );
      words.counterText =
        "0".repeat(
          Math.max(0, Math.round(Number(a("digits") ?? 6)) - Math.max(...ends)),
        ) + "{}";
      const ts = rows(
        String(a("totals") ?? schemaDefault(tag, "totals") ?? ""),
      );
      for (let j = 0; j < 4; j++) {
        const raw = (/[\d,]*\.?\d+/.exec(ts[j]?.[0] ?? "")?.[0] ?? "0").replace(
          /,/g,
          "",
        );
        words[`tv${j}`] = String(Number(raw) || 0);
        words[`td${j}`] = String(
          raw.includes(".") ? Math.min(2, raw.split(".")[1]!.length) : 0,
        );
      }
    }
    if (tag === "wide-title") {
      // the Chinese title split round the words on the accent (all of it when no mark is given)
      const sub = String(a("sub") ?? schemaDefault(tag, "sub") ?? "");
      const mark = String(a("mark") ?? "") || sub;
      const at = mark ? sub.indexOf(mark) : -1;
      [words.subA, words.subM, words.subB] =
        at < 0
          ? [sub, "", ""]
          : [sub.slice(0, at), mark, sub.slice(at + mark.length)];
      own.hatchLine = (p) => iuAlpha(p.ink, 0.22);
    }
    if (tag === "terminal-card") {
      // the prompt and the command as one line, typed after the prompt
      const prompt = String(a("prompt") ?? "$");
      words.line = `${prompt} ${String(a("command") ?? schemaDefault(tag, "command") ?? "")}`;
      words.lead = String([...prompt].length + 1);
    }
    if (tag === "swatch-row") {
      // each chip's side and the gap between them, as the stage fits them in its box
      const n = Math.max(1, swatchNames(a).length);
      const W = Number(a("@w")) || 600,
        H = Number(a("@h")) || 160;
      const side = Math.min(
        H - (a("names") !== false ? 40 : 0),
        (W - (n - 1) * 20) / n,
      );
      words.side = String(side);
      words.gap = String(n > 1 ? Math.min(28, (W - side * n) / (n - 1)) : 0);
    }
    if (tag === "curve-plot") {
      const n = rows(
        String(a("curves") ?? schemaDefault(tag, "curves") ?? ""),
      ).length;
      words.sz = String(curvePlot(a, n).sz);
    }
    if (tag === "section-head") {
      // the mark lies on the Chinese title when it holds the words, else on the body
      const mark = String(a("mark") ?? "");
      words.markOn =
        mark && String(a("cn") ?? "").includes(mark) ? "cn" : "body";
      own.bodyColor = (p) => (a("bodyStyle") === "bold" ? p.ink : p.ink2);
    }
    return {
      ...Object.fromEntries(Object.entries(own).map(([k, f]) => [k, pick(f)])),
      ...words,
    };
  }

  /** A project component the engine has in TSX: an instance of it, its props as its parameters (a boolean as 1 or 0, a
   * number keyed where it moves), timed by the element (its `duration` is how long the element is on screen), at its
   * place, and scaled as the stage scales it (1 at a box 1080 high). */
  function libraryComponent(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const tag = String(P(n0).tag);
    const file = libraryFile(tag)!;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const names = Object.fromEntries(
      Object.entries(renamed[tag] ?? {}).map(([k, v]) => [v, k]),
    );
    const attrs: string[] = [];
    const sized = ["width", "height"].every((b) =>
      libraryParams(file).some((d) => d.name === b),
    );
    const derived = industrialUi.has(tag)
      ? industrialColours(tag, (k) =>
          k === "@w" ? P(n0).w : k === "@h" ? P(n0).h : a(n0, k),
        )
      : {};
    for (const d of libraryParams(file)) {
      if (sized && (d.name === "width" || d.name === "height")) continue;
      const k = names[d.name] ?? d.name;
      if (d.type === "list") {
        const derive = listed[tag]?.[d.name];
        const raw = derive
          ? derive((o) => a(n0, names[o] ?? o), Number(l.end) - Number(l.start))
          : (a(n0, k) ??
            (industrialUi.has(tag)
              ? industrialLists(tag, (k) =>
                  k === "@w" ? P(n0).w : k === "@h" ? P(n0).h : a(n0, k),
                )[d.name]
              : undefined));
        // a list the stage wrote as one comma string ("1.6, 3.2"): its items, numbers in order
        const items =
          typeof raw === "string"
            ? raw
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean)
            : raw;
        const sorted =
          beatLists.has(tag) &&
          Array.isArray(items) &&
          items.every((x) => Number.isFinite(Number(x)))
            ? [...items].sort((x, y) => Number(x) - Number(y))
            : items;
        const v = Array.isArray(sorted) ? sorted.map(String) : null;
        if (v && JSON.stringify(v) !== JSON.stringify(d.default))
          attrs.push(`${d.name}={[${v.map(str).join(", ")}]}`);
        continue;
      }
      if (d.type === "string" || d.type === "color") {
        const raw =
          a(n0, k) ??
          implied[tag]?.[d.name]?.((p) => a(n0, p)) ??
          derived[d.name];
        const as = valued[tag]?.[d.name];
        let v = as
          ? as(raw, (o) => a(n0, names[o] ?? o))
          : raw == null
            ? null
            : String(raw);
        // industrial-ui's one-line texts collapse runs of spaces, as its CSS does (white-space: nowrap or pre-line)
        if (
          v != null &&
          industrialUi.has(tag) &&
          d.type === "string" &&
          !preformatted.has(`${tag}.${d.name}`)
        )
          v = v.replace(/[ \t]+/g, " ");
        // a JSX attribute string takes no escapes: one with a line break is written as an expression
        if (v != null && v !== d.default)
          attrs.push(
            /[\n"\\]/.test(v)
              ? `${d.name}={${str(v)}}`
              : `${d.name}=${attr_(v)}`,
          );
        continue;
      }
      const as = numbered[tag]?.[d.name];
      const v = (n: number) => {
        const x = a(n, k) ?? implied[tag]?.[d.name]?.((p) => a(n, p));
        // an industrial-ui clock counts frames at the film's rate
        if (x == null && d.name === "rate" && industrialUi.has(tag)) return fps;
        // a number the converter works out for it (ticker-band's copies)
        if (x == null && derived[d.name] != null)
          return Number(derived[d.name]);
        // and its box, which it anchors itself in (a corner, or an edge)
        if (
          x == null &&
          (d.name === "boxW" || d.name === "boxH") &&
          industrialUi.has(tag)
        )
          return (
            Number(P(n)[d.name === "boxW" ? "w" : "h"]) || Number(d.default)
          );
        // and the size of the picture it shows (screen-card), which it lays out at its own width
        if (
          x == null &&
          (d.name === "imageW" || d.name === "imageH") &&
          industrialUi.has(tag)
        ) {
          const src = a(n0, "src");
          const size = src
            ? pictureSize(path.resolve(out, media(String(src))))
            : null;
          return size
            ? size[d.name === "imageW" ? "w" : "h"]
            : Number(d.default);
        }
        const plain =
          x === true
            ? 1
            : x === false
              ? 0
              : x == null || x === ""
                ? Number(d.default)
                : Number(x);
        return as ? as(plain, (o) => a(n, names[o] ?? o)) : plain;
      };
      const at = attr(d.name, v, n0, n1, fps, t0, Number(d.default));
      if (at) attrs.push(at);
    }
    const end = Number(l.end) - Number(l.start);
    if (Number.isFinite(end) && end > 0) attrs.push(`duration={${sec(end)}}`);
    // a component laid out in its element's box (it declares `width` and `height`) is given the box, at scale 1
    if (sized)
      attrs.push(
        `width={${num(Number(P(n0).w) || 1920)}}`,
        `height={${num(Number(P(n0).h) || 1080)}}`,
      );
    if (boxed.has(tag))
      for (const [name, k] of [
        ["boxW", "w"],
        ["boxH", "h"],
      ] as const) {
        const at = attr(name, (n) => Number(P(n)[k]) || 0, n0, n1, fps, t0);
        if (at) attrs.push(at);
      }
    // industrial-ui draws in pixels whatever its box (it reads the box only to anchor itself): never scaled
    const k =
      sized || boxed.has(tag) || industrialUi.has(tag)
        ? 1
        : (Number(P(n0).h) || 1080) / 1080;
    const Tag = w.import(tagOf(tag), path.relative(out, file));
    if (Math.abs(k - 1) < 1e-9)
      w.line(
        depth,
        `<${Tag} id=${attr_(l.id)} ${[...place, ...attrs].join(" ")} />`,
      );
    else {
      w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
      w.line(
        depth + 1,
        `<${Tag} id="c" scale={${num(k)}} ${attrs.join(" ")} />`,
      );
      w.line(depth, "</Group>");
    }
  }

  /** An icon (Lucide's nodes, 24 × 24) as SVG path data. */
  function iconPath(tag: string, a: Record<string, string>): string | null {
    const n = (k: string) => Number(a[k]) || 0;
    switch (tag) {
      case "path":
        return a.d ?? null;
      case "line":
        return `M${n("x1")} ${n("y1")}L${n("x2")} ${n("y2")}`;
      case "circle": {
        const [x, y, r] = [n("cx"), n("cy"), n("r")];
        return `M${x - r} ${y}A${r} ${r} 0 1 0 ${x + r} ${y}A${r} ${r} 0 1 0 ${x - r} ${y}Z`;
      }
      case "ellipse": {
        const [x, y, rx, ry] = [n("cx"), n("cy"), n("rx"), n("ry")];
        return `M${x - rx} ${y}A${rx} ${ry} 0 1 0 ${x + rx} ${y}A${rx} ${ry} 0 1 0 ${x - rx} ${y}Z`;
      }
      case "rect": {
        const [x, y, wd, ht] = [n("x"), n("y"), n("width"), n("height")];
        const r = Math.min(n("rx") || n("ry"), wd / 2, ht / 2);
        if (!r) return `M${x} ${y}H${x + wd}V${y + ht}H${x}Z`;
        return `M${x + r} ${y}H${x + wd - r}A${r} ${r} 0 0 1 ${x + wd} ${y + r}V${y + ht - r}A${r} ${r} 0 0 1 ${x + wd - r} ${y + ht}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + ht - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
      }
      case "polyline":
      case "polygon": {
        const v = (a.points ?? "")
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        let d = "";
        for (let i = 0; i + 1 < v.length; i += 2)
          d += `${i ? "L" : "M"}${v[i]} ${v[i + 1]}`;
        return d ? d + (tag === "polygon" ? "Z" : "") : null;
      }
    }
    return null;
  }

  /** The colour a role names (`var(--md-sys-color-x)`), or a colour mixed from two, as rgba, in the project's theme. */
  function roleColor(c: Compiled, v: string): [number, number, number, number] {
    const m = /^var\(--md-sys-color-([a-z-]+)\)$/.exec(v);
    const css = m
      ? String(resolve(`{md.sys.color.${m[1]}}`, c.tokens, theme) ?? "")
      : v;
    return rgba(css) ?? [0, 0, 0, 0];
  }
  const parseRgba = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
  const mixRgba = (a: number[], b: number[], k: number) => {
    // premultiplied, as color-mix in srgb mixes
    const pa = [a[0]! * a[3]!, a[1]! * a[3]!, a[2]! * a[3]!],
      pb = [b[0]! * b[3]!, b[1]! * b[3]!, b[2]! * b[3]!];
    const al = a[3]! + (b[3]! - a[3]!) * k;
    if (al <= 0) return "rgba(0, 0, 0, 0)";
    const ch = (i: number) => Math.round((pa[i]! + (pb[i]! - pa[i]!) * k) / al);
    return `rgba(${ch(0)}, ${ch(1)}, ${ch(2)}, ${+al.toFixed(4)})`;
  };

  /**
   * An <m3e-icon-button> from basics: its face a rounded Rect (the corner and colours toggled `selected` of the way,
   * squished by `pressed`), its border inside the face, and the Lucide icon's strokes as Paths in the middle.
   */
  /** The project's own <m3e-icon-button> code (its sizes, colours and icons), when it has it. */
  const iconButtonKit = await (async () => {
    const lib = path.resolve(dir!, "components/m3e-icon-button");
    if (!fs.existsSync(path.join(lib, "m3e.ts"))) return null;
    const m3e = await host.importModule(path.join(lib, "m3e.ts"));
    const icons = await host.importModule(path.join(lib, "icons.ts"));
    return { m3e, ICONS: icons.ICONS, ALIASES: icons.ALIASES };
  })();

  function iconButton(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    if (!iconButtonKit)
      return why(
        "component <m3e-icon-button> (its files are not in the project)",
      );
    const { m3e, ICONS, ALIASES } = iconButtonKit;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const size =
      (String(a(n0, "size") ?? "s") as string) in m3e.SIZES
        ? String(a(n0, "size") ?? "s")
        : "s";
    const S = m3e.SIZES[size];
    const variant = String(a(n0, "variant") ?? "filled"),
      shape = String(a(n0, "shape") ?? "round"),
      toggle = !!a(n0, "toggle"),
      widthKind = String(a(n0, "width") ?? "default");
    const sel = (n: number) => Number(a(n, "selected")) || 0,
      press = (n: number) => Number(a(n, "pressed")) || 0;
    const wd =
      widthKind === "narrow" ? S.narrow : widthKind === "wide" ? S.wide : S.h;
    // the colours either side of the toggle, as m3e.ts buttonColors gives them at 0 and 1
    const off = m3e.buttonColors(
        variant === "standard" ? "standard" : variant,
        0,
        toggle,
      ),
      on = m3e.buttonColors(
        variant === "standard" ? "standard" : variant,
        1,
        toggle,
      );
    // each colour at a frame, as premultiplied-mixed rgba numbers
    const mixed = (k: "bg" | "fg" | "border") => {
      const [x, y] = [String(off[k]), String(on[k])];
      const a0 =
        x === "transparent"
          ? [...roleColor(c, y).slice(0, 3), 0]
          : roleColor(c, x);
      const a1 =
        y === "transparent"
          ? [...roleColor(c, x).slice(0, 3), 0]
          : roleColor(c, y);
      return (n: number) =>
        parseRgba(mixRgba(a0, a1, Math.max(0, Math.min(1, sel(n)))));
    };
    const ends = (k: "bg" | "fg" | "border") => (n: number) =>
      mixRgba(mixed(k)(n), mixed(k)(n), 0);
    // pressed lays the content colour over the face at 10 % (m3e.ts stateLayer)
    const face = (n: number) =>
      mixRgba(
        mixed("bg")(n),
        mixed("fg")(n),
        Math.max(0, Math.min(1, press(n))) * 0.1,
      );
    const radius = attr(
      "radius",
      (n) => m3e.buttonCorner(size, shape, sel(n), toggle, press(n)),
      n0,
      n1,
      fps,
      t0,
      0,
    );
    const fill = colorAttr("fill", face, n0, n1, fps, t0);
    const border =
      off.border === "transparent" && on.border === "transparent"
        ? null
        : colorAttr("stroke", ends("border"), n0, n1, fps, t0);
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    w.line(
      depth + 1,
      `<Rect id="face" w={${wd}} h={${S.h}} ${[radius, fill, border, border ? `strokeWidth={${S.outline}}` : ""].filter(Boolean).join(" ")} />`,
    );
    const name = String(a(n0, "icon") ?? "");
    const nodes = ICONS[name] ?? ICONS[ALIASES[name] ?? ""];
    if (!nodes) why(`m3e-icon-button icon "${name}" not found`);
    else {
      const fg = colorAttr("stroke", ends("fg"), n0, n1, fps, t0);
      const sw = S.icon >= 32 ? 2.25 : 2;
      w.line(depth + 1, `<Group id="icon" scale={${num(S.icon / 24)}}>`);
      (nodes as [string, Record<string, string>][]).forEach(([tag, at], i) => {
        const d = iconPath(tag, at);
        if (!d) return why(`m3e-icon-button icon <${tag}>`);
        w.line(
          depth + 2,
          `<Path id=${attr_(`p${i}`)} x={-12} y={-12} d=${attr_(d)} ${fg} strokeWidth={${sw}} />`,
        );
      });
      w.line(depth + 1, "</Group>");
    }
    w.line(depth, "</Group>");
  }

  /** Lucide icon strokes as Paths in a `size` box from (x, y), in `stroke` (an attribute), as the kit's icon() draws them. */
  function iconPaths(
    w: Writer,
    depth: number,
    id: string,
    name: string,
    x: number,
    y: number,
    size: number,
    stroke: string,
    why: (s: string) => void,
  ) {
    const { ICONS, ALIASES } = iconButtonKit!;
    const nodes = ICONS[name] ?? ICONS[ALIASES[name] ?? ""];
    if (!nodes) return why(`icon "${name}" not found`);
    w.line(
      depth,
      `<Group id=${attr_(id)} x={${num(x)}} y={${num(y)}} scale={${num(size / 24)}}>`,
    );
    (nodes as [string, Record<string, string>][]).forEach(([tag, at], i) => {
      const d = iconPath(tag, at);
      if (!d) return why(`icon <${tag}>`);
      w.line(
        depth + 1,
        `<Path id=${attr_(`p${i}`)} d=${attr_(d)} ${stroke} strokeWidth={${size >= 32 ? 2.25 : 2}} />`,
      );
    });
    w.line(depth, "</Group>");
  }

  /**
   * An <m3e-text-field> from basics, as its component.ts lays it out: the field (a Rect, its border inside it, or a
   * filled one with a line under it), the label floating up and shrinking as `focused` or a typed value lifts it (on
   * the surface's colour where it crosses an outlined border), the value typed in (`typed` of its characters) with the
   * caret after it while focused, blinking on `phase`, an icon and a supporting line.
   */
  function textField(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    if (!iconButtonKit)
      return why("component <m3e-text-field> (its kit is not in the project)");
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const lerp = (x: number, y: number, k: number) => x + (y - x) * k;
    const filled = a(n0, "variant") === "filled";
    const label = String(a(n0, "label") ?? ""),
      value = String(a(n0, "value") ?? ""),
      supporting = String(a(n0, "supporting") ?? ""),
      icon = String(a(n0, "icon") ?? "");
    const W = Number(a(n0, "width")) || 280;
    const H = 56 + (supporting ? 4 + 16 : 0);
    const left = icon ? 52 : 16;
    const f = (n: number) => clamp(Number(a(n, "focused")) || 0);
    const shown = (n: number) =>
      Math.round(clamp(Number(a(n, "typed")) || 0) * [...value].length);
    const up = (n: number) => clamp(Math.max(f(n), shown(n) > 0 ? 1 : 0));
    const role = (r: string) => roleColor(c, `var(--md-sys-color-${r})`);
    const between = (x: string, y: string) => (n: number) =>
      mixRgba(role(x), role(y), f(n));
    const T = (name: string, fn: (n: number) => number, d?: number) =>
      attr(name, fn, n0, n1, fps, t0, d);
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    w.line(
      depth + 1,
      `<Group id="face" x={${num(-W / 2)}} y={${num(-H / 2)}}>`,
    );
    const d = depth + 2;
    if (filled) {
      w.line(
        d,
        `<Rect id="field" x={${num(W / 2)}} y={28} w={${num(W)}} h={56} radiusTopLeft={4} radiusTopRight={4} fill=${attr_(mixRgba(role("surface-container-highest"), role("surface-container-highest"), 0))} />`,
      );
      const lw = (n: number) => lerp(1, 2, f(n));
      w.line(
        d,
        `<Rect id="line" x={${num(W / 2)}} ${T("y", (n) => 56 - lw(n) / 2)} ${T("h", lw)} w={${num(W)}} ${colorAttr("fill", between("on-surface-variant", "primary"), n0, n1, fps, t0)} />`,
      );
    } else {
      // the border inside the field, as an inset shadow draws it
      const sw = (n: number) => lerp(1, 2, f(n));
      w.line(
        d,
        `<Rect id="field" x={${num(W / 2)}} y={28} ${T("w", (n) => W - sw(n))} ${T("h", (n) => 56 - sw(n))} radius={4} ${colorAttr("stroke", between("outline", "primary"), n0, n1, fps, t0)} ${T("strokeWidth", sw)} />`,
      );
    }
    if (icon)
      iconPaths(
        w,
        d,
        "icon",
        icon,
        12,
        16,
        24,
        `stroke=${attr_(mixRgba(role("on-surface-variant"), role("on-surface-variant"), 0))}`,
        why,
      );
    // the label: body-large, or body-small once mostly up (its line 24 or 16 px), at a size between
    const lh = (n: number) => (up(n) > 0.5 ? 16 : 24);
    const top = (n: number) =>
      filled ? lerp(16, 8, up(n)) : lerp(16, -9, up(n));
    if (!filled)
      w.line(
        d,
        `<Rect id="label-plate" x={(t) => ${num(left)} + size("label").w / 2} w={(t) => size("label").w + 8} ${T("y", (n) => top(n) + lh(n) / 2)} ${T("h", lh)} ${T("opacity", (n) => (up(n) > 0 ? 1 : 0), 1) ?? ""} fill=${attr_(mixRgba(role("surface"), role("surface"), 0))} />`,
      );
    w.line(
      d,
      `<Text id="label" text=${attr_(label)} font="flex" weight={400} ${T("size", (n) => lerp(16, 12, up(n)))} ${colorAttr("color", between("on-surface-variant", "primary"), n0, n1, fps, t0)} x={(t) => ${num(left)} + size("label").w / 2} ${T("y", (n) => top(n) + lh(n) / 2)} />`,
    );
    const vy = (filled ? 24 : 16) + 12;
    w.line(
      d,
      `<Text id="value" text=${attr_(value)} font="flex" weight={400} size={16} lineHeight={1.5} color=${attr_(mixRgba(role("on-surface"), role("on-surface"), 0))} ${T("typed", shown, -1) ?? ""} x={(t) => ${num(left)} + size("value").w / 2} y={${vy}} />`,
    );
    const caret = (n: number) =>
      f(n) > 0.5 && Math.floor((Number(a(n, "phase")) || 0) * 2) % 2 === 0
        ? 1
        : 0;
    w.line(
      d,
      `<Rect id="caret" w={2} h={20} x={(t) => ${num(left + 2)} + size("value").w} y={${vy}} fill=${attr_(mixRgba(role("primary"), role("primary"), 0))} ${T("opacity", caret, 1) ?? ""} />`,
    );
    if (supporting)
      w.line(
        d,
        `<Text id="supporting" text=${attr_(supporting)} font="flex" weight={400} size={12} lineHeight={${num(16 / 12)}} color=${attr_(mixRgba(role("on-surface-variant"), role("on-surface-variant"), 0))} x={(t) => 16 + size("supporting").w / 2} y={68} />`,
      );
    w.line(depth + 1, "</Group>");
    w.line(depth, "</Group>");
  }

  /**
   * An <m3e-chip> from basics, as its component.ts lays it out: a Row 32 high (a filter chip's check, or the icon, in a
   * box that grows from nothing as `selected` does; the label; an input chip's close icon), on the secondary container
   * `selected` of the way, its outline fading as it does, with the pressed state layer over it.
   */
  function chip(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    if (!iconButtonKit)
      return why("component <m3e-chip> (its kit is not in the project)");
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const kind = String(a(n0, "kind") ?? "assist"),
      label = String(a(n0, "label") ?? ""),
      icon = String(a(n0, "icon") ?? "");
    const elevated = !!a(n0, "elevated");
    if (elevated)
      why("m3e-chip: the elevated chip is drawn without its shadow");
    const k = (n: number) =>
      kind === "filter" || kind === "input"
        ? clamp(Number(a(n, "selected")) || 0)
        : 0;
    const role = (r: string) => roleColor(c, `var(--md-sys-color-${r})`);
    const clear = (x: number[]) => [x[0]!, x[1]!, x[2]!, 0];
    const base = elevated ? role("surface-container-low") : null;
    const bg = (n: number) => {
      const sc = role("secondary-container");
      return parseRgba(
        k(n) > 0
          ? mixRgba(base ?? clear(sc), sc, k(n))
          : base
            ? mixRgba(base, base, 0)
            : "rgba(0, 0, 0, 0)",
      );
    };
    const fg = (n: number) =>
      parseRgba(
        k(n) > 0
          ? mixRgba(
              role("on-surface-variant"),
              role("on-secondary-container"),
              k(n),
            )
          : mixRgba(
              role(kind === "assist" ? "on-surface" : "on-surface-variant"),
              role(kind === "assist" ? "on-surface" : "on-surface-variant"),
              0,
            ),
      );
    const face = (n: number) =>
      mixRgba(bg(n), fg(n), clamp(Number(a(n, "pressed")) || 0) * 0.1);
    const lead = kind === "filter" ? "check" : icon;
    const lw = (n: number) => (kind === "filter" ? 18 * k(n) : icon ? 18 : 0);
    const gap = (n: number) => (lw(n) > 0 ? 8 * Math.min(1, lw(n) / 18) : 0);
    const T = (name: string, fn: (n: number) => number, d?: number) =>
      attr(name, fn, n0, n1, fps, t0, d) ?? "";
    const fgA = colorAttr(
      "stroke",
      (n) => mixRgba(fg(n), fg(n), 0),
      n0,
      n1,
      fps,
      t0,
    );
    const out = colorAttr(
      "stroke",
      (n) =>
        mixRgba(role("outline-variant"), clear(role("outline-variant")), k(n)),
      n0,
      n1,
      fps,
      t0,
    );
    w.line(
      depth,
      `<Row id=${attr_(l.id)} ${place.join(" ")} h={32} align="center" radius={8} ${colorAttr("fill", face, n0, n1, fps, t0) ?? ""} ${elevated ? "" : `${out ?? ""} strokeWidth={1}`} ${T("paddingLeft", (n) => (lw(n) > 0 ? 8 : 16))} paddingRight={${kind === "input" ? 8 : 16}}>`,
    );
    if (lead) {
      w.line(depth + 1, `<Group id="lead" ${T("w", lw)} h={18} clip>`);
      iconPaths(
        w,
        depth + 2,
        "lead-icon",
        lead,
        0,
        0,
        18,
        kind === "assist"
          ? `stroke=${attr_(mixRgba(role("primary"), role("primary"), 0))}`
          : (fgA ?? ""),
        why,
      );
      w.line(depth + 1, "</Group>");
    }
    w.line(depth + 1, `<Rect id="gap" ${T("w", gap)} h={0} />`);
    w.line(
      depth + 1,
      `<Text id="label" text=${attr_(label)} font="flex" weight={500} size={14} lineHeight={${num(20 / 14)}} ${colorAttr("color", (n) => mixRgba(fg(n), fg(n), 0), n0, n1, fps, t0) ?? ""} />`,
    );
    if (kind === "input") {
      w.line(depth + 1, `<Rect id="close-gap" ${T("w", gap)} h={0} />`);
      w.line(depth + 1, `<Group id="close" w={18} h={18}>`);
      iconPaths(w, depth + 2, "close-icon", "x", 0, 0, 18, fgA ?? "", why);
      w.line(depth + 1, "</Group>");
    }
    w.line(depth, "</Row>");
  }

  /**
   * An <m3e-list> from basics, as its component.ts lays it out: a column of rows `width` wide (2 apart when segmented),
   * each "icon|headline|supporting": 72 high with a supporting line, else 56, its corners 20 at the list's ends and 4
   * between, all turning 28 and the row secondary-container as its `selected` goes to 1, its icon tile from
   * primary-container to primary.
   */
  function m3eList(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    if (!iconButtonKit)
      return why("component <m3e-list> (its kit is not in the project)");
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const lerp = (x: number, y: number, k: number) => x + (y - x) * k;
    const items = (
      Array.isArray(a(n0, "items"))
        ? (a(n0, "items") as unknown[])
        : [
            "bot|托布|总管 · 在线",
            "compass|架构师|正在评审 PR",
            "flask-conical|测试工程师|跑完 128 个用例",
          ]
    ).map(String);
    const W = Number(a(n0, "width")) || 320;
    const segmented = a(n0, "segmented") !== false;
    const gap = segmented ? 2 : 0;
    const role = (r: string) => roleColor(c, `var(--md-sys-color-${r})`);
    const T = (name: string, fn: (n: number) => number, d?: number) =>
      attr(name, fn, n0, n1, fps, t0, d) ?? "";
    const rows = items.map((item) => {
      const [icon = "", head = "", sub = ""] = item.split("|");
      return { icon, head, sub, h: sub ? 72 : 56 };
    });
    const H =
      rows.reduce((s, r) => s + r.h, 0) + gap * Math.max(0, rows.length - 1);
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    w.line(
      depth + 1,
      `<Group id="face" x={${num(-W / 2)}} y={${num(-H / 2)}}>`,
    );
    const d = depth + 2;
    let y = 0;
    rows.forEach((r, i) => {
      const s = (n: number) => {
        const sel = a(n, "selected");
        return clamp(Number(Array.isArray(sel) ? sel[i] : 0) || 0);
      };
      const top = i === 0 ? 20 : 4,
        bottom = i === rows.length - 1 ? 20 : 4;
      const corner = (x: number) => (n: number) =>
        segmented ? lerp(x, 28, s(n)) : 0;
      const bg = (n: number) =>
        mixRgba(
          role(segmented ? "surface-container" : "surface"),
          role("secondary-container"),
          s(n),
        );
      w.line(
        d,
        `<Rect id=${attr_(`row${i}`)} x={${num(W / 2)}} y={${num(y + r.h / 2)}} w={${num(W)}} h={${r.h}} ${T("radiusTopLeft", corner(top))} ${T("radiusTopRight", corner(top))} ${T("radiusBottomLeft", corner(bottom))} ${T("radiusBottomRight", corner(bottom))} ${colorAttr("fill", bg, n0, n1, fps, t0) ?? ""} />`,
      );
      const mid = y + r.h / 2;
      let left = 16;
      if (r.icon) {
        w.line(
          d,
          `<Rect id=${attr_(`tile${i}`)} x={${num(16 + 20)}} y={${num(mid)}} w={40} h={40} ${T("radius", (n) => lerp(20, 12, s(n)))} ${colorAttr("fill", (n) => mixRgba(role("primary-container"), role("primary"), s(n)), n0, n1, fps, t0) ?? ""} />`,
        );
        iconPaths(
          w,
          d,
          `icon${i}`,
          r.icon,
          16 + 10,
          mid - 10,
          20,
          colorAttr(
            "stroke",
            (n) =>
              mixRgba(role("on-primary-container"), role("on-primary"), s(n)),
            n0,
            n1,
            fps,
            t0,
          ) ?? "",
          why,
        );
        left += 40 + 16;
      }
      // the text column, centred in the row: 8 above and below, a body-large line and a body-medium one
      const colH = 8 + 24 + (r.sub ? 20 : 0) + 8;
      const colTop = mid - colH / 2;
      w.line(
        d,
        `<Text id=${attr_(`head${i}`)} text=${attr_(r.head)} font="flex" weight={400} size={16} lineHeight={1.5} color=${attr_(mixRgba(role("on-surface"), role("on-surface"), 0))} x={(t) => ${num(left)} + size(${str(`head${i}`)}).w / 2} y={${num(colTop + 8 + 12)}} />`,
      );
      if (r.sub)
        w.line(
          d,
          `<Text id=${attr_(`sub${i}`)} text=${attr_(r.sub)} font="flex" weight={400} size={14} lineHeight={${num(20 / 14)}} color=${attr_(mixRgba(role("on-surface-variant"), role("on-surface-variant"), 0))} x={(t) => ${num(left)} + size(${str(`sub${i}`)}).w / 2} y={${num(colTop + 8 + 24 + 10)}} />`,
        );
      y += r.h + gap;
    });
    w.line(depth + 1, "</Group>");
    w.line(depth, "</Group>");
  }

  /**
   * A <shape-beat> from basics, as its component.tsx draws it: a column centred in its box (the shape 360 square, 56
   * apart from a 56 px caption line): the shape morphs from shapes[i] to shapes[i + 1] on each beat on the expressive
   * spatial spring, turning a quarter a beat, its colour swapping primary and tertiary on the slow effects spring, and
   * springing in from nothing; the caption types at 18 characters a second, centred as it grows (a Text per length,
   * each on while it is the one typed).
   */
  function shapeBeat(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const motion = motionCtx(c.tokens, theme);
    const SPATIAL = "{md.sys.motion.spring.expressive.spatial.default}";
    const EFFECTS = "{md.sys.motion.spring.expressive.effects.slow}";
    const COLORS = ["md.sys.color.primary", "md.sys.color.tertiary"];
    const shapes = (
      Array.isArray(a(n0, "shapes"))
        ? (a(n0, "shapes") as unknown[])
        : ["cookie-9", "soft-burst", "clover-8", "flower", "gem", "sunny"]
    ).map(String);
    const beat = Number(a(n0, "beat")) || 0.55;
    const start = a(n0, "start") == null ? 0.3 : Number(a(n0, "start")) || 0;
    const caption = String(
      a(n0, "caption") ?? "Any shape your agent can write",
    );
    const as = (n: number) => {
      const s = n / fps - l.start - start;
      const i = Math.max(0, Math.min(shapes.length - 2, Math.floor(s / beat)));
      const m = Math.max(0, motion.ease(SPATIAL, s - i * beat));
      const size = 360 * Math.max(0, motion.ease(SPATIAL, s + 0.25));
      return {
        from: shapes[i] ?? "circle",
        to: shapes[Math.min(shapes.length - 1, i + 1)] ?? shapes[i] ?? "circle",
        morph: m,
        rotation: 90 * (i + m),
        width: size,
        height: size,
        color: motion.tween(
          motion.token(COLORS[i % 2]!),
          motion.token(COLORS[(i + 1) % 2]!),
          EFFECTS,
          s - i * beat,
        ),
      };
    };
    // the column: 360 + 56 + 67.2 high, centred in the box
    const H = 360 + 56 + 56 * 1.2;
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    m3eShape(
      w,
      { ...l, id: "shape" },
      depth + 1,
      [`y={${num(-H / 2 + 180)}}`],
      (n) => ({ ...P(n), attrs: as(n) }),
      n0,
      n1,
      t0,
    );
    const chars = [...caption];
    const color = String(resolve("{md.sys.color.on-surface}", c.tokens, theme));
    // its first k characters show from start + 0.3 + k / 18 s (the element's time) until the next one is typed
    const at = (k: number) => l.start - t0 + start + 0.3 + k / 18;
    for (let k = 1; k <= chars.length; k++)
      w.line(
        depth + 1,
        `<Text id=${attr_(`caption${k}`)} text=${attr_(chars.slice(0, k).join("").trimEnd())} font="flex" weight={500} size={56} lineHeight={1.2} color=${attr_(color)} y={${num(H / 2 - 33.6)}} when={(t) => t >= ${num(at(k))}${k < chars.length ? ` && t < ${num(at(k + 1))}` : ""}} />`,
      );
    w.line(depth, "</Group>");
  }

  /** M3's type roles a button's label takes: size, weight and line. */
  const TYPE_ROLES: Record<string, [number, number, number]> = {
    "label-large": [14, 500, 20],
    "title-medium": [16, 500, 24],
    "headline-small": [24, 400, 32],
    "headline-large": [32, 400, 40],
  };

  /**
   * An <m3e-button> from basics: a Row its size's height (the icon, then the label in its type role), the corner and
   * colours toggled `selected` of the way and squished by `pressed`, the hover and press state layers over the face and
   * its border inside it, as m3e-icon-button is drawn.
   */
  function button(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    if (!iconButtonKit)
      return why("component <m3e-button> (its kit is not in the project)");
    const { m3e } = iconButtonKit;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const size =
      String(a(n0, "size") ?? "s") in m3e.SIZES
        ? String(a(n0, "size") ?? "s")
        : "s";
    const S = m3e.SIZES[size];
    const variant = String(a(n0, "variant") ?? "filled"),
      shape = String(a(n0, "shape") ?? "round"),
      toggle = !!a(n0, "toggle"),
      label = String(a(n0, "label") ?? ""),
      icon = String(a(n0, "icon") ?? "");
    const sel = (n: number) => Number(a(n, "selected")) || 0,
      press = (n: number) => Number(a(n, "pressed")) || 0,
      hover = (n: number) => Number(a(n, "hovered")) || 0;
    const off = m3e.buttonColors(variant, 0, toggle),
      on = m3e.buttonColors(variant, 1, toggle);
    if (off.shadow)
      why("m3e-button: the elevated button is drawn without its shadow");
    const mixed = (k: "bg" | "fg" | "border") => {
      const [x, y] = [String(off[k]), String(on[k])];
      const a0 =
        x === "transparent"
          ? [...roleColor(c, y).slice(0, 3), 0]
          : roleColor(c, x);
      const a1 =
        y === "transparent"
          ? [...roleColor(c, x).slice(0, 3), 0]
          : roleColor(c, y);
      return (n: number) =>
        parseRgba(mixRgba(a0, a1, Math.max(0, Math.min(1, sel(n)))));
    };
    const solid = (k: "bg" | "fg" | "border") => (n: number) =>
      mixRgba(mixed(k)(n), mixed(k)(n), 0);
    const face = (n: number) =>
      mixRgba(
        mixed("bg")(n),
        mixed("fg")(n),
        Math.max(0, Math.min(1, hover(n) * 0.08 + press(n) * 0.1)),
      );
    const radius = attr(
      "radius",
      (n) => m3e.buttonCorner(size, shape, sel(n), toggle, press(n)),
      n0,
      n1,
      fps,
      t0,
      0,
    );
    const border =
      off.border === "transparent" && on.border === "transparent"
        ? null
        : colorAttr("stroke", solid("border"), n0, n1, fps, t0);
    const [px, weight, line] = TYPE_ROLES[S.type] ?? TYPE_ROLES["label-large"]!;
    w.line(
      depth,
      `<Row id=${attr_(l.id)} ${place.join(" ")} h={${S.h}} paddingX={${S.pad}} gap={${S.gap}} align="center" ${[radius, colorAttr("fill", face, n0, n1, fps, t0), border, border ? `strokeWidth={${S.outline}}` : ""].filter(Boolean).join(" ")}>`,
    );
    if (icon) {
      w.line(depth + 1, `<Group id="icon" w={${S.icon}} h={${S.icon}}>`);
      iconPaths(
        w,
        depth + 2,
        "icon-art",
        icon,
        0,
        0,
        S.icon,
        colorAttr("stroke", solid("fg"), n0, n1, fps, t0) ?? "",
        why,
      );
      w.line(depth + 1, "</Group>");
    }
    if (label)
      w.line(
        depth + 1,
        `<Text id="label" text=${attr_(label)} font="flex" weight={${weight}} size={${px}} lineHeight={${num(line / px)}} ${colorAttr("color", solid("fg"), n0, n1, fps, t0) ?? ""} />`,
      );
    w.line(depth, "</Row>");
  }

  /** An <expressive-shape> as the <m3e-shape> it draws at each frame: the pair of its `shapes` that `step` falls
   * between, morphed `step`'s fraction of the way, turned `turn` degrees a step, `scale` of its box. */
  function expressiveShape(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const shapes = (
      Array.isArray(a(n0, "shapes"))
        ? (a(n0, "shapes") as unknown[])
        : ["circle"]
    ).map(String);
    const as = (n: number) => {
      const last = Math.max(0, shapes.length - 1);
      const step = Number(a(n, "step")) || 0;
      const i = Math.max(0, Math.min(last - 1, Math.floor(step)));
      const k = a(n, "scale") === undefined ? 1 : Number(a(n, "scale"));
      return {
        from: shapes[i] ?? "circle",
        to: shapes[Math.min(last, i + 1)] ?? shapes[i] ?? "circle",
        morph: step - i,
        rotation: (Number(a(n, "turn")) || 0) * step,
        width: (Number(P(n).w) || 0) * k,
        height: (Number(P(n).h) || 0) * k,
        color: a(n, "color") ?? "{md.sys.color.primary}",
      };
    };
    m3eShape(
      w,
      l,
      depth,
      place,
      (n) => ({ ...P(n), attrs: as(n) }),
      n0,
      n1,
      t0,
    );
  }

  /** A project component's prop defaults, as its components/<tag>/schema.json gives them (none: {}). */
  function schemaDefaults(tag: string): Record<string, unknown> {
    const file = path.join(dir, "components", tag, "schema.json");
    const props: Record<string, { default?: unknown }> =
      (fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, "utf8")).properties
        : null) ?? {};
    return Object.fromEntries(
      Object.entries(props).map(([k, p]) => [k, p.default]),
    );
  }

  /** The pill-headline component's own font (`font: <weight> <size>/1 …`), as it writes it. */
  const PILL_FONT =
    "Inter, 'SF Pro Display', -apple-system, 'PingFang SC', 'Noto Sans CJK SC', sans-serif";

  /**
   * A <pill-headline> from basics: a Row of its words (each rising in as `reveal` counts up and lifting away as `hide`
   * does, as its component.js draws them), parted by the pill: a Row with the accent behind it and the dots popping in
   * inside it, as wide as its full width × `open`, with a margin either side.
   */
  function pillHeadline(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    // a prop left unset is its schema's default, as the stage fills it (runtime/component-ctx.ts): the project's own
    // components/pill-headline/schema.json says `open` and `dots` are 1
    const defaults = schemaDefaults("pill-headline");
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k] ??
      defaults[k];
    const color = (v: unknown, d: string) =>
      String(resolve(v ?? d, c.tokens, theme) ?? d);
    if (a(n0, "anchor") === "slot") why("pill-headline anchor slot");
    const fs = Number(a(n0, "fontSize")) || 100;
    const weight = Number(a(n0, "weight")) || 600;
    const tracking = a(n0, "tracking") ?? -0.03;
    const ink = color(a(n0, "color"), "#08090a");
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const out = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
    const reveal = (n: number) =>
      a(n, "reveal") == null ? 1e9 : Number(a(n, "reveal"));
    const hide = (n: number) => Number(a(n, "hide")) || 0;
    const open = (n: number) => Math.max(0, Number(a(n, "open")) || 0);
    const colors = (
      Array.isArray(a(n0, "colors")) && (a(n0, "colors") as string[]).length
        ? (a(n0, "colors") as string[])
        : ["#ffffff"]
    ).map((x) => color(x, "#fff"));
    const dot = fs * 0.3,
      gap = fs * 0.14;
    const full =
      Number(a(n0, "gap")) > 0
        ? Number(a(n0, "gap"))
        : colors.length * dot + (colors.length - 1) * gap + fs * 0.7;
    // words and the white space before each, as the component splits them (a zero-width space breaks without a space)
    const words = (s: unknown) => {
      const out: string[] = [];
      let pad = "";
      for (const t of String(s ?? "").split(/(\s+|​)/)) {
        if (!t.length || t === "​") continue;
        if (/^\s+$/.test(t)) pad += t;
        else {
          // the component keeps its spaces (white-space: pre); a word's own leading space would be dropped as a line's
          out.push(pad.replace(/\s/g, "\u00a0") + t);
          pad = "";
        }
      }
      return out;
    };
    let i = 0;
    const text = (word: string) => {
      const k = i++;
      const inn = (n: number) => out((reveal(n) - k) / 2),
        gone = (n: number) => out((hide(n) - k) / 2);
      const at = [
        attr("opacity", (n) => inn(n) * (1 - gone(n)), n0, n1, fps, t0, 1),
        attr(
          "y",
          (n) => ((1 - inn(n)) * 0.32 - gone(n) * 0.22) * fs,
          n0,
          n1,
          fps,
          t0,
          0,
        ),
        attr(
          "blur",
          (n) => (gone(n) > 0.01 ? gone(n) * fs * 0.05 : 0),
          n0,
          n1,
          fps,
          t0,
          0,
        ),
      ].filter(Boolean);
      w.line(
        depth + 1,
        `<Text id=${attr_(`w${k}`)} text=${attr_(word)} font=${attr_(PILL_FONT)} size={${num(fs)}} lineHeight={1} weight={${weight}} letterSpacing={${num(Number(tracking))}} color=${attr_(ink)} ${at.join(" ")} />`,
      );
    };
    // the pill's margin either side, kept even when it is closed
    const margin = attr(
      "w",
      (n) => fs * (0.1 + 0.16 * clamp(open(n))),
      n0,
      n1,
      fps,
      t0,
    );
    w.line(depth, `<Row id=${attr_(l.id)} ${place.join(" ")}>`);
    for (const word of words(a(n0, "before"))) text(word);
    w.line(depth + 1, `<Rect id="m0" ${margin} h={0} />`);
    const accent = color(a(n0, "accent"), "#0f9d63");
    const pillW = attr("w", (n) => full * open(n), n0, n1, fps, t0);
    const k = (n: number) =>
      clamp(Number(a(n, "dots")) || 0) * (colors.length + 1);
    w.line(
      depth + 1,
      `<Row id=${attr_(`${l.id}-pill`)} ${pillW} h={${num(fs * 1.12)}} radius={${num(fs * 0.56)}} gap={${num(gap)}} justify="center" clip${accent !== "transparent" ? ` fill=${attr_(accent)}` : ""}>`,
    );
    // the dots show in a transparent pill too (a slot's one white dot); a white one has a faint ring inside its edge
    // (`box-shadow: inset 0 0 0 2px rgba(0,0,0,.12)`), drawn as its stroke
    colors.forEach((col, j) => {
      const s = (n: number) => clamp(k(n) - j);
      const sc = attr(
        "scale",
        (n) => (s(n) < 1 ? s(n) * (1 + 0.35 * Math.sin(s(n) * Math.PI)) : 1),
        n0,
        n1,
        fps,
        t0,
        1,
      );
      // the ring is 12% black over the dot's own opaque fill: written as the colour that makes in sRGB, as CSS draws it
      // (a translucent stroke would be blended in linear light, much fainter)
      const ring = /^#(ffffff|f7f8fd)$/i.test(col)
        ? ` stroke="#${[1, 3, 5]
            .map((i) =>
              Math.round(parseInt(col.slice(i, i + 2), 16) * 0.88)
                .toString(16)
                .padStart(2, "0"),
            )
            .join("")}" strokeWidth={2}`
        : "";
      // a closed pill (no width) hides its dots whole, as overflow: hidden does; a clip with no width still leaves the
      // edge's anti-aliasing, a hairline
      const shut = attr(
        "opacity",
        (n) => (full * open(n) >= 0.5 && s(n) > 0 ? 1 : 0),
        n0,
        n1,
        fps,
        t0,
        1,
      );
      // the engine centres a stroke on the outline: the ringed dot is a stroke's width smaller, so its outer edge is the
      // dot's edge
      const d = ring ? dot - 2 : dot;
      w.line(
        depth + 2,
        `<Rect id=${attr_(`d${j}`)} w={${num(d)}} h={${num(d)}} radius={${num(d / 2)}} fill=${attr_(col)}${ring} ${[sc, shut].filter(Boolean).join(" ")} />`,
      );
    });
    w.line(depth + 1, "</Row>");
    w.line(depth + 1, `<Rect id="m1" ${margin} h={0} />`);
    for (const word of words(a(n0, "after"))) text(word);
    w.line(depth, "</Row>");
  }

  /**
   * A <chat-bubble> from basics, as its component.js draws it: a Row the size of its box puts the bubble left or right;
   * the bubble is a Row in the tone's colour around the words (typed in) or three typing dots, its tail corner square,
   * growing from that corner as `in` goes 0 → 1.
   */
  function chatBubble(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const TONES: Record<string, [string, string]> = {
      green: ["#0f9d63", "#ffffff"],
      grey: ["#ececee", "#08090a"],
      black: ["#000000", "#ffffff"],
    };
    const tone = String(a(n0, "tone") ?? "grey");
    const [bg, ink] = TONES[tone] ?? TONES.grey!;
    const fs = Number(a(n0, "fontSize")) || 44;
    const right = a(n0, "align") === "right";
    const tail = !!a(n0, "tail");
    const width = Number(a(n0, "width")) || 0;
    const box = P(n0);
    // one line: as tall as a line (1.36) and its padding, so round at the ends
    const h = fs * 1.36 + fs * 0.84;
    const v = (n: number) => Math.max(0, Number(a(n, "in") ?? 1));
    const look = [
      attr("scale", v, n0, n1, fps, t0, 1),
      attr("opacity", (n) => clamp(v(n) * 2), n0, n1, fps, t0, 1),
      `originX={${right ? 1 : 0}} originY={1}`,
      tail ? `${right ? "radiusBottomRight" : "radiusBottomLeft"}={0}` : "",
      width > 0 ? `w={${num(width)}}` : "",
    ].filter(Boolean);
    w.line(
      depth,
      `<Row id=${attr_(l.id)} ${place.join(" ")} w={${num(Number(box.w) || 0)}} h={${num(Number(box.h) || 0)}} justify=${attr_(right ? "end" : "start")}>`,
    );
    w.line(
      depth + 1,
      `<Row id="bubble" h={${num(h)}} radius={${num(h / 2)}} paddingX={${num(fs * 0.62)}} gap={${num(fs * 0.22)}} fill=${attr_(bg)} clip ${look.join(" ")}>`,
    );
    if (a(n0, "typing")) {
      for (let i = 0; i < 3; i++) {
        const k = (n: number) =>
          clamp((a(n, "dots") == null ? 3 : Number(a(n, "dots"))) - i);
        const at = [
          attr("w", (n) => fs * 0.28 * k(n), n0, n1, fps, t0),
          attr("h", (n) => fs * 0.28 * k(n), n0, n1, fps, t0),
          attr(
            "opacity",
            (n) =>
              0.35 + 0.65 * Math.max(0, Math.sin((n / fps - t0) * 6 - i * 0.9)),
            n0,
            n1,
            fps,
            t0,
            1,
          ),
        ];
        w.line(
          depth + 2,
          `<Ellipse id=${attr_(`dot${i}`)} ${at.join(" ")} fill=${attr_(ink)} />`,
        );
      }
    } else {
      const all = Array.from(String(a(n0, "text") ?? ""));
      const shown = (n: number) => {
        const chars = a(n, "chars");
        const k =
          chars != null && Number(chars) >= 0
            ? Number(chars)
            : (a(n, "typed") == null ? 1 : Number(a(n, "typed"))) * all.length;
        return Math.max(0, Math.min(all.length, Math.ceil(k - 1e-6)));
      };
      const typed = attr("typed", shown, n0, n1, fps, t0, all.length);
      w.line(
        depth + 2,
        `<Text id="words" text=${attr_(all.join(""))} font="Inter" size={${num(fs)}} weight={${tone === "green" ? 500 : 400}} letterSpacing={-0.01} color=${attr_(ink)}${typed ? ` ${typed}` : ""} />`,
      );
    }
    w.line(depth + 1, "</Row>");
    w.line(depth, "</Row>");
  }

  /**
   * A <night-ground> from basics: near-black green with two green glows in opposite corners that breathe a little. Each
   * glow is its radial gradient on a box twice the ground's size centred on its corner, so breathing is a scale about
   * the corner. Over them its fine dot grid: a 6%-white dot in the middle of every W/480 px tile (W the film's width, 3 px
   * at least), solid to a quarter of the tile and gone by 0.3 of it, drawn by a <Shader> as the stage's tiled
   * radial-gradient draws it.
   */
  function nightGround(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const fps = w.c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const W = Number(P(n0).w) || 1920,
      H = Number(P(n0).h) || 1080;
    const g = (n: number) => Math.max(0, Number(a(n, "glow") ?? 1));
    const b = (n: number) => 1 + 0.04 * Math.sin((n / fps - t0) * 1.3);
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    w.line(
      depth + 1,
      `<Rect id="ground" w={${num(W)}} h={${num(H)}} fill="#010d06" />`,
    );
    for (const [id, cx, cy, rx, ry, alpha] of [
      ["glow-a", -W / 2, H / 2, 0.4, 0.55, 0.8],
      ["glow-b", W / 2, -H / 2, 0.34, 0.46, 0.6],
    ] as const) {
      // radial-gradient(rx·b ry·b at the corner, green, transparent 70%): on a box twice as big its radii are half the
      // shares, and the breathing b scales it about its centre, the corner
      const at = [
        attr("scale", b, n0, n1, fps, t0, 1),
        attr("opacity", (n) => Math.min(1, g(n)), n0, n1, fps, t0, 1),
      ];
      const fill = `radial-gradient(${num((rx * 100) / 2)}% ${num((ry * 100) / 2)}% at 50% 50%, rgba(11, 90, 56, ${alpha}), transparent 70%)`;
      w.line(
        depth + 1,
        `<Rect id=${attr_(id)} x={${num(cx)}} y={${num(cy)}} w={${num(2 * W)}} h={${num(2 * H)}} ${at.filter(Boolean).join(" ")} fill=${attr_(fill)} />`,
      );
    }
    // the tiles start at the ground's top left; the shader's y runs up from its foot
    const tile = Math.max(3, (Number(w.c.meta.width) || 1920) / 480);
    const frag = [
      "precision highp float;",
      "uniform vec2 uRes;",
      "uniform float uS;",
      "void main() {",
      "  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);",
      "  float d = length(mod(p, uS) - 0.5 * uS);",
      "  float a = 0.06 * (1.0 - clamp((d - 0.25 * uS) / (0.05 * uS), 0.0, 1.0));",
      "  gl_FragColor = vec4(vec3(a), a);",
      "}",
    ].join("\n");
    w.line(
      depth + 1,
      `<Shader id="grid" w={${num(W)}} h={${num(H)}} resolution={1} uS={${num(tile)}} frag={\`\n${frag}\n\`} />`,
    );
    w.line(depth, "</Group>");
  }

  /**
   * A <taste-card> from basics, as its component.js draws it: a green Column (its corners round, clipped) with the top
   * over a foot. The top is a white sheet on which the palette's bands grow in as `fill` goes 0 → 1, beside an "Aa" in
   * the face; or, given `video`, the film's still filling it with a play button. The foot parts the title and its line
   * from a link mark. `in` grows the whole card from its top left.
   */
  function tasteCard(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const fps = w.c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const W = Number(P(n0).w) || 800,
      H = Number(P(n0).h) || 460;
    // the foot is as tall as its padding, the title's line, the gap and the sub's line (lines 1.2 high); the top takes
    // the rest
    const title = W * 0.046,
      sub = W * 0.03;
    const foot = W * 0.035 * 2 + title * 1.2 + W * 0.008 + sub * 1.2;
    const top = Math.max(0, H - foot);
    const v = (n: number) => Math.max(0, Number(a(n, "in") ?? 1));
    const look = [
      attr("scale", v, n0, n1, fps, t0, 1),
      attr("opacity", (n) => clamp(v(n) * 2), n0, n1, fps, t0, 1),
      "originX={0} originY={0}",
    ].filter(Boolean);
    w.line(
      depth,
      `<Column id=${attr_(l.id)} ${place.join(" ")} w={${num(W)}} h={${num(H)}} radius={${num(Math.min(W * 0.032, H * 0.05))}} fill="#0f9d63" clip ${look.join(" ")}>`,
    );
    w.line(depth + 1, `<Group id="top" w={${num(W)}} h={${num(top)}}>`);
    const video = a(n0, "video");
    if (video) {
      const play = W * 0.13;
      w.line(
        depth + 2,
        `<Image id="still" x={${num(W / 2)}} y={${num(top / 2)}} w={${num(W)}} h={${num(top)}} src=${attr_(media(String(video)))} fit="cover" />`,
      );
      w.line(
        depth + 2,
        `<Group id="play" x={${num(W / 2)}} y={${num(top / 2)}}>`,
      );
      w.line(
        depth + 3,
        `<Ellipse id="disc" w={${num(play)}} h={${num(play)}} fill="rgba(0, 0, 0, 0.55)" />`,
      );
      w.line(
        depth + 3,
        `<Path id="mark" x={${num((-12 * (play * 0.46)) / 24)}} y={${num((-12 * (play * 0.46)) / 24)}} scale={${num((play * 0.46) / 24)}} d="M8 5.5v13l11-6.5z" fill="#fff" />`,
      );
      w.line(depth + 2, "</Group>");
    } else {
      const colors: string[] =
        Array.isArray(a(n0, "colors")) && (a(n0, "colors") as string[]).length
          ? (a(n0, "colors") as string[])
          : ["#0f9d63"];
      const px = W * 0.09,
        py = top * 0.05;
      const pw = W - 2 * px,
        ph = top - py;
      const pad = [pw * 0.06, ph * 0.05];
      const inner = [pw - 2 * pad[0]!, ph - 2 * pad[1]!];
      // the bands take 1.2 shares of the sheet's width and the specimen 1, 6% apart
      const bw = ((inner[0]! - pw * 0.06) * 1.2) / 2.2;
      const gap = inner[1]! * 0.05;
      const bh = (inner[1]! - gap * (colors.length - 1)) / colors.length;
      const f = (n: number) =>
        clamp(Number(a(n, "fill") ?? 1)) * (colors.length + 0.5);
      w.line(
        depth + 2,
        `<Rect id="ground" x={${num(W / 2)}} y={${num(top / 2)}} w={${num(W)}} h={${num(top)}} fill="linear-gradient(120deg, #1f2a3a, #19815c 72%, #1f2a3a)" />`,
      );
      w.line(
        depth + 2,
        `<Row id="paper" x={${num(W / 2)}} y={${num(py + ph / 2)}} w={${num(pw)}} h={${num(ph)}} paddingX={${num(pad[0]!)}} paddingY={${num(pad[1]!)}} gap={${num(pw * 0.06)}} fill="#fff" radius={10} radiusBottomLeft={0} radiusBottomRight={0}>`,
      );
      w.line(
        depth + 3,
        `<Column id="bands" w={${num(bw)}} h={${num(inner[1]!)}} gap={${num(gap)}} align="start">`,
      );
      colors.forEach((col, i) => {
        const bwAt = attr("w", (n) => clamp(f(n) - i) * bw, n0, n1, fps, t0);
        w.line(
          depth + 4,
          `<Rect id=${attr_(`b${i}`)} ${bwAt} h={${num(bh)}} radius={6} fill=${attr_(String(col))} stroke="rgba(0, 0, 0, 0.08)" strokeWidth={1} />`,
        );
      });
      w.line(depth + 3, "</Column>");
      w.line(depth + 3, `<Column id="spec" align="start">`);
      w.line(
        depth + 4,
        `<Text id="aa" text="Aa" font="Inter" size={${num(W * 0.13)}} weight={600} letterSpacing={-0.04} color="#1c1c22" />`,
      );
      const face = String(a(n0, "font") ?? "");
      if (face)
        w.line(
          depth + 4,
          `<Text id="face" y={${num(W * 0.02)}} text=${attr_(face)} font="Inter" size={${num(W * 0.032)}} color="#8e8e93" />`,
        );
      w.line(depth + 3, "</Column>");
      w.line(depth + 2, "</Row>");
    }
    w.line(depth + 1, "</Group>");
    const mark = W * 0.055;
    w.line(
      depth + 1,
      `<Row id="foot" w={${num(W)}} h={${num(foot)}} paddingX={${num(W * 0.05)}} justify="between">`,
    );
    w.line(
      depth + 2,
      `<Column id="words" gap={${num(W * 0.008)}} align="start">`,
    );
    w.line(
      depth + 3,
      `<Text id="title" text=${attr_(String(a(n0, "title") ?? ""))} font="Inter" size={${num(title)}} weight={500} color="#fff" />`,
    );
    w.line(
      depth + 3,
      `<Text id="sub" text=${attr_(String(a(n0, "sub") ?? ""))} font="Inter" size={${num(sub)}} color="#fff" opacity={0.8} />`,
    );
    w.line(depth + 2, "</Column>");
    w.line(depth + 2, `<Group id="link" w={${num(mark)}} h={${num(mark)}}>`);
    w.line(
      depth + 3,
      `<Path id="chain" scale={${num(mark / 24)}} d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" stroke="#fff" strokeWidth={2} />`,
    );
    w.line(depth + 2, "</Group>");
    w.line(depth + 1, "</Row>");
    w.line(depth, "</Column>");
  }

  /** How wide a line of text is, guessed as the engine guesses before its fonts load: CJK 1em, the rest 0.55em. */
  const guessWidth = (text: string, size: number) =>
    Array.from(text).reduce(
      (sum, c) => sum + (c.codePointAt(0)! >= 0x2e80 ? 1 : 0.55),
      0,
    ) * size;

  /**
   * A <web-preview> from basics, as its component.js draws it, laid out for a 1620-wide window and scaled to its box: a
   * browser window (traffic lights, the link), the film's still on the left with a box dragged out on it (`mark`) and its
   * pin, a play bar, and the conversation on the right: Kiko's message, the viewer's (landing as `sent` goes 0 → 1, with
   * the mark's chip), Kiko's reply (`reply`: dots to ½, then its words), and the composer the chip drops into (`chipIn`)
   * and the note is typed into (`typed`). The pointer follows `curX`, `curY` and presses with `press`.
   */
  function webPreview(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const fps = w.c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const s = (k: string) => String(a(n0, k) ?? "");
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const back = (x: number) => {
      x = clamp(x);
      return 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
    };
    const A = (name: string, f: (n: number) => number, fallback?: number) =>
      attr(name, f, n0, n1, fps, t0, fallback) ?? "";
    const MARK = "#ff5a36";
    const W = Number(P(n0).w) || 1620,
      u = W / 1620,
      H = (Number(P(n0).h) || 1000) / u;
    const L = (d: number, line: string) => w.line(depth + d, line);
    L(0, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    L(
      1,
      `<Group id="laid" x={${num(-W / 2)}} y={${num((-H * u) / 2)}} scale={${num(u)}}>`,
    );
    // the window: its shadow, then the page clipped to its corners, then its hairline
    L(
      2,
      `<Rect id="shadow" x={810} y={${num(H / 2 + 30)}} w={1620} h={${num(H)}} radius={22} fill="rgba(20, 24, 40, 0.16)" blur={40} />`,
    );
    L(
      2,
      `<Row id="window" x={810} y={${num(H / 2)}} w={1620} h={${num(H)}} radius={22} fill="#fff" clip>`,
    );
    L(3, `<Group id="page" w={1620} h={${num(H)}}>`);
    // the bar: traffic lights, the link in its field, a line under it
    ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) =>
      L(
        4,
        `<Ellipse id=${attr_(`light${i}`)} x={${33 + 23 * i}} y={32} w={14} h={14} fill=${attr_(c)} />`,
      ),
    );
    L(
      4,
      `<Rect id="bar-line" x={810} y={64.5} w={1620} h={1} fill="#eceef2" />`,
    );
    L(
      4,
      `<Row id="url" x={810} y={32} h={38} paddingX={18} gap={8} radius={12} fill="#f1f2f5">`,
    );
    L(5, `<Group id="lock" w={18} h={18}>`);
    L(
      6,
      `<Path id="lock-body" scale={0.75} d="M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" stroke="#8e8e93" strokeWidth={2.2} />`,
    );
    L(
      6,
      `<Path id="lock-arc" scale={0.75} d="M8 11V8a4 4 0 0 1 8 0v3" stroke="#8e8e93" strokeWidth={2.2} />`,
    );
    L(5, "</Group>");
    L(
      5,
      `<Text id="link" text=${attr_(s("url"))} font="Inter" size={19} color="#5b6170" />`,
    );
    L(4, "</Row>");
    // the film's still, 16:9, and the mark dragged out on it from its top left
    const SX = 24,
      SY = 86,
      SW = 1016,
      SH = (SW * 9) / 16;
    L(
      4,
      `<Rect id="stage" x={${SX + SW / 2}} y={${num(SY + SH / 2)}} w={${SW}} h={${num(SH)}} radius={14} fill="#f7f8fd" />`,
    );
    if (s("still"))
      L(
        4,
        `<Image id="still" x={${SX + SW / 2}} y={${num(SY + SH / 2)}} w={${SW}} h={${num(SH)}} radius={14} src=${attr_(media(s("still")))} fit="cover" />`,
      );
    const num0 = (k: string, d: number) => Number(a(n0, k) ?? d);
    const left = SX + num0("boxX", 0.43) * SW,
      top = SY + num0("boxY", 0.45) * SH;
    const m = (n: number) => clamp(Number(a(n, "mark")) || 0);
    const bw = (n: number) => num0("boxW", 0.21) * SW * m(n),
      bh = (n: number) => num0("boxH", 0.21) * SH * m(n);
    L(
      4,
      `<Rect id="mark" ${A("x", (n) => left + bw(n) / 2)} ${A("y", (n) => top + bh(n) / 2)} ${A("w", bw)} ${A("h", bh)} radius={10} fill="rgba(255, 90, 54, 0.08)" stroke=${attr_(MARK)} strokeWidth={3.5} ${A("opacity", (n) => (m(n) > 0 ? 1 : 0), 1)} />`,
    );
    const pin = (
      d: number,
      id: string,
      size: number,
      font: number,
      more = "",
    ) => {
      L(
        d,
        `<Row id=${attr_(id)} w={${size}} h={${size}} radius={${size / 2}} fill=${attr_(MARK)} justify="center"${more}>`,
      );
      L(
        d + 1,
        `<Text id="n" text="1" font="Inter" size={${font}} weight={700} color="#fff" />`,
      );
      L(d, "</Row>");
    };
    pin(
      4,
      "pin",
      34,
      20,
      ` x={${num(left + 3)}} y={${num(top + 3)}} ${A("scale", (n) => Math.max(0, back((m(n) - 0.9) / 0.1)), 1)}`,
    );
    // the play bar: its button, the track (13% played) and the time
    const time = s("time");
    const track = SW - 24 - 32 - guessWidth(time, 17);
    L(
      4,
      `<Row id="play" x={${SX + SW / 2}} y={${num(SY + SH + 18 + 15)}} w={${SW}} h={30} gap={16}>`,
    );
    L(5, `<Group id="button" w={24} h={24}>`);
    L(6, `<Path id="triangle" d="M7 5v14l12-7z" fill="#1b1d1f" />`);
    L(5, "</Group>");
    L(5, `<Group id="track" w={${num(track)}} h={6}>`);
    L(
      6,
      `<Rect id="rail" x={${num(track / 2)}} y={3} w={${num(track)}} h={6} radius={3} fill="#e6e8ee" />`,
    );
    L(
      6,
      `<Rect id="played" x={${num(track * 0.065)}} y={3} w={${num(track * 0.13)}} h={6} radius={3} fill="#1b1d1f" />`,
    );
    L(5, "</Group>");
    L(
      5,
      `<Text id="time" text=${attr_(time)} font="Inter" size={17} color="#8e8e93" />`,
    );
    L(4, "</Row>");
    // the conversation's side: its ground and line, Kiko's name over the thread
    const SIDE = 1620 - 1064,
      CX = 1064 + SIDE / 2;
    L(
      4,
      `<Rect id="side" x={${CX}} y={${num(H / 2)}} w={${SIDE}} h={${num(H)}} fill="#fbfbfd" />`,
    );
    L(
      4,
      `<Rect id="side-line" x={1064.5} y={${num(H / 2)}} w={1} h={${num(H)}} fill="#eceef2" />`,
    );
    L(4, `<Row id="head" x={${CX}} y={108} gap={10}>`);
    L(5, `<Group id="avatar" w={34} h={34}>`);
    L(6, `<Group id="kiko" scale={0.34}>`);
    L(7, `<Ellipse id="face" x={50} y={54} w={80} h={80} fill="#000" />`);
    L(
      7,
      `<Rect id="eye0" x={41} y={56} w={8} h={18} radius={4} fill="#fff" />`,
    );
    L(
      7,
      `<Rect id="eye1" x={59} y={56} w={8} h={18} radius={4} fill="#fff" />`,
    );
    L(
      7,
      `<Rect id="lens0" x={38.5} y={56} w={26.6} h={32.6} radius={9.3} stroke="#3ddc84" strokeWidth={3.6} />`,
    );
    L(
      7,
      `<Rect id="lens1" x={61.5} y={56} w={26.6} h={32.6} radius={9.3} stroke="#3ddc84" strokeWidth={3.6} />`,
    );
    L(
      7,
      `<Path id="arms" d="M27 49 L16 47 M73 49 L84 47" stroke="#3ddc84" strokeWidth={3.6} />`,
    );
    L(6, "</Group>");
    L(5, "</Group>");
    L(
      5,
      `<Text id="who" text=${attr_(s("who"))} font="Inter" size={20} weight={600} color="#1b1d1f" />`,
    );
    L(4, "</Row>");
    // the thread, from 150 down to the composer
    const INNER = SIDE - 52;
    const words = (id: string, text: string, color: string) => {
      const wide = guessWidth(text, 22) > 420 - 36;
      return `<Text id=${attr_(id)} text=${attr_(text)} font="Inter" size={22} color=${attr_(color)}${wide ? ' w={384} wrap align="left"' : ""} />`;
    };
    const sent = (n: number) => clamp(Number(a(n, "sent")) || 0);
    const chip = (d: number, id: string, mine: boolean, more = "") => {
      L(
        d,
        `<Row id=${attr_(id)} h={36} radius={18} paddingLeft={4} paddingRight={12} gap={6} fill=${attr_(mine ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 90, 54, 0.12)")}${more}>`,
      );
      pin(d + 1, "pin", 30, 19);
      L(
        d + 1,
        `<Text id="label" text=${attr_(s("chip"))} font="Inter" size={18} weight={600} color=${attr_(mine ? "#fff" : MARK)} />`,
      );
      L(d, "</Row>");
    };
    L(
      4,
      `<Column id="thread" x={${CX}} y={${150 + (500 - 16 - 150) / 2}} w={${SIDE}} h={${500 - 16 - 150}} paddingX={26} gap={16} align="start">`,
    );
    L(
      5,
      `<Row id="kiko-says" paddingX={18} paddingY={12} radius={20} fill="#eef0f4">`,
    );
    L(6, words("words", s("kiko"), "#1b1d1f"));
    L(5, "</Row>");
    L(5, `<Row id="mine" w={${INNER}} justify="end">`);
    L(
      6,
      `<Column id="bubble" paddingX={18} paddingY={12} gap={6} radius={20} fill="#1b1d1f" align="start" originX={1} originY={0} ${A("scale", (n) => Math.max(0, back(sent(n))), 1)} ${A("opacity", (n) => clamp(sent(n) * 2), 1)}>`,
    );
    chip(7, "chip", true);
    L(7, words("note", s("note"), "#fff"));
    L(6, "</Column>");
    L(5, "</Row>");
    const r = (n: number) => clamp(Number(a(n, "reply")) || 0);
    const RH = 22 * 1.15 + 24;
    L(5, `<Group id="reply" w={${INNER}} h={${num(RH)}}>`);
    L(
      6,
      `<Row id="dots-line" x={${INNER / 2}} y={${num(RH / 2)}} w={${INNER}} h={${num(RH)}}>`,
    );
    L(
      7,
      `<Row id="dots" paddingX={18} paddingY={12} radius={20} fill="#eef0f4" originX={0} originY={0} ${A("scale", (n) => (r(n) < 0.5 ? Math.max(0, back(r(n) * 2)) : 1), 1)} ${A("opacity", (n) => (r(n) < 0.5 && r(n) > 0.001 ? clamp(r(n) * 4) : 0), 1)}>`,
    );
    L(
      8,
      `<Text id="dots" text="●●●" font="Inter" size={22} letterSpacing={0.18} color="#8e8e93" ${A("typed", (n) => 1 + Math.floor(((n / fps - t0) * 6) % 3), 3)} />`,
    );
    L(7, "</Row>");
    L(6, "</Row>");
    L(
      6,
      `<Row id="answer-line" x={${INNER / 2}} y={${num(RH / 2)}} w={${INNER}} h={${num(RH)}}>`,
    );
    L(
      7,
      `<Row id="answer" paddingX={18} paddingY={12} radius={20} fill="#eef0f4" ${A("opacity", (n) => (r(n) >= 0.5 ? 1 : 0), 1)}>`,
    );
    L(8, words("words", s("replyText"), "#1b1d1f"));
    L(7, "</Row>");
    L(6, "</Row>");
    L(5, "</Group>");
    L(4, "</Column>");
    // the composer: the chip dropped in, the note typed (or the placeholder), the send button
    const gone = (n: number) => (sent(n) > 0.05 ? 0 : 1);
    const ch = (n: number) =>
      clamp(Number(a(n, "chip_in") ?? a(n, "chipIn")) || 0) * gone(n);
    const ty = (n: number) => clamp(Number(a(n, "typed")) || 0) * gone(n);
    const chipW = 4 + 30 + 6 + guessWidth(s("chip"), 18) + 12;
    const CW = SIDE - 44;
    const room = CW - 24 - 50 - 10 - 10 - chipW;
    const note = Array.from(s("note"));
    L(
      4,
      `<Row id="composer" x={${CX}} y={536} w={${CW}} h={72} radius={36} paddingLeft={14} paddingRight={10} justify="between" fill="#fff" stroke="#e3e5ea" strokeWidth={1}>`,
    );
    L(5, `<Row id="draft" gap={10}>`);
    L(
      6,
      `<Group id="chip-slot" ${A("w", (n) => (ch(n) > 0.01 ? chipW : 0))} h={36}>`,
    );
    chip(
      7,
      "chip",
      false,
      ` x={${num(chipW / 2)}} y={18} originX={0} ${A("scale", (n) => Math.max(0, back(ch(n))), 1)} ${A("opacity", (n) => (ch(n) > 0.01 ? 1 : 0), 1)}`,
    );
    L(6, "</Group>");
    L(6, `<Group id="field" w={${num(room)}} h={30}>`);
    for (const [id, text, color, shown] of [
      [
        "placeholder",
        s("placeholder"),
        "#a0a4ad",
        (n: number) => (ty(n) > 0 ? 0 : 1),
      ],
      ["typing", note.join(""), "#1b1d1f", (n: number) => (ty(n) > 0 ? 1 : 0)],
    ] as const) {
      L(
        7,
        `<Row id=${attr_(id)} x={${num(room / 2)}} y={15} w={${num(room)}} h={30} clip ${A("opacity", shown, 1)}>`,
      );
      const typed =
        id === "typing"
          ? ` ${A("typed", (n) => Math.round(note.length * ty(n)), note.length)}`
          : "";
      L(
        8,
        `<Text id="words" text=${attr_(text)} font="Inter" size={21} color=${attr_(color)}${typed} />`,
      );
      L(7, "</Row>");
    }
    L(6, "</Group>");
    L(5, "</Row>");
    L(
      5,
      `<Row id="send" w={50} h={50} radius={25} fill="#1b1d1f" justify="center" ${A("opacity", (n) => (ty(n) > 0 ? 1 : 0.35), 1)}>`,
    );
    L(
      6,
      `<Text id="arrow" text="↑" font="Inter" size={24} weight={700} color="#fff" />`,
    );
    L(5, "</Row>");
    L(4, "</Row>");
    L(3, "</Group>");
    L(2, "</Row>");
    L(
      2,
      `<Rect id="hairline" x={810} y={${num(H / 2)}} w={1622} h={${num(H + 2)}} radius={23} stroke="rgba(20, 24, 40, 0.07)" strokeWidth={1} />`,
    );
    // the pointer, its tip at (curX, curY) of the window, pressing in about 15% 10% of its 46 px
    const pr = (n: number) => clamp(Number(a(n, "press")) || 0);
    const cx = (n: number) => Number(a(n, "curX") ?? -1);
    L(
      2,
      `<Group id="pointer" ${A("x", (n) => cx(n) * 1620)} ${A("y", (n) => Number(a(n, "curY") ?? 0) * H)} ${A("opacity", (n) => (a(n, "curX") == null || cx(n) < 0 ? 0 : 1), 1)}>`,
    );
    L(
      3,
      `<Group id="press" x={6.9} y={4.6} ${A("scale", (n) => ((1 - 0.18 * pr(n)) * 46) / 24)}>`,
    );
    L(
      4,
      `<Path id="arrow" x={-3.6} y={-2.4} d="M4 2.5 L4 19 L8.6 14.8 L11.6 21.4 L14.4 20.2 L11.5 13.7 L17.6 13.4 Z" fill="#000" stroke="#fff" strokeWidth={1.6} />`,
    );
    L(3, "</Group>");
    L(2, "</Group>");
    L(1, "</Group>");
    L(0, "</Group>");
  }

  /** A circle of radius r about (cx, cy) as a path, starting at its top and going clockwise (as a ring's progress). */
  const circlePath = (cx: number, cy: number, r: number) =>
    `M${cx} ${cy - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`;

  /**
   * A <studio-window> from basics, as its component.js draws it: a device seen from its top edge (a dark bezel round a
   * green screen) holding six reference pictures, each scanned in turn as `progress` goes 0 → 1, with a sweep, corner
   * brackets and chips of the colours and the design token found. The black island on top opens (`open`); with `call`
   * 1 it shows a film arriving (avatar, dismiss, accept), at work Kiko (who lands in it as `kiko` goes 0 → 1, `dent`
   * squashing the island) reads behind its glasses, with a label, the colours found so far and a progress ring.
   */
  function studioWindow(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const fps = w.c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const s = (k: string) => String(a(n0, k) ?? "");
    const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
    const back = (x: number) => {
      x = clamp(x);
      return 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2;
    };
    const A = (name: string, f: (n: number) => number, fallback?: number) =>
      attr(name, f, n0, n1, fps, t0, fallback) ?? "";
    const L = (d: number, line: string) => w.line(depth + d, line);
    const GREEN = "#3ddc84";
    const W = Number(P(n0).w) || 1200,
      H = Number(P(n0).h) || 900;
    const R = W * 0.165,
      PAD = W * 0.038;
    const SW = W - 2 * PAD,
      SH = H - PAD;
    const tl = (n: number) => n / fps - t0;
    const open = (n: number) => clamp(Number(a(n, "open")) || 0, 0, 1.2);
    const ih = (n: number) => W * (0.05 + 0.14 * open(n)),
      iw = (n: number) => W * (0.2 + 0.65 * open(n));
    const dent = (n: number) => Number(a(n, "dent")) || 0;
    const kv = (n: number) => clamp(Number(a(n, "kiko")) || 0),
      call = (n: number) => clamp(Number(a(n, "call")) || 0);
    const show = (n: number) => clamp((open(n) - 0.8) / 0.2);
    const prog = (n: number) => clamp(Number(a(n, "progress")) || 0);
    const busy = (n: number) => kv(n) * (1 - call(n)) * (prog(n) < 1 ? 1 : 0);
    const SHOTS = 6;
    const found = (n: number, i: number) =>
      back((prog(n) * SHOTS - i - 0.7) / 0.3);

    L(0, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    L(1, `<Group id="laid" x={${num(-W / 2)}} y={${num(-H / 2)}}>`);
    // the bezel, lit along its top edge
    const top = `radiusBottomLeft={0} radiusBottomRight={0}`;
    L(
      2,
      `<Rect id="rim" x={${num(W / 2)}} y={${num(H / 2)}} w={${num(W)}} h={${num(H)}} radius={${num(R)}} ${top} fill="#3a3c40" />`,
    );
    L(
      2,
      `<Rect id="bezel" x={${num(W / 2)}} y={${num(H / 2 + 1)}} w={${num(W)}} h={${num(H - 2)}} radius={${num(R)}} ${top} fill="#1b1d1f" />`,
    );
    L(
      2,
      `<Row id="screen" x={${num(W / 2)}} y={${num(PAD + SH / 2)}} w={${num(SW)}} h={${num(SH)}} radius={${num(R - PAD)}} ${top} fill="linear-gradient(160deg, #1fa16c, #19815c 55%, #12684a)" clip>`,
    );
    L(3, `<Group id="glass" w={${num(SW)}} h={${num(SH)}}>`);

    // the pictures, three across
    const gx = W * 0.06,
      gy = W * 0.245,
      gap = W * 0.026;
    const cw = (SW - 2 * gx - 2 * gap) / 3,
      chh = (cw * 9) / 16;
    const fs = W * 0.019;
    type Shape = [
      number,
      number,
      number,
      number,
      string,
      number | "pill" | "top",
      string?,
    ];
    const PICTURES: Shape[][] = [
      [[0.44, 0.4, 0.12, 0.22, "#08090a", 0.3]],
      [
        [0.18, 0.3, 0.3, 0.1, "#08090a", 3],
        [0.52, 0.28, 0.22, 0.14, "#0f9d63", "pill"],
        [0.44, 0.56, 0.12, 0.22, "#08090a", 0.3],
      ],
      [
        [0.24, 0.4, 0.52, 0.7, "#19815c", "top"],
        [0.38, 0.46, 0.24, 0.09, "#000", "pill"],
      ],
      [
        [0.14, 0.26, 0.56, 0.16, "#0f9d63", "pill"],
        [0.14, 0.48, 0.46, 0.16, "#ececee", "pill"],
        [0.48, 0.7, 0.38, 0.14, "#000", "pill"],
      ],
      [
        [0.22, 0.24, 0.56, 0.56, "#fff", 6, "#e3e5ea"],
        [0.28, 0.34, 0.3, 0.06, "#d5d6d7", 3],
      ],
      [[0.3, 0.44, 0.4, 0.1, "#fff", 3]],
    ];
    const PAL = [
      ["#f7f8fd", "#08090a", "#c9cbd3"],
      ["#0f9d63", "#08090a", "#f7f8fd"],
      ["#19815c", "#000000", "#f7f8fd"],
      ["#0f9d63", "#ececee", "#000000"],
      ["#ffffff", "#d5d6d7", "#e3e5ea"],
      ["#010d06", "#0b5a38", "#ffffff"],
    ];
    const tokens = s("tokens").split("|");
    PICTURES.forEach((shapes, i) => {
      const x = gx + (i % 3) * (cw + gap),
        y = gy + Math.floor(i / 3) * (chh + gap);
      const d = (n: number) => prog(n) * SHOTS - i;
      const scan = (n: number) => clamp(d(n) / 0.75);
      L(
        4,
        `<Row id=${attr_(`shot${i}`)} x={${num(x + cw / 2)}} y={${num(y + chh / 2)}} w={${num(cw)}} h={${num(chh)}} radius={${num(cw * 0.08)}} fill="#f7f8fd" clip>`,
      );
      L(5, `<Group id="picture" w={${num(cw)}} h={${num(chh)}}>`);
      if (i === 5) {
        L(
          6,
          `<Rect id="night" x={${num(cw / 2)}} y={${num(chh / 2)}} w={${num(cw)}} h={${num(chh)}} fill="radial-gradient(60% 80% at 0% 100%, #0b5a38, #010d06 70%)" />`,
        );
      }
      shapes.forEach(([sx, sy, sw, sh, fill, r, ring], j) => {
        const bw = sw * cw,
          bh = sh * chh;
        const radius =
          r === "pill"
            ? `radius={${num(bh / 2)}}`
            : r === "top"
              ? `radius={${num(bw * 0.14)}} radiusBottomLeft={0} radiusBottomRight={0}`
              : `radius={${num(r < 1 ? Math.min(bw, bh) * r : r)}}`;
        L(
          6,
          `<Rect id=${attr_(`s${j}`)} x={${num(sx * cw + bw / 2)}} y={${num(sy * chh + bh / 2)}} w={${num(bw)}} h={${num(bh)}} ${radius} fill=${attr_(fill)}${ring ? ` stroke=${attr_(ring)} strokeWidth={1}` : ""} />`,
        );
      });
      // the part not yet scanned, dimmed; the sweep and its glow
      const dimH = (n: number) => chh * (1 - scan(n));
      L(
        6,
        `<Rect id="dim" x={${num(cw / 2)}} ${A("y", (n) => chh - dimH(n) / 2)} w={${num(cw)}} ${A("h", dimH)} fill="rgba(18, 40, 30, 0.5)" />`,
      );
      const sweep = (n: number) => (scan(n) > 0 && scan(n) < 1 ? 1 : 0);
      L(
        6,
        `<Rect id="glow" x={${num(cw / 2)}} ${A("y", (n) => scan(n) * chh)} w={${num(cw + 8)}} h={11} fill="rgba(61, 220, 132, 0.7)" blur={7} ${A("opacity", sweep, 1)} />`,
      );
      L(
        6,
        `<Rect id="sweep" x={${num(cw / 2)}} ${A("y", (n) => scan(n) * chh)} w={${num(cw)}} h={3} fill=${attr_(GREEN)} ${A("opacity", sweep, 1)} />`,
      );
      // corner brackets: the outline of a rounded box, shown only near its corners
      const on = (n: number) =>
        d(n) > 0 && d(n) < 0.95
          ? Math.min(1, d(n) / 0.08, (0.95 - d(n)) / 0.15)
          : 0;
      const bx = cw * 0.86,
        by = chh * 0.86;
      L(
        6,
        `<Group id="brackets" x={${num(cw / 2)}} y={${num(chh / 2)}} ${A("scale", (n) => 1.06 - 0.06 * clamp(d(n) / 0.2), 1)} ${A("opacity", on, 1)}>`,
      );
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].forEach(([qx, qy], k) => {
        const kw = bx * 0.22,
          kh = by * 0.3;
        const ox = -bx / 2 + qx! * (bx - kw),
          oy = -by / 2 + qy! * (by - kh);
        L(
          7,
          `<Group id=${attr_(`corner${k}`)} x={${num(ox)}} y={${num(oy)}} w={${num(kw)}} h={${num(kh)}} clip>`,
        );
        L(
          8,
          `<Rect id="edge" x={${num(bx / 2 - qx! * (bx - kw))}} y={${num(by / 2 - qy! * (by - kh))}} w={${num(bx)}} h={${num(by)}} radius={10} stroke=${attr_(GREEN)} strokeWidth={3} />`,
        );
        L(7, "</Group>");
      });
      L(6, "</Group>");
      // the chips found in it, popping in one after another
      L(
        6,
        `<Row id="corner" x={${num(cw / 2)}} y={${num(chh / 2)}} w={${num(cw)}} h={${num(chh)}} paddingLeft={${num(cw * 0.05)}} paddingTop={${num(chh * 0.07)}} align="start">`,
      );
      L(6, `<Column id="chips" gap={${num(fs * 0.45)}} align="start">`);
      const kinds: string[] = ["palette"];
      if (tokens[i]) kinds.push("token");
      kinds.forEach((kind, j) => {
        const v = (n: number) => back((d(n) - 0.7 - j * 0.12) / 0.3);
        L(
          7,
          `<Row id=${attr_(kind)} h={${num(fs * 2)}} radius={${num(fs)}} paddingLeft={${num(fs * (j ? 0.75 : 0.5))}} paddingRight={${num(fs * 0.75)}} gap={${num(fs * 0.45)}} fill="rgba(255, 255, 255, 0.94)" originX={0} ${A("scale", (n) => Math.max(0, v(n)), 1)} ${A("opacity", (n) => clamp(v(n) * 2), 1)}>`,
        );
        if (kind === "palette") {
          L(8, `<Row id="dots" gap={${num(-fs * 0.3)}}>`);
          PAL[i]!.forEach((c, k) =>
            L(
              9,
              `<Ellipse id=${attr_(`dot${k}`)} w={${num(fs * 0.95)}} h={${num(fs * 0.95)}} fill=${attr_(c)} stroke="rgba(27, 29, 31, 0.35)" strokeWidth={1} />`,
            ),
          );
          L(8, "</Row>");
          L(
            8,
            `<Text id="label" text=${attr_(s("paletteLabel"))} font="Inter" size={${num(fs)}} weight={600} color="#1b1d1f" />`,
          );
        } else
          L(
            8,
            `<Text id="token" text=${attr_(tokens[i]!)} font="Inter" size={${num(fs)}} weight={600} color="#1b1d1f" />`,
          );
        L(7, "</Row>");
      });
      L(6, "</Column>");
      L(6, "</Row>");
      L(5, "</Group>");
      L(4, "</Row>");
    });

    // the status bar, until the island opens over it
    L(
      4,
      `<Row id="status" x={${num(SW / 2)}} y={${num(W * 0.03 + W * 0.012)}} w={${num(SW)}} paddingX={${num(W * 0.1)}} justify="between" ${A("opacity", (n) => 1 - show(n), 1)}>`,
    );
    L(
      5,
      `<Text id="clock" text="9:41" font="Inter" size={${num(W * 0.02)}} weight={600} color="#fff" />`,
    );
    L(
      5,
      `<Text id="signal" text="●●● ▮" font="Inter" size={${num(W * 0.02)}} weight={600} color="#fff" />`,
    );
    L(4, "</Row>");

    // the island: pushed down and squashed as Kiko lands in it
    const ty = (n: number) => W * 0.02 + dent(n) * ih(n) * 0.42;
    L(
      4,
      `<Row id="island" x={${num(SW / 2)}} ${A("y", (n) => ty(n) + ih(n) / 2)} ${A("w", iw)} ${A("h", ih)} ${A("radius", (n) => ih(n) / 2)} ${A("paddingLeft", (n) => ih(n) * 0.15)} ${A("paddingRight", (n) => ih(n) * 0.2)} justify="between" fill="#000" clip originY={0} ${A("scaleX", (n) => 1 + 0.05 * dent(n), 1)} ${A("scaleY", (n) => 1 - 0.24 * dent(n), 1)}>`,
    );
    L(5, `<Row id="lead" ${A("gap", (n) => ih(n) * 0.08)}>`);
    // who: the film's avatar, or Kiko (busy at work: reading, blinking, bobbing, a ring turning round it)
    const kd = (n: number) => ih(n) * 0.7;
    L(
      6,
      `<Group id="who" ${A("w", kd)} ${A("h", kd)} ${A("opacity", (n) => Math.max(kv(n), show(n) * call(n)), 1)}>`,
    );
    L(7, `<Group id="box" ${A("scale", (n) => kd(n) / 100)}>`);
    L(
      8,
      `<Path id="spin" x={50} y={50} d=${attr_(circlePath(0, 0, 48 * 1.24))} stroke=${attr_(GREEN)} strokeWidth={${num(3.2 * 1.24)}} trimEnd={0.22} ${A("rotate", (n) => tl(n) * 300)} ${A("opacity", busy, 1)} />`,
    );
    L(8, `<Group id="film" ${A("opacity", (n) => 1 - kv(n), 1)}>`);
    L(9, `<Ellipse id="disc" x={50} y={50} w={100} h={100} fill="#8e8e93" />`);
    L(
      9,
      `<Rect id="frame" x={50} y={50} w={46} h={34} radius={6} fill="#d1d1d6" />`,
    );
    L(9, `<Path id="play" d="M45 42 L58 50 L45 58 Z" fill="#8e8e93" />`);
    L(8, "</Group>");
    L(
      8,
      `<Group id="kiko" x={50} y={50} ${A("scale", (n) => 0.4 + 0.6 * kv(n), 1)} ${A("opacity", kv, 1)}>`,
    );
    L(9, `<Ellipse id="disc" w={100} h={100} fill="#fff" />`);
    const bob = (n: number) => busy(n) * 2.2 * Math.sin(tl(n) * 6);
    L(9, `<Group id="body" x={-50} ${A("y", (n) => -50 + bob(n), -50)}>`);
    L(10, `<Ellipse id="head" x={50} y={58} w={60} h={60} fill="#000" />`);
    const look = (n: number) => {
      const rd = (tl(n) * 1.25) % 1;
      return rd < 0.8 ? -1 + 2 * (rd / 0.8) : 1 - 2 * ((rd - 0.8) / 0.2);
    };
    const blink = (n: number) => (busy(n) && tl(n) % 1.7 < 0.1 ? 0.15 : 1);
    L(
      10,
      `<Group id="eyes" ${A("x", (n) => look(n) * 6 * busy(n), 0)} ${A("y", (n) => -2 * busy(n), 0)}>`,
    );
    for (const [k, ex] of [
      [0, 42],
      [1, 58],
    ] as const)
      L(
        11,
        `<Rect id=${attr_(`eye${k}`)} x={${ex}} y={59.5} w={7} ${A("h", (n) => 15 * blink(n), 15)} radius={3.5} fill="#fff" />`,
      );
    L(10, "</Group>");
    const glint = (n: number) =>
      3.2 + busy(n) * 1.2 * (0.5 + 0.5 * Math.sin(tl(n) * 9));
    for (const [k, gx2] of [
      [0, 39.5],
      [1, 60.5],
    ] as const)
      L(
        10,
        `<Rect id=${attr_(`lens${k}`)} x={${gx2}} y={59} ${A("w", (n) => 21 + glint(n))} ${A("h", (n) => 23 + glint(n))} radius={7.6} stroke=${attr_(GREEN)} ${A("strokeWidth", glint)} />`,
      );
    L(
      10,
      `<Path id="arms" d="M29 54 L21 52.5 M71 54 L79 52.5" stroke=${attr_(GREEN)} ${A("strokeWidth", glint)} />`,
    );
    L(9, "</Group>");
    L(8, "</Group>");
    L(7, "</Group>");
    L(6, "</Group>");
    // what it says: the call's words, or the work's
    const fsI = (n: number) => Math.max(24, ih(n) * 0.19);
    const label = Math.max(
      guessWidth(s("callLabel"), 51),
      guessWidth(s("label"), 51),
      guessWidth(s("callSub"), 41),
      guessWidth(s("sub"), 41),
    );
    const lineH = (n: number) =>
      fsI(n) * 1.25 + Math.max(20, fsI(n) * 0.8) * 1.25;
    L(
      6,
      `<Group id="words" w={${num(label)}} ${A("h", lineH)} ${A("opacity", show, 1)}>`,
    );
    for (const [id, sub, main, when] of [
      ["call", "callSub", "callLabel", (n: number) => (call(n) > 0.5 ? 1 : 0)],
      ["work", "sub", "label", (n: number) => (call(n) > 0.5 ? 0 : 1)],
    ] as const) {
      L(
        7,
        `<Row id=${attr_(id)} x={${num(label / 2)}} ${A("y", (n) => lineH(n) / 2)} w={${num(label)}} ${A("opacity", when, 1)}>`,
      );
      L(8, `<Column id="lines" align="start">`);
      L(
        9,
        `<Text id="small" text=${attr_(s(sub))} font="Inter" ${A("size", (n) => Math.max(20, fsI(n) * 0.8))} weight={400} color="#8e8e93" />`,
      );
      L(
        9,
        `<Text id="big" text=${attr_(s(main))} font="Inter" ${A("size", fsI)} weight={400} color="#fff" />`,
      );
      L(8, "</Column>");
      L(7, "</Row>");
    }
    L(6, "</Group>");
    L(5, "</Row>");
    // the right: the colours found so far and the ring (at work), or dismiss and accept (a call)
    L(5, `<Row id="end" ${A("gap", (n) => ih(n) * 0.14)}>`);
    L(6, `<Row id="found" ${A("opacity", (n) => show(n) * (1 - call(n)), 1)}>`);
    for (let i = 0; i < SHOTS; i++) {
      const dd = (n: number) => ih(n) * 0.2 * Math.max(0, found(n, i));
      L(
        7,
        `<Ellipse id=${attr_(`c${i}`)} ${A("w", dd)} ${A("h", dd)} ${i ? A("x", (n) => -ih(n) * 0.2 * 0.22 * clamp(found(n, i)) * i, 0) : ""} fill=${attr_(PAL[i]![0]!)} stroke="rgba(255, 255, 255, 0.35)" strokeWidth={1} ${A("opacity", (n) => clamp(found(n, i) * 3), 1)} />`,
      );
    }
    L(6, "</Row>");
    const rd = (n: number) => (call(n) >= 1 ? 0 : ih(n) * 0.55);
    L(
      6,
      `<Group id="ring" ${A("w", rd)} ${A("h", rd)} ${A("opacity", (n) => show(n) * (1 - call(n)), 1)}>`,
    );
    L(7, `<Group id="box" ${A("scale", (n) => rd(n) / 100)}>`);
    L(
      8,
      `<Path id="track" d=${attr_(circlePath(50, 50, 46))} stroke="rgba(255, 255, 255, 0.16)" strokeWidth={8} />`,
    );
    L(
      8,
      `<Path id="done" d=${attr_(circlePath(50, 50, 46))} stroke=${attr_(GREEN)} strokeWidth={8} ${A("trimEnd", prog, 1)} ${A("opacity", (n) => (prog(n) > 0 ? 1 : 0), 1)} />`,
    );
    L(7, "</Group>");
    const pct = a(n0, "percent") !== false;
    if (pct)
      L(
        7,
        `<Text id="percent" ${A("x", (n) => rd(n) / 2)} ${A("y", (n) => rd(n) / 2)} text="{}%" ${A("value", (n) => Math.round(prog(n) * 100))} font="Inter" ${A("size", (n) => ih(n) * 0.15)} weight={600} color="#fff" ${A("opacity", (n) => (prog(n) >= 1 ? 0 : 1), 1)} />`,
      );
    L(
      7,
      `<Text id="tick" ${A("x", (n) => rd(n) / 2)} ${A("y", (n) => rd(n) / 2)} text="✓" font="Inter" ${A("size", (n) => ih(n) * 0.24)} weight={600} color=${attr_(GREEN)} ${A("opacity", (n) => (prog(n) >= 1 ? 1 : 0), 1)} />`,
    );
    L(6, "</Group>");
    const bd = (n: number) => (call(n) > 0 ? ih(n) * 0.55 : 0);
    L(
      6,
      `<Row id="answer" ${A("gap", (n) => ih(n) * 0.14)} ${A("opacity", (n) => show(n) * call(n), 1)}>`,
    );
    for (const [id, bg, d] of [
      ["dismiss", "#ff3b30", "M36 36 L64 64 M64 36 L36 64"],
      ["accept", "#34c759", "M32 51 L45 64 L69 38"],
    ] as const) {
      L(7, `<Group id=${attr_(id)} ${A("w", bd)} ${A("h", bd)}>`);
      L(8, `<Group id="box" ${A("scale", (n) => bd(n) / 100)}>`);
      L(
        9,
        `<Ellipse id="disc" x={50} y={50} w={100} h={100} fill=${attr_(bg)} />`,
      );
      L(9, `<Path id="mark" d=${attr_(d)} stroke="#fff" strokeWidth={9} />`);
      L(8, "</Group>");
      L(7, "</Group>");
    }
    L(6, "</Row>");
    L(5, "</Row>");
    L(4, "</Row>");
    L(3, "</Group>");
    L(2, "</Row>");
    L(1, "</Group>");
    L(0, "</Group>");
  }

  type M2 = [number, number, number, number]; // a b c d: x' = a x + c y, y' = b x + d y (CSS matrix order)
  type Turn = { r1: number; s1: number; s2: number; r2: number };
  /**
   * A 2×2 linear map as a turn, a scale and a turn (degrees), the transforms a Group and the shape in it can take: M =
   * R(r1) · diag(s1, s2) · R(r2). Of the ways to write it, the one nearest `near` (the frame before), so the angles
   * don't jump between frames.
   */
  function turnScaleTurn([a, b, c, d]: M2, near?: Turn): Turn {
    const E = (a + d) / 2,
      F = (a - d) / 2,
      G = (b + c) / 2,
      H = (b - c) / 2;
    const Q = Math.hypot(E, H),
      R = Math.hypot(F, G);
    const s1 = Q + R,
      s2 = Q - R;
    const a1 = Math.atan2(G, F),
      a2 = Math.atan2(H, E);
    let r1 = ((a2 + a1) / 2) * (180 / Math.PI),
      r2 = ((a2 - a1) / 2) * (180 / Math.PI);
    // a near-uniform scale leaves the split of the turn free: keep the first turn where it was
    if (near && R < 1e-6 * Math.max(1, Q)) {
      const total = r1 + r2;
      r1 = near.r1;
      r2 = total - r1;
    }
    const options: Turn[] = [
      { r1, s1, s2, r2 },
      { r1: r1 + 180, s1, s2, r2: r2 + 180 },
      { r1: r1 + 90, s1: s2, s2: s1, r2: r2 - 90 },
      { r1: r1 - 90, s1: s2, s2: s1, r2: r2 + 90 },
    ];
    if (!near) return options[0]!;
    const wrap = (x: number, to: number) =>
      x + 360 * Math.round((to - x) / 360);
    let best = options[0]!,
      cost = Infinity;
    for (const o of options) {
      const q = { ...o, r1: wrap(o.r1, near.r1) };
      q.r2 = wrap(q.r2, near.r2);
      const k =
        Math.abs(q.r1 - near.r1) +
        Math.abs(q.r2 - near.r2) +
        Math.abs(q.s1 - near.s1) +
        Math.abs(q.s2 - near.s2);
      if (k < cost) {
        cost = k;
        best = q;
      }
    }
    return best;
  }

  /**
   * A <kiko-agent> from basics, as its component.js draws it: a black ball turned in 3D (yaw, pitch, roll) and projected
   * each frame, alive on its own (breathing, swaying, glancing, blinking on a seeded schedule), squashed and stretched,
   * its capsule eyes sliding over the surface and foreshortening, wearing wire glasses whose arms run back past its
   * ears. Each part is a basic shape under a turn, a scale and a turn worked out per frame: the projection of a flat
   * part is near enough a linear map. Only the ball (round 1) is drawn, without its antenna.
   */
  function kikoAgent(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const fps = w.c.meta.fps;
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const nm = (n: number, k: string, d = 0) =>
      Number.isFinite(Number(a(n, k))) && a(n, k) !== null && a(n, k) !== ""
        ? Number(a(n, k))
        : d;
    const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
    const smooth = (x: number) => {
      x = clamp(x);
      return x * x * (3 - 2 * x);
    };
    const L = (d: number, line: string) => w.line(depth + d, line);
    const A = (name: string, f: (n: number) => number, fallback?: number) =>
      attr(name, f, n0, n1, fps, t0, fallback) ?? "";
    const DEG = Math.PI / 180;
    if (nm(n0, "round") < 0.5) why("kiko-agent rounded cube (round < 0.5)");
    if (nm(n0, "antenna", 1) > 0.01) why("kiko-agent antenna");
    const rnd = seeded(Number(P(n0).seed) || 1);
    const lt = (n: number) => n / fps - l.start;
    const idle = (t: number) => {
      const wave = (k: number, f: number) =>
        Math.sin(2 * Math.PI * (t * f + rnd(k)));
      const SLOT = 1.6;
      const i = Math.floor(t / SLOT),
        x = (t - i * SLOT) / SLOT;
      const target = (k: number) =>
        k % 3 === 2 ? 0 : (rnd(100 + k) - 0.5) * 2;
      const g = target(i - 1) + (target(i) - target(i - 1)) * smooth(x / 0.22);
      const gy =
        (rnd(300 + i) - 0.5) * 0.5 * smooth(x / 0.22) +
        (rnd(299 + i) - 0.5) * 0.5 * (1 - smooth(x / 0.22));
      return {
        breathe: 0.5 + 0.5 * wave(1, 1 / 3.1),
        yaw: 9 * g + 3 * wave(2, 0.23),
        pitch: 4 * wave(3, 0.31) + 5 * gy,
        roll: 3.2 * wave(4, 0.19) + 1.4 * wave(5, 0.47),
        bob: 1.6 * wave(6, 0.37),
        look: 0.35 * g,
        lookY: 0.4 * gy,
      };
    };
    const lids = (t: number) => {
      let at = 0.9 + rnd(500) * 1.2,
        open = 1;
      for (let k = 0; at < t + 0.01 && k < 400; k++) {
        const s = t - at;
        if (s >= 0 && s < 0.07) open = Math.min(open, 1 - smooth(s / 0.07));
        else if (s >= 0.07 && s < 0.35) {
          const u = (s - 0.07) / 0.28;
          open = 1 - Math.pow(1 - u, 3) * Math.cos(u * Math.PI * 1.5);
        }
        at += rnd(600 + k) < 0.18 ? 0.32 : 2.2 + rnd(700 + k) * 2.2;
      }
      return clamp(open, 0, 1.1);
    };
    type V = [number, number, number];
    const rotation = (yaw: number, pitch: number, roll: number) => {
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pitch),
        sp = Math.sin(pitch),
        cr = Math.cos(roll),
        sr = Math.sin(roll);
      const ry = [
        [cy, 0, sy],
        [0, 1, 0],
        [-sy, 0, cy],
      ];
      const rx = [
        [1, 0, 0],
        [0, cp, -sp],
        [0, sp, cp],
      ];
      const rz = [
        [cr, -sr, 0],
        [sr, cr, 0],
        [0, 0, 1],
      ];
      const mul = (p: number[][], q: number[][]) =>
        p.map((r) =>
          [0, 1, 2].map(
            (j) => r[0]! * q[0]![j]! + r[1]! * q[1]![j]! + r[2]! * q[2]![j]!,
          ),
        );
      return mul(rz, mul(rx, ry));
    };
    const apply = (m: number[][], v: V): V =>
      [0, 1, 2].map(
        (i) => m[i]![0]! * v[0] + m[i]![1]! * v[1] + m[i]![2]! * v[2],
      ) as V;
    // the ball: a sphere of radius 34, its feet at y = +34
    const RB = 34;
    const F = 420;
    // everything about one frame, as renderAt works it out
    const frame = (n: number) => {
      const t = lt(n);
      const life = clamp(nm(n, "alive", 1)),
        wake = clamp(nm(n, "wake", 1));
      const lf = idle(t);
      const look = nm(n, "look") + lf.look * life * wake,
        lookY = nm(n, "lookY") + lf.lookY * life * wake;
      const yaw = (nm(n, "yaw") + lf.yaw * life * wake + look * 14) * DEG;
      const pitch = (nm(n, "pitch") + lf.pitch * life * wake - lookY * 8) * DEG;
      const roll = (nm(n, "roll") + lf.roll * life) * DEG;
      const R = rotation(yaw, pitch, roll);
      const s = nm(n, "squash") + 0.03 * (lf.breathe - 0.5) * life;
      const sy = clamp(1 - s * 0.3, 0.35, 1.8),
        sxz = 1 / Math.sqrt(sy);
      const bob = lf.bob * life * wake;
      const st = Math.max(0, nm(n, "stretch")),
        sa = nm(n, "stretchAngle") * DEG,
        ca = Math.cos(sa),
        sn = Math.sin(sa);
      const along2 = 1 + st,
        across2 = 1 / Math.sqrt(1 + st),
        mid = 90 - RB * sy;
      // the screen map after the perspective divide: squash, then stretch along its angle
      const flat = (x: number, y: number): [number, number] => {
        x *= sxz;
        y *= sy;
        if (st > 0) {
          const u = x * ca + y * sn,
            v = -x * sn + y * ca;
          return [
            u * along2 * ca - v * across2 * sn,
            u * along2 * sn + v * across2 * ca,
          ];
        }
        return [x, y];
      };
      const proj = (v: V): V => {
        const r = apply(R, v);
        const k = F / (F - r[2]);
        const [x, y] = flat(r[0] * k, r[1] * k);
        return [50 + x, mid + y + Math.min(0, bob), r[2]];
      };
      // the linear map of a flat part at `at`, its x along ex and its y along ey (3D), as projected
      const linear = (at: V, ex: V, ey: V) => {
        const c = proj(at),
          px = proj([at[0] + ex[0], at[1] + ex[1], at[2] + ex[2]]),
          py = proj([at[0] + ey[0], at[1] + ey[1], at[2] + ey[2]]);
        return {
          c,
          m: [px[0] - c[0], px[1] - c[1], py[0] - c[0], py[1] - c[1]] as M2,
        };
      };
      return { t, life, wake, look, lookY, R, proj, flat, mid, bob, linear };
    };
    const frames = new Map<number, ReturnType<typeof frame>>();
    const at = (n: number) =>
      frames.get(n) ?? (frames.set(n, frame(n)), frames.get(n)!);
    // a part's turn-scale-turn over the frames, kept continuous
    const turns = (f: (n: number) => M2) => {
      const out = new Map<number, Turn>();
      let prev: Turn | undefined;
      for (let n = n0; n <= n1; n++) {
        prev = turnScaleTurn(f(n), prev);
        out.set(n, prev);
      }
      return (n: number) => out.get(n)!;
    };
    // a shape drawn under a per-frame linear map about a per-frame centre
    const mapped = (
      d: number,
      id: string,
      centre: (n: number) => [number, number],
      m: (n: number) => M2,
      shape: (rotate: string) => string,
      opacity?: (n: number) => number,
    ) => {
      const T = turns(m);
      L(
        d,
        `<Group id=${attr_(id)} ${A("x", (n) => centre(n)[0])} ${A("y", (n) => centre(n)[1])} ${A("rotate", (n) => T(n).r1, 0)} ${A("scaleX", (n) => T(n).s1, 1)} ${A("scaleY", (n) => T(n).s2, 1)}${opacity ? ` ${A("opacity", opacity, 1)}` : ""}>`,
      );
      L(d + 1, shape(A("rotate", (n) => T(n).r2, 0)));
      L(d, "</Group>");
    };

    const W = Number(P(n0).w) || 100,
      H = Number(P(n0).h) || 100;
    // slotOf: stand in a pill headline's slot, shifted sideways by where its line lays the pill, as measured this frame
    // (size("<line>-pill").x, from the line's centre), and eased in and out of it by slotMix
    let slotLine = "";
    if (a(n0, "slotOf")) {
      const line = w.c.groups
        .flatMap((g) => g.layers)
        .find((x) => (x as any).props?.attrs?.slotId === a(n0, "slotOf"));
      if (line) slotLine = line.id;
      else why(`kiko-agent slotOf "${a(n0, "slotOf")}" not found`);
    }
    const inner = (s: string | null, d: string) =>
      s ? s.slice(s.indexOf("{") + 1, -1) : d;
    const slotAttr = slotLine
      ? `x={(t) => (size(${str(`${slotLine}-pill`)}).x + ${inner(
          attr("v", (n) => nm(n, "slotBase"), n0, n1, fps, t0),
          "0",
        )}) * ${inner(
          attr("v", (n) => clamp(nm(n, "slotMix", 1)), n0, n1, fps, t0),
          "1",
        )} * ${num(100 / W)}}`
      : "";
    L(0, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    L(
      1,
      `<Group id="box" x={${num(-W / 2)}} y={${num(-H / 2)}} scaleX={${num(W / 100)}} scaleY={${num(H / 100)}}>`,
    );
    L(2, `<Group id="slot" ${slotAttr}>`);
    // the disc behind it
    const disc = (n: number) => clamp(nm(n, "disc"));
    if ([...Array(n1 - n0 + 1).keys()].some((k) => disc(n0 + k) > 0.01))
      L(
        3,
        `<Ellipse id="disc" x={50} y={56} ${A("w", (n) => 124 * disc(n))} ${A("h", (n) => 124 * disc(n))} fill="#fff" />`,
      );
    const bodyOn = (n: number) => nm(n, "body", 1) > 0.5;
    const g = (n: number) => clamp(nm(n, "glasses"), 0, 1.3);
    const wears = [...Array(n1 - n0 + 1).keys()].some((k) => g(n0 + k) >= 0.01);
    const color = String(a(n0, "glassesColor") || "#3ddc84");
    // the glasses' measures, as glasses() takes them
    const GY = 4.6,
      GZ = 35.8,
      GCX = 13.4,
      WRAP = 0.22;
    const sw = (n: number) => 2.8 * g(n);
    const armIn = (n: number, side: number) => apply(at(n).R, [side, 0, 0])[2];
    // an arm piece from p to q (screen), as a round-ended bar
    const bar = (
      d: number,
      id: string,
      ends: (n: number) => [V, V],
      width: (n: number) => number,
      opacity: (n: number) => number,
    ) => {
      const p = (n: number) => at(n).proj(ends(n)[0]),
        q = (n: number) => at(n).proj(ends(n)[1]);
      let prev = 0;
      const ang = new Map<number, number>();
      for (let n = n0; n <= n1; n++) {
        const raw =
          (Math.atan2(q(n)[1] - p(n)[1], q(n)[0] - p(n)[0]) * 180) / Math.PI;
        prev = n === n0 ? raw : raw + 360 * Math.round((prev - raw) / 360);
        ang.set(n, prev);
      }
      L(
        d,
        `<Rect id=${attr_(id)} ${A("x", (n) => (p(n)[0] + q(n)[0]) / 2)} ${A("y", (n) => (p(n)[1] + q(n)[1]) / 2)} ${A("w", (n) => Math.hypot(q(n)[0] - p(n)[0], q(n)[1] - p(n)[1]) + width(n))} ${A("h", width)} ${A("radius", (n) => width(n) / 2)} ${A("rotate", (n) => ang.get(n)!, 0)} fill=${attr_(color)} ${A("opacity", opacity, 1)} />`,
      );
    };
    const arm = (side: number) => {
      const RY = (n: number) => 12.2 * g(n),
        RX = (n: number) => 12.4 * g(n);
      const c: V = [side * GCX, GY, GZ - 1.2];
      const ca = Math.cos(side * WRAP),
        sa = Math.sin(side * WRAP);
      const e0 = (n: number): V => [
        c[0] + side * RX(n) * ca,
        GY - RY(n) * 0.45,
        c[2] - side * RX(n) * sa,
      ];
      const e1 = (n: number): V => [side * 33.6, GY - RY(n) * 0.55, 10];
      const e2 = (n: number): V => [side * 34.6, GY - RY(n) * 0.6, -14];
      return { e0, e1, e2 };
    };
    const on = (n: number) => (g(n) >= 0.01 ? 1 : 0);
    // the far arms, behind the head
    if (wears)
      [-1, 1].forEach((side, i) => {
        const { e1, e2 } = arm(side);
        bar(
          3,
          `arm-back-${i}`,
          (n) => [e1(n), e2(n)],
          (n) => sw(n) * 0.8,
          (n) =>
            on(n) *
            (bodyOn(n)
              ? armIn(n, side) > 0.05
                ? 0
                : clamp(armIn(n, side) * 3)
              : 0),
        );
      });
    // the body: a sphere's outline is a circle, squashed and stretched; its centre is the projected centre
    L(3, `<Group id="body" ${A("opacity", (n) => (bodyOn(n) ? 1 : 0), 1)}>`);
    const ring = RB / Math.sqrt(1 - (RB / F) ** 2); // the silhouette of a sphere seen from F away
    mapped(
      4,
      "ball",
      (n) => at(n).proj([0, 0, 0]).slice(0, 2) as [number, number],
      (n) => {
        const f = at(n);
        const [a1, b1] = f.flat(1, 0),
          [c1, d1] = f.flat(0, 1);
        return [a1, b1, c1, d1];
      },
      (rot) =>
        `<Ellipse id="shape" w={${num(2 * ring)}} h={${num(2 * ring)}} fill="#000" ${rot} />`,
    );
    // the eyes: capsules on the surface, foreshortened as it turns away
    const round = clamp(nm(n0, "round"));
    [-1, 1].forEach((side, i) => {
      const eye = (n: number) => {
        const f = at(n);
        const gz = 1 - 0.6 * clamp(nm(n, "glasses"));
        const dir: V = [
          side * (0.42 - 0.17 * round) + f.look * 0.42 * gz,
          -0.2 + 0.34 * round + f.lookY * 0.3 * gz,
          1,
        ];
        const k = RB / Math.hypot(...dir);
        const p: V = [dir[0] * k, dir[1] * k, dir[2] * k];
        const nz = apply(f.R, [p[0] / RB, p[1] / RB, p[2] / RB])[2];
        return { p, vis: smooth((nz - 0.05) / 0.25) };
      };
      const open = (n: number) =>
        Math.max(
          0.1,
          at(n).wake * (a(n, "blink") !== false ? lids(at(n).t) : 1),
        );
      const ew = 4.6 - 0.7 * round,
        eh = 9.2 - 0.6 * round;
      mapped(
        4,
        `eye${i}`,
        (n) => at(n).proj(eye(n).p).slice(0, 2) as [number, number],
        (n) => {
          const p = eye(n).p;
          return at(n).linear(p, [1, 0, 0], [0, 1, 0]).m;
        },
        (rot) =>
          `<Rect id="shape" w={${num(2 * ew)}} ${A("h", (n) => Math.max(2 * ew * 0.2, 2 * eh * open(n)))} ${A("radius", (n) => Math.min(ew, eh * open(n)))} fill="#fff" ${rot} />`,
        (n) => eye(n).vis,
      );
    });
    L(3, "</Group>");
    // the glasses in front: near arms, lenses, bridge
    if (wears) {
      const face = (n: number) => apply(at(n).R, [0, 0, 1])[2];
      const vis = (n: number) =>
        on(n) * (bodyOn(n) ? clamp((face(n) + 0.15) / 0.35) : 1);
      [-1, 1].forEach((side, i) => {
        const { e0, e1, e2 } = arm(side);
        bar(
          3,
          `arm-${i}`,
          (n) => [e0(n), e1(n)],
          (n) => sw(n) * 0.8,
          (n) => on(n) * (bodyOn(n) ? clamp(0.35 + armIn(n, side) * 2) : 1),
        );
        bar(
          3,
          `arm-near-${i}`,
          (n) => [e1(n), e2(n)],
          (n) => sw(n) * 0.8,
          (n) =>
            on(n) *
            (bodyOn(n) && armIn(n, side) > 0.05
              ? clamp(armIn(n, side) * 3)
              : 0),
        );
      });
      [-1, 1].forEach((side, i) => {
        const c: V = [side * GCX, GY, GZ - 1.2];
        const ca = Math.cos(side * WRAP),
          sa = Math.sin(side * WRAP);
        // a rounded square in a plane turned a little round the head, stroked inside its edge as wide as the frame
        mapped(
          3,
          `lens${i}`,
          (n) => at(n).proj(c).slice(0, 2) as [number, number],
          (n) => at(n).linear(c, [ca, 0, -sa], [0, 1, 0]).m,
          (rot) =>
            `<Rect id="frame" ${A("w", (n) => 2 * 12.4 * g(n) + sw(n))} ${A("h", (n) => 2 * 12.2 * g(n) + sw(n))} ${A("radius", (n) => 12.2 * g(n) * 0.62)} stroke=${attr_(color)} ${A("strokeWidth", sw)} ${rot} />`,
          vis,
        );
      });
      // the bridge: a little arch between the lenses, drawn in the face's plane (glasses at full size)
      const bc: V = [0, GY, GZ];
      const b0x = -GCX + 12.4 * 0.98,
        by0 = -12.2 * 0.35,
        bcy = 2 * -12.2 * 0.62 - by0;
      mapped(
        3,
        "bridge",
        (n) => at(n).proj(bc).slice(0, 2) as [number, number],
        (n) => at(n).linear(bc, [1, 0, 0], [0, 1, 0]).m,
        (rot) =>
          `<Path id="arch" d=${attr_(`M${num(b0x)} ${num(by0)} Q0 ${num(bcy)} ${num(-b0x)} ${num(by0)}`)} stroke=${attr_(color)} strokeWidth={${num(2.8 * 0.85)}} ${rot} />`,
        vis,
      );
    }
    L(2, "</Group>");
    L(1, "</Group>");
    L(0, "</Group>");
  }

  /** Points along a Catmull-Rom curve through pts, SPAN per span, as core/depth.ts smooth draws a line in depth. */
  function catmullRom(pts: number[][], SPAN = 12): number[][] {
    if (pts.length < 3) return pts;
    const out: number[][] = [pts[0]!];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[Math.max(0, i - 1)]!,
        b = pts[i]!,
        c = pts[i + 1]!,
        d = pts[Math.min(pts.length - 1, i + 2)]!;
      for (let k = 1; k <= SPAN; k++) {
        const t = k / SPAN,
          t2 = t * t,
          t3 = t2 * t;
        out.push(
          [0, 1, 2].map(
            (j) =>
              0.5 *
              (2 * b[j]! +
                (c[j]! - a[j]!) * t +
                (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t2 +
                (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t3),
          ),
        );
      }
    }
    return out;
  }

  /**
   * The transitions kit's overlays (examples/transitions components: wipe-panels, shape-reveal, tile-dissolve,
   * ink-reveal, light-sweep, whip-blur) from basics. Each is read frame by frame from the project's own component code
   * (its pure helpers: when a band starts, where a drop lands, a shape's outline), so they move as the stage draws them;
   * what the browser drew with CSS is drawn here with the engine's own: bands and tiles as Rects, a shape and its hole as
   * a Morph and a Subtract, ink as circles joined in a Union, and a backdrop filter as a Grade that holds its region.
   */
  const transitionKit = await (async () => {
    const lib = path.resolve(dir!, "components");
    // a component module defines its element class when it loads; only its pure helpers are used here
    (globalThis as { HTMLElement?: unknown }).HTMLElement ??= class {};
    const kits = new Map<
      string,
      { mod: any; cover: any; defaults: Record<string, unknown> }
    >();
    for (const tag of [
      "wipe-panels",
      "shape-reveal",
      "tile-dissolve",
      "ink-reveal",
      "light-sweep",
      "whip-blur",
    ]) {
      if (!isOfficial("transitions", tag)) continue;
      const at = path.join(lib, tag);
      if (
        !fs.existsSync(path.join(at, "component.ts")) ||
        !fs.existsSync(path.join(at, "cover.ts"))
      )
        continue;
      const schema = fs.existsSync(path.join(at, "schema.json"))
        ? JSON.parse(fs.readFileSync(path.join(at, "schema.json"), "utf8"))
        : {};
      const defaults: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(
        (schema.properties ?? {}) as Record<string, { default?: unknown }>,
      ))
        if (v.default !== undefined) defaults[k] = v.default;
      kits.set(tag, {
        mod: await host.importModule(path.join(at, "component.ts")),
        cover: await host.importModule(path.join(at, "cover.ts")),
        defaults,
      });
    }
    return kits;
  })();

  function transition(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps,
      tag = String(P(n0).tag);
    const kit = transitionKit.get(tag);
    if (!kit)
      return w.missing.push({
        id: l.id,
        why: `component <${tag}> (its files are not in the project)`,
      });
    const { mod, cover } = kit;
    const W = Number(P(n0).w) || c.meta.width,
      H = Number(P(n0).h) || c.meta.height;
    const motion = motionCtx(c.tokens, theme);
    const ctx = (n: number) => ({
      ease: motion.ease,
      token: motion.token,
      width: W,
      height: H,
      duration: l.end - l.start,
      fps,
      frame: n - l.startFrame,
      theme,
    });
    // its props as the component reads them: the schema's defaults under its attributes, numbers as numbers
    const props = (n: number) => {
      const q = P(n);
      const out: Record<string, any> = {
        ...kit.defaults,
        ...(q.attrs as object),
      };
      for (const k in q) if (k.startsWith("attr:")) out[k.slice(5)] = q[k];
      for (const k in out)
        if (typeof kit.defaults[k] === "number" && typeof out[k] === "string")
          out[k] = Number(out[k]);
      return out;
    };
    const p = props(n0);
    const T = (n: number) => n / fps - l.start;
    const A = (name: string, f: Track, fallback?: number) =>
      attr(name, f, n0, n1, fps, t0, fallback);
    const role = (r: string) =>
      String(resolve(`{md.sys.color.${r}}`, c.tokens, theme) ?? "#000");
    const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
    const mix = (a: number, b: number, k: number) => a + (b - a) * k;
    const deg = (r: number) => (r * 180) / Math.PI;
    const shutter =
      cover.shutterOf(p.shutter, fps, p.progress ?? -1) > 0
        ? Number(p.shutter ?? 180) || 180
        : 0;
    const blurOf = shutter ? ` motionBlur={${num(shutter)}}` : "";
    // CSS brightness() multiplies display values; in linear light that is a gain of b^2.2, in stops
    const stops = (b: number) => 2.2 * Math.log2(Math.max(1e-6, b));
    const line = (d: number, s: string) => w.line(depth + d, s);
    line(0, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    if (tag === "wipe-panels") {
      const n = Math.round(clamp(p.panels || 3, 1, 4));
      const turn =
        ({ left: 180, right: 0, up: -90, down: 90 } as Record<string, number>)[
          p.direction
        ] ?? 0;
      const colours = cover.paletteOf(p.palette);
      const at = (nn: number, i: number) => {
        const q = props(nn),
          x = ctx(nn);
        const { cover: cv, reveal } = cover.phase(
          T(nn),
          x.duration,
          q.hold ?? 0.05,
          q.progress ?? -1,
        );
        if (reveal > 0)
          return (
            x.ease(cover.REVEAL, mod.staggered(reveal, n - 1 - i, n), 1) * 101
          );
        return (x.ease(cover.COVER, mod.staggered(cv, i, n), 1) - 1) * 101;
      };
      // the rig, 2.2 frames each way, turned so the bands travel along `direction`, slanted by `angle`; each band is
      // as big as the rig and slides across it by a share of its own width
      line(1, `<Group id="rig" rotate={${num(turn + (p.angle ?? 12))}}>`);
      for (let i = 0; i < n; i++) {
        const xs = A(
          "x",
          (nn) => (clamp(at(nn, i), -101, 101) / 100) * W * 2.2,
        );
        const shown = A(
          "opacity",
          (nn) => (Math.abs(at(nn, i)) >= 101 ? 0 : 1),
          1,
        );
        line(
          2,
          `<Rect id=${attr_(`band-${i}`)} ${some([xs, shown]).join(" ")} w={${num(W * 2.2)}} h={${num(H * 2.2)}} fill=${attr_(role(colours[(n - 1 - i) % colours.length]))}${blurOf} />`,
        );
      }
      line(1, "</Group>");
    } else if (tag === "tile-dissolve") {
      const px = (clamp(p.size || 120, 40, 360) * H) / 1080;
      const cols = Math.max(2, Math.round(W / px)),
        rows = Math.max(2, Math.round(H / px));
      const cw = W / cols,
        ch = H / rows;
      const delays: number[] = mod.tileDelays(
        cols,
        rows,
        clamp(p.x ?? 0.5),
        clamp(p.y ?? 0.5),
        p.order,
      );
      const [main, second] = cover
        .paletteOf(p.palette)
        .map((r: string) => roleColor(c, `var(--md-sys-color-${r})`));
      const own = 0.45;
      const sizes = new Map<number, number[]>();
      const S = (nn: number) => {
        let v = sizes.get(nn);
        if (v) return v;
        const q = props(nn),
          x = ctx(nn);
        const { cover: cv, reveal } = cover.phase(
          T(nn),
          x.duration,
          q.hold ?? 0.06,
          q.progress ?? -1,
        );
        v = delays.map((dl) => {
          const d = dl * (1 - own);
          return reveal > 0
            ? 1 - x.ease(cover.REVEAL, clamp((reveal - d) / own), 1)
            : x.ease(cover.COVER, clamp((cv - d) / own), 1);
        });
        sizes.set(nn, v);
        return v;
      };
      // a solid backing, shown only while every tile is full, so no hairline seams show at the cut
      const back = A(
        "opacity",
        (nn) => (Math.min(...S(nn)) >= 0.999 ? 1 : 0),
        1,
      );
      line(
        1,
        `<Rect id="back" w={${num(W)}} h={${num(H)}} fill=${attr_(mixRgba(main, main, 0))} ${back ?? ""} />`,
      );
      for (let r = 0; r < rows; r++)
        for (let col = 0; col < cols; col++) {
          const i = r * cols + col;
          const s = (nn: number) => S(nn)[i]!;
          // a little over full size once grown, so neighbours meet without a seam; round while small, square when full
          const look = some([
            A("scale", (nn) => s(nn) * mix(1, 1.08, s(nn)), 1),
            A(
              "radius",
              (nn) => (mix(50, 0, s(nn) ** 2) / 100) * Math.min(cw, ch),
              0,
            ),
            colorAttr(
              "fill",
              (nn) =>
                mixRgba(second, main, mix(55, 100, clamp(s(nn) / 0.8)) / 100),
              n0,
              n1,
              fps,
              t0,
            ),
          ]);
          line(
            1,
            `<Rect id=${attr_(`tile-${i}`)} x={${num((col + 0.5) * cw - W / 2)}} y={${num((r + 0.5) * ch - H / 2)}} w={${num(cw)}} h={${num(ch)}} ${look.join(" ")} />`,
          );
        }
    } else if (tag === "shape-reveal") {
      const colours = cover.paletteOf(p.palette);
      const cx = clamp(p.x ?? 0.5) * W,
        cy = clamp(p.y ?? 0.5) * H;
      const far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / 0.7;
      const pad = 0.2 * W;
      const open = cover.shutterOf(p.shutter, fps, p.progress ?? -1);
      // layer i's outline at time t: the cover growing or the hole opening, its growth 0 → 1 and its turn
      const pose = (t: number, i: 0 | 1, nn: number) => {
        const q = props(nn),
          x = ctx(nn);
        const { cover: cv, reveal } = cover.phase(
          t,
          x.duration,
          q.hold ?? 0.04,
          q.progress ?? -1,
        );
        const spin = ((q.spin ?? 90) * Math.PI) / 180;
        if (reveal <= 0) {
          const g = x.ease(cover.COVER, mod.layerPhase(cv, i, true), 1);
          return { hole: false, g, turn: spin * (g - 1) * (i ? -1 : 1) };
        }
        const g = x.ease(cover.REVEAL, mod.layerPhase(reveal, i, false), 1);
        return { hole: true, g, turn: -spin * g * (i ? -1 : 1) };
      };
      // a shape at radius 100 and the circle it rounds into, point for point (the shape's own 144 angles)
      const outline = (shape: string, k: number) =>
        mod.shapePath(shape, k, 0, 0, 100, 0);
      const morph = (shape: string, progress: string | null) =>
        `<Morph id="shape" ${progress ?? ""}><Path id="from" d=${attr_(outline(shape, 0))} /><Path id="to" d=${attr_(outline(shape, 1))} /></Morph>`;
      for (const i of [1, 0] as const) {
        const at = (nn: number) => pose(T(nn), i, nn);
        const blur = A("blur", (nn) => {
          if (!open) return 0;
          const now = at(nn),
            before = pose(T(nn) - open, i, nn);
          const moved =
            before.hole === now.hole
              ? Math.abs(now.g - before.g) * far +
                Math.abs(now.turn - before.turn) * far * 0.15
              : 0;
          // as the stage's round blur: σ is 0.3 of a third of the edge's move, at most 48 px
          return 0.3 * Math.min(moved * 0.35, 48);
        });
        const fill = str(role(colours[i]));
        const turnA = A("rotate", (nn) => deg(at(nn).turn));
        const sizeA = A("scale", (nn) => (far * at(nn).g) / 100, 1);
        line(1, `<Group id=${attr_(`layer-${i}`)} ${blur ?? ""}>`);
        // on the way in, the shape grows from the point, rounding toward a circle as it fills
        const coverShown = A(
          "opacity",
          (nn) => (!at(nn).hole && at(nn).g > 0 ? 1 : 0),
          1,
        );
        line(
          2,
          `<Group id="cover" x={${num(cx - W / 2)}} y={${num(cy - H / 2)}} ${some([turnA, sizeA, coverShown]).join(" ")}>`,
        );
        line(
          3,
          morph(
            p.shape,
            A("progress", (nn) => at(nn).g ** 2),
          ).replace('<Morph id="shape"', `<Morph id="shape" fill=${fill}`),
        );
        line(2, "</Group>");
        // on the way out, the frame with a hole in it, in the other shape, opening from the same point
        const holeShown = A(
          "opacity",
          (nn) => (at(nn).hole && at(nn).g < 1 ? 1 : 0),
          1,
        );
        line(2, `<Subtract id="hole" fill=${fill} ${holeShown ?? ""}>`);
        line(
          3,
          `<Rect id="frame" w={${num(W + 2 * pad)}} h={${num(H + 2 * pad)}} />`,
        );
        line(
          3,
          `<Group id="opening" x={${num(cx - W / 2)}} y={${num(cy - H / 2)}} ${some([turnA, sizeA]).join(" ")}>`,
        );
        line(
          4,
          morph(
            p.hole,
            A("progress", (nn) => at(nn).g),
          ),
        );
        line(3, "</Group>");
        line(2, "</Subtract>");
        line(1, "</Group>");
      }
    } else if (tag === "ink-reveal") {
      const n = Math.round(clamp(p.drops || 9, 3, 24));
      const drops: { x: number; y: number; at: number; size: number }[] =
        mod.dropsOf(n, Math.round(p.seed ?? 7));
      const [main] = cover.paletteOf(p.palette);
      const diag = Math.hypot(W, H);
      const radii = new Map<
        number,
        { ri: number[]; ro: number[]; full: boolean }
      >();
      const R = (nn: number) => {
        let v = radii.get(nn);
        if (v) return v;
        const q = props(nn),
          x = ctx(nn);
        const { cover: cv, reveal } = cover.phase(
          T(nn),
          x.duration,
          q.hold ?? 0.06,
          q.progress ?? -1,
        );
        v = { ri: [], ro: [], full: false };
        for (const d of drops) {
          const reach =
            Math.hypot(Math.max(d.x, 1 - d.x) * W, Math.max(d.y, 1 - d.y) * H) *
            1.08;
          const grow = (qq: number, e: unknown) =>
            x.ease(e, clamp((qq - d.at) / (1 - d.at)), 1);
          const ri = Math.min(
            reach,
            grow(cv, cover.COVER) * diag * 0.55 * d.size +
              (cv >= 1 ? reach : 0),
          );
          const ro = Math.min(
            reach,
            grow(reveal, cover.REVEAL) * diag * 0.55 * d.size +
              (reveal >= 1 ? reach : 0),
          );
          if (ri >= reach / 1.08) v.full = true;
          v.ri.push(Math.max(0, ri));
          v.ro.push(Math.max(0, ro));
        }
        radii.set(nn, v);
        return v;
      };
      // the drops joined (the stage's smooth union also bridges drops closer than ~96 px; here they only overlap),
      // less the new shot's blooms
      line(1, `<Subtract id="ink" fill=${attr_(role(main))}>`);
      line(2, '<Union id="drops">');
      line(
        3,
        `<Rect id="whole" ${some([A("w", (nn) => (R(nn).full ? W + 4 : 0)), A("h", (nn) => (R(nn).full ? H + 4 : 0))]).join(" ")} />`,
      );
      drops.forEach((d, i) => {
        const size = A("w", (nn) => 2 * R(nn).ri[i]!);
        line(
          3,
          `<Ellipse id=${attr_(`drop-${i}`)} x={${num(d.x * W - W / 2)}} y={${num(d.y * H - H / 2)}} ${size ?? ""} ${(size ?? "").replace(/^w=/, "h=")} />`,
        );
      });
      line(2, "</Union>");
      drops.forEach((d, i) => {
        const size = A("w", (nn) => 2 * R(nn).ro[i]!);
        line(
          2,
          `<Ellipse id=${attr_(`bloom-${i}`)} x={${num(d.x * W - W / 2)}} y={${num(d.y * H - H / 2)}} ${size ?? ""} ${(size ?? "").replace(/^w=/, "h=")} />`,
        );
      });
      line(1, "</Subtract>");
    } else if (tag === "light-sweep") {
      const SWEEP = { curve: "inOutCubic", dur: 1 };
      const angle = p.angle ?? 18;
      const state = (nn: number) => {
        const q = props(nn),
          x = ctx(nn);
        const ph = (t: number) =>
          cover.phase(t, x.duration, q.hold ?? 0.04, q.progress ?? -1);
        const centre = (t: number) => {
          const qq = ph(t);
          return (
            (x.ease(
              SWEEP,
              qq.reveal > 0 ? 0.5 + 0.5 * qq.reveal : 0.5 * qq.cover,
              1,
            ) -
              0.5) *
            W *
            2.2
          );
        };
        const { cover: cv, reveal } = ph(T(nn));
        const swell = reveal > 0 ? 1 - reveal : cv;
        const k = swell * swell;
        const near =
          cv >= 1 && reveal <= 0
            ? 1
            : reveal > 0
              ? Math.pow(1 - reveal, 6)
              : Math.pow(cv, 8);
        return {
          centre: centre(T(nn)),
          width: W * clamp(q.width ?? 0.35, 0.05, 1) * mix(0.5, 1.6, k),
          k,
          opacity: clamp(Math.min(cv * 4, (1 - reveal) * 4)),
          flash: clamp(q.flash ?? 1) * near,
        };
      };
      const S = new Map<number, ReturnType<typeof state>>();
      const st = (nn: number) =>
        S.get(nn) ?? (S.set(nn, state(nn)), S.get(nn)!);
      const band = some([
        A("x", (nn) => st(nn).centre),
        A("w", (nn) => st(nn).width),
      ]).join(" ");
      // under the band the picture brightens and softens, most at the cut: a backdrop filter, the band its region
      const on = (nn: number) => st(nn).k > 0.01;
      const grade = some([
        A("exposure", (nn) => (on(nn) ? stops(mix(1.1, 1.8, st(nn).k)) : 0), 0),
        A("saturation", (nn) => (on(nn) ? mix(1.1, 0.7, st(nn).k) : 1), 1),
        A("blur", (nn) => (on(nn) ? st(nn).k * 6 : 0), 0),
        A("opacity", (nn) => st(nn).opacity, 1),
      ]);
      line(1, `<Grade id="light" ${grade.join(" ")}>`);
      line(2, `<Group id="region" rotate={${num(angle)}}>`);
      line(3, `<Rect id="band" ${band} h={${num(2 * H)}} fill="#000" />`);
      line(2, "</Group>");
      line(1, "</Grade>");
      // light edged with a tint of the primary colour
      const tint = (r: string, a: number) => {
        const [cr, cg, cb] = roleColor(c, `var(--md-sys-color-${r})`);
        return `rgba(${cr}, ${cg}, ${cb}, ${a})`;
      };
      const core = `linear-gradient(90deg, rgba(0, 0, 0, 0), ${tint("primary", 0.22)} 30%, ${tint("surface-bright", 0.92)} 50%, ${tint("primary", 0.22)} 70%, rgba(0, 0, 0, 0))`;
      line(1, `<Group id="rig" rotate={${num(angle)}}>`);
      line(
        2,
        `<Rect id="core" ${band} h={${num(2 * H)}} fill=${attr_(core)} ${A("opacity", (nn) => st(nn).opacity, 1) ?? ""}${blurOf} />`,
      );
      line(1, "</Group>");
      // the flash: the whole frame washes to the lightest surface around the cut, fading fast either side
      const wash = A("opacity", (nn) => st(nn).flash, 1);
      if (wash !== "opacity={0}")
        line(
          1,
          `<Rect id="wash" w={${num(W)}} h={${num(H)}} fill=${attr_(role("surface-bright"))} ${wash ?? ""} />`,
        );
    } else if (tag === "whip-blur") {
      const strength = clamp(p.strength ?? 1, 0, 2);
      const vertical = p.direction === "up" || p.direction === "down";
      const sign = p.direction === "left" || p.direction === "up" ? -1 : 1;
      const k = (nn: number) => {
        const q = props(nn);
        return mod.whipAt(
          T(nn),
          ctx(nn).duration,
          q.hold ?? 0.03,
          q.progress ?? -1,
        ) as number;
      };
      // the whole frame blurred (round) and brightened, hardest at the cut: a backdrop filter over the frame
      const grade = some([
        A(
          "exposure",
          (nn) => (k(nn) > 0.01 ? stops(mix(1, 1.12, k(nn))) : 0),
          0,
        ),
        A(
          "blur",
          (nn) => (k(nn) > 0.01 ? k(nn) * strength * 28 * (H / 1080) : 0),
          0,
        ),
      ]);
      line(1, `<Grade id="smear" ${grade.join(" ")}>`);
      line(2, `<Rect id="frame" w={${num(W)}} h={${num(H)}} fill="#000" />`);
      line(1, "</Grade>");
      // streaks of the film's ink race across, carrying the direction of travel
      const n = Math.round(clamp(p.streaks ?? 10, 0, 30));
      const seed = Math.round(p.seed ?? 3);
      const ink = theme === "dark" ? "surface-bright" : "on-surface";
      const [ir, ig, ib] = roleColor(c, `var(--md-sys-color-${ink})`);
      const fill = `linear-gradient(${vertical ? 180 : 90}deg, rgba(0, 0, 0, 0), rgba(${ir}, ${ig}, ${ib}, ${theme === "dark" ? 0.7 : 0.35}), rgba(0, 0, 0, 0))`;
      const hash = cover.hash as (a: number, b?: number) => number;
      for (let i = 0; i < n; i++) {
        const lane = hash(seed + i, 1);
        const len = mix(0.25, 0.7, hash(seed + i, 2)) * (vertical ? H : W);
        const thick = mix(2, 14, hash(seed + i, 3) ** 2) * (H / 1080);
        const speed = mix(0.8, 1.4, hash(seed + i, 4));
        const span = (vertical ? H : W) + len;
        const pos = (nn: number) => {
          const q = props(nn);
          const { cover: cv, reveal } = cover.phase(
            T(nn),
            ctx(nn).duration,
            q.hold ?? 0.03,
            q.progress ?? -1,
          );
          const run = reveal > 0 ? 1 + reveal : cv;
          const along =
            (run / 2) * speed * span * 1.4 -
            len +
            (hash(seed + i, 5) - 0.5) * span * 0.4;
          return (
            (sign > 0 ? along : (vertical ? H : W) - along - len) +
            len / 2 -
            (vertical ? H : W) / 2
          );
        };
        const across =
          (vertical ? lane * W - W / 2 : lane * H - H / 2) + thick / 2;
        const opacity = A(
          "opacity",
          (nn) => k(nn) * strength * mix(0.35, 0.9, hash(seed + i, 6)),
          1,
        );
        const at = vertical
          ? some([`x={${num(across)}}`, A("y", pos)])
          : some([A("x", pos), `y={${num(across)}}`]);
        line(
          1,
          `<Rect id=${attr_(`streak-${i}`)} ${at.join(" ")} w={${num(vertical ? thick : len)}} h={${num(vertical ? len : thick)}} radius={${num(thick / 2)}} fill=${attr_(fill)} ${opacity ?? ""} />`,
        );
      }
    }
    line(0, "</Group>");
  }

  /** An <m3e-shape>: a morph between two of the library's shapes; where the pair changes, one morph for each stretch. */
  function m3eShape(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const a = (n: number, k: string) => {
      const p = P(n);
      return (
        p["attr:" + k] ?? (p.attrs as Record<string, unknown> | undefined)?.[k]
      );
    };
    const why = (s: string) => w.missing.push({ id: l.id, why: s });
    if (a(n0, "icon")) why("m3e-shape icon");
    const size = (n: number) => Number(a(n, "width") ?? P(n).w) || 0;
    const sizeH = (n: number) => Number(a(n, "height") ?? P(n).h) || 0;
    const pair = (n: number) =>
      `${a(n, "from") || "circle"}>${a(n, "to") || a(n, "from") || "circle"}`;
    // a stretch "ends" that turns from wide to tall is drawn as two runs, one each way
    const way = (n: number) =>
      a(n, "stretch") === "ends" && sizeH(n) > size(n) + 0.5 ? "|" : "";
    const run = (n: number) => pair(n) + way(n);
    // stretches of frames with one pair of shapes
    const runs: [number, number][] = [];
    for (let n = n0; n <= n1; n++) {
      if (!runs.length || run(n) !== run(runs[runs.length - 1]![0]))
        runs.push([n, n]);
      else runs[runs.length - 1]![1] = n;
    }
    const colour = (n: number) => {
      const v = a(n, "color");
      const s = String(resolve(v, c.tokens, theme) ?? v ?? "");
      const k = Math.max(0, Math.min(1, a(n, "fillOpacity") ?? 1));
      return k > 0 ? withAlpha(s, k) : null;
    };
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    for (const [r0, r1] of runs) {
      const [from, to] = pair(r0).split(">") as [string, string];
      const T = (n: number) => n / fps - t0;
      const windowed = runs.length > 1;
      const d = depth + 1 + (windowed ? 1 : 0);
      if (windowed)
        w.line(
          depth + 1,
          `<Group id=${attr_(`${from}-${to}@${r0}`)} start={${num(T(r0))}} duration={${num((r1 + 1 - r0) / fps)}} offset={${num(T(r0))}}>`,
        );
      const fill = colorAttr(
        "fill",
        (n) => colour(n) ?? "transparent",
        r0,
        r1,
        fps,
        t0,
      );
      const swAt = (n: number) => Math.max(0, Number(a(n, "strokeWidth")) || 0);
      let sw = 0;
      for (let n = r0; n <= r1; n++) sw = Math.max(sw, swAt(n));
      const stroke = sw
        ? colorAttr(
            "stroke",
            (n) =>
              String(
                resolve(
                  a(n, "strokeColor") || a(n, "color"),
                  c.tokens,
                  theme,
                ) ?? "",
              ),
            r0,
            r1,
            fps,
            t0,
          )
        : null;
      // an outline drawn along its length (draw, 0–1)
      const draw = sw
        ? attr(
            "trimEnd",
            (n) => Math.max(0, Math.min(1, a(n, "draw") ?? 1)),
            r0,
            r1,
            fps,
            t0,
            1,
          )
        : null;
      const progress = attr(
        "progress",
        (n) => Number(a(n, "morph")) || 0,
        r0,
        r1,
        fps,
        t0,
        0,
      );
      const turn = attr(
        "rotate",
        (n) => Number(a(n, "rotation")) || 0,
        r0,
        r1,
        fps,
        t0,
        0,
      );
      const A = w.import(tagOf(from), `${library}/${from}.tsx`),
        B = w.import(tagOf(to), `${library}/${to}.tsx`);
      const morph = (d: number, id: string, more: (string | null)[]) => {
        w.line(
          d,
          `<Morph id=${attr_(id)} ${[progress, turn, ...more].filter(Boolean).join(" ")}>`,
        );
        w.line(d + 1, `<${A} id="from" />`);
        w.line(d + 1, `<${B} id="to" />`);
        w.line(d, "</Morph>");
      };
      let square = true;
      for (let n = r0; n <= r1 && square; n++)
        square = Math.abs(size(n) - sizeH(n)) <= 0.5;
      // an outline sits inside the box, as the stage draws it: the shape smaller by half its stroke on every side
      const inW = (n: number) => Math.max(0, size(n) - swAt(n)),
        inH = (n: number) => Math.max(0, sizeH(n) - swAt(n));
      // the stroke's width in the shape's own space, where the scale `k` at frame n draws it
      const paint = (k: (n: number) => number) => [
        fill,
        stroke,
        stroke
          ? (attr(
              "strokeWidth",
              (n) => swAt(n) / Math.max(1e-6, k(n)),
              r0,
              r1,
              fps,
              t0,
            ) ?? "")
          : "",
        draw,
      ];
      if (square)
        morph(d, "shape", [
          attr("scale", (n) => inW(n) / 100, r0, r1, fps, t0, 1),
          ...paint((n) => inW(n) / 100),
        ]);
      else if (a(r0, "stretch") !== "ends") {
        // stretched as a whole: the turned outline scaled to w × h
        w.line(
          d,
          `<Group id="size" ${[attr("scaleX", (n) => inW(n) / 100, r0, r1, fps, t0, 1), attr("scaleY", (n) => inH(n) / 100, r0, r1, fps, t0, 1)].filter(Boolean).join(" ")}>`,
        );
        morph(
          d + 1,
          "shape",
          paint((n) => Math.sqrt((inW(n) * inH(n)) / 1e4)),
        );
        w.line(d, "</Group>");
      } else {
        // stretch "ends": the outline at the short side, its two halves pushed apart along the long side and the gap
        // between them filled by the outline's own cross-section there (a thin slice of it scaled up across the gap)
        const wide = !way(r0);
        const [along, across, sAlong] = wide
          ? ["x", "y", "scaleX"]
          : ["y", "x", "scaleY"];
        const [wa, ha] = wide ? ["w", "h"] : ["h", "w"];
        const r = attr(
          "scale",
          (n) => Math.min(inW(n), inH(n)) / 100,
          r0,
          r1,
          fps,
          t0,
          1,
        );
        const gap = (k: number) => (n: number) =>
          (k * Math.max(0, Math.abs(size(n) - sizeH(n)))) / 2;
        w.line(
          d,
          `<Union id="shape" ${paint(() => 1)
            .filter(Boolean)
            .join(" ")}>`,
        );
        for (const [id, k] of [
          ["a", -1],
          ["b", 1],
        ] as const) {
          w.line(
            d + 1,
            `<Intersect id=${attr_(id)} ${attr(along, gap(k), r0, r1, fps, t0, 0) ?? ""}>`,
          );
          morph(d + 2, "half", [r]);
          w.line(
            d + 2,
            `<Rect id="side" ${along}={${k * 1e4}} ${across}={0} ${wa}={2e4} ${ha}={2e4} />`,
          );
          w.line(d + 1, "</Intersect>");
        }
        w.line(d + 1, `<Intersect id="bridge">`);
        w.line(
          d + 2,
          `<Rect id="gap" ${attr(wa, (n) => 2 * gap(1)(n), r0, r1, fps, t0) ?? `${wa}={0}`} ${ha}={2e4} />`,
        );
        w.line(d + 2, `<Group id="slice" ${sAlong}={1000}>`);
        morph(d + 3, "middle", [r]);
        w.line(d + 2, "</Group>");
        w.line(d + 1, "</Intersect>");
        w.line(d, "</Union>");
      }
      if (windowed) w.line(depth + 1, "</Group>");
    }
    w.line(depth, "</Group>");
  }

  /**
   * An <m3e-loading-indicator> (packages/m3e/m3e-loading-indicator): one morph through its seven shapes in turn, each
   * morph landing on a spring while the whole turns; its progress and turn worked out here from `phase`, frame by frame.
   */
  const LOADER = [
    "soft-burst",
    "cookie-9",
    "pentagon",
    "pill",
    "sunny",
    "cookie-4",
    "oval",
  ];
  function loaderAt(phase: number) {
    const BEAT = 0.65,
      K = 200,
      Z = 0.6;
    const spring = (t: number) => {
      if (t <= 0) return 0;
      const w = Math.sqrt(K),
        wd = w * Math.sqrt(1 - Z * Z);
      return (
        1 -
        Math.exp(-Z * w * t) *
          (Math.cos(wd * t) + ((Z * w) / wd) * Math.sin(wd * t))
      );
    };
    const i = Math.floor(phase / BEAT);
    let pos = 0;
    for (let k = i; k >= 0; k--) {
      const s = phase - k * BEAT;
      if (s > 3) {
        pos += k + 1;
        break;
      }
      pos += spring(s);
    }
    // unwrapped: the component takes it modulo 360, which only matters for a picture, not for a key
    const turn = 140 * i + 50 * ((phase - i * BEAT) / BEAT) + 90 * (pos - i);
    return { pos, turn };
  }
  function loader(
    w: Writer,
    l: CompiledLayer,
    depth: number,
    place: string[],
    P: (n: number) => Record<string, any>,
    n0: number,
    n1: number,
    t0: number,
  ) {
    const c = w.c,
      fps = c.meta.fps;
    const a = (n: number, k: string) =>
      P(n)["attr:" + k] ??
      (P(n).attrs as Record<string, unknown> | undefined)?.[k];
    const shapes =
      ((a(n0, "shapes") as string[] | undefined)?.length ?? 0) >= 2
        ? (a(n0, "shapes") as string[])
        : LOADER;
    const phase = (n: number) => Math.max(0, Number(a(n, "phase")) || 0);
    let most = 0;
    for (let n = n0; n <= n1; n++)
      most = Math.max(most, loaderAt(phase(n)).pos);
    const size = Number(a(n0, "size") ?? P(n0).w) || 48;
    const contained = !!a(n0, "contained");
    const inner = contained ? size * 0.79 * 0.8 : size * 0.79;
    const colour = String(
      resolve(
        contained ? "{md.sys.color.on-primary-container}" : a(n0, "color"),
        c.tokens,
        theme,
      ) ??
        a(n0, "color") ??
        "#000",
    );
    w.line(depth, `<Group id=${attr_(l.id)} ${place.join(" ")}>`);
    if (contained)
      w.line(
        depth + 1,
        `<Ellipse id="container" w={${num(size)}} h={${num(size)}} fill=${attr_(String(resolve("{md.sys.color.primary-container}", c.tokens, theme)))} />`,
      );
    const progress = attr(
      "progress",
      (n) => loaderAt(phase(n)).pos,
      n0,
      n1,
      fps,
      t0,
      0,
    );
    const turn = attr(
      "rotate",
      (n) => loaderAt(phase(n)).turn,
      n0,
      n1,
      fps,
      t0,
      0,
    );
    w.line(
      depth + 1,
      `<Morph id="shape" scale={${num(inner / 100)}} ${[progress, turn].filter(Boolean).join(" ")} fill=${attr_(colour)}>`,
    );
    for (let k = 0; k <= Math.floor(most) + 1; k++) {
      const name = shapes[k % shapes.length]!;
      w.line(
        depth + 2,
        `<${w.import(tagOf(name), `${library}/${name}.tsx`)} id=${attr_(`s${k}`)} />`,
      );
    }
    w.line(depth + 1, "</Morph>");
    w.line(depth, "</Group>");
  }

  /** A CSS colour at `alpha` of its own opacity; null for one this cannot read. */
  function withAlpha(c: string, alpha: number): string | null {
    if (alpha >= 1) return c;
    const hex = /^#([0-9a-f]{3,8})$/i.exec(c)?.[1];
    if (hex) {
      const full = hex.length <= 4 ? [...hex].map((x) => x + x).join("") : hex;
      const [r, g, b] = [0, 2, 4].map((i) =>
        parseInt(full.slice(i, i + 2), 16),
      );
      const a0 = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
      return `rgba(${r}, ${g}, ${b}, ${+(a0 * alpha).toFixed(4)})`;
    }
    const rgb = /^rgba?\(([^)]*)\)$/i.exec(c)?.[1];
    if (rgb) {
      const [r, g, b, a0 = "1"] = rgb.split(/[\s,/]+/).filter(Boolean);
      return `rgba(${r}, ${g}, ${b}, ${+(Number(a0) * alpha).toFixed(4)})`;
    }
    return null;
  }

  const report: ({ composition: string } & Missing)[] = [];
  convert(composition, top);
  return { files, missing: report, bakes, written: [...written.keys()], theme };

  /** Values tuned in the Studio drawn in place of the element's own, here and in every composition inside: the value
   * stands at every time, so the prop's own motion goes. */
  function tuneIn(
    c: Compiled,
    over: Record<string, Record<string, unknown>>,
    seen = new Set<Compiled>(),
  ) {
    if (seen.has(c)) return;
    seen.add(c);
    for (const g of c.groups)
      for (const l of g.layers) {
        const o = over[l.id];
        if (!o) continue;
        l.props = { ...l.props, ...(o as CompiledLayer["props"]) };
        l.anim = l.anim.filter((s) => !(s.prop in o));
      }
    for (const n of Object.values(c.nested ?? {})) tuneIn(n, over, seen);
  }
}
