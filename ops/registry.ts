// The single source of every MOGA capability. Each operation is a name, a description, a JSON Schema
// for its input and a run function. The CLI, the MCP server and the HTTP API (which the Studio uses)
// are all generated from this list, so nothing exists in the UI that an agent cannot do.
// Every operation names the functional requirement it serves (`fr`, see design/axioms.json).
import { revert as revertCommit } from "./revert.ts";
import {
  filePath,
  forget as forgetMedia,
  idOf,
  mediaTable,
  moved,
  MEDIA_REF,
  pathOf,
  resolveMedia,
} from "./media-ids.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import {
  MG,
  applyPatch,
  Project,
  type PatchOp,
  type Target,
} from "./project.ts";
import { motionPresets } from "./motion-presets.ts";
import {
  contactSheet,
  lookSheet,
  PRESETS,
  type Progress,
  type Still,
} from "./render.ts";
import {
  check as lint,
  ci,
  keyFrames,
  layersAt,
  overStretch,
  proveGuard,
} from "./verify.ts";
import {
  codeRules,
  describeRules,
  fileOf as ruleFile,
  loadRule,
  runCodeRules,
} from "./code-rules.ts";
import { Library, applyTemplate, trackOf, type Example } from "./library.ts";
import {
  codebases,
  checkCodebaseName,
  cloneDir,
  cloneRepo,
  findCode,
  inside,
  isGitUrl,
  nameFor,
  repoName,
  splitCodeId,
  summarize,
  type Codebase,
} from "./codebases.ts";
import { asNote, notesOf, onFeedback, trackElements } from "./feedback.ts";
import {
  componentFiles,
  componentsDir,
  checkTag,
  readProjectComponents,
  scaffold as scaffoldComponent,
  componentPaths,
  writeComponent,
  SOURCES as COMPONENT_SOURCES,
} from "./components.ts";
import {
  checkSiteUrl,
  listSites,
  removeSite,
  saveSite,
  siteName,
  sitesDir,
  type SiteCapture,
} from "./sites.ts";
import {
  findMedia,
  listMedia,
  listReferences,
  mediaKind,
  probeReference,
  referenceFile,
  referenceFrame,
  type Reference,
} from "./references.ts";
import { spawn, spawnSync } from "node:child_process";
import {
  filed,
  folderPath,
  folders,
  forget,
  KINDS,
  makeFolder,
  moveTo,
  removeFolder,
  renamed,
  renameFolder,
  type Item,
} from "./organize.ts";
import {
  checkScores,
  dimensions,
  findPhrases,
  phrases,
  removeDimension,
  setDimension,
  setPhrase,
  usePhrases,
} from "./ratings.ts";
import { layerMoves, lintDoc, RULES } from "../core/lint.ts";
import {
  boundOf,
  listStyles,
  checkRule,
  writeRule,
  CODE_RULE_ID,
} from "./taste.ts";
import {
  casesOf,
  checkRules,
  DESIGN_FEATURES,
  distill,
  features,
  regressions,
  suggestFeatures,
  type Case,
} from "../core/taste-rules.ts";
import {
  compareSeries,
  imageFrames,
  measure,
  videoFrames,
  type Region,
} from "./compare.ts";
import type { Context } from "./context.ts";
import * as history from "./history.ts";
import { keepOf, reminder, trail } from "./trail.ts";
import * as review from "./review.ts";
import * as projects from "./projects.ts";
import * as exchange from "./exchange.ts";
import * as packages from "./packages.ts";
import * as bundles from "./bundles.ts";
import { readAny } from "./package-format.ts";
import * as hub from "./hub.ts";
import { systemFonts } from "./fonts.ts";
import * as tokens from "./tokens.ts";
import { Project as ProjectDir } from "./project.ts";
import { workingIn } from "../agent/chat.ts";
import { ENGINES } from "../agent/engines.ts";
import {
  PROVIDERS,
  hasKey,
  keyOf,
  listModelInfo,
  providerOf,
  readProviders,
  writeProviders,
} from "../agent/providers.ts";
import { PERIODS, usageReport } from "./usage.ts";
import { PRICES_AS_OF, prices, setPrice } from "./pricing.ts";
import { logBundle, queryLog } from "./log-store.ts";
import { analyticsStatus, EVENTS, setAnalytics, track } from "./analytics.ts";
import {
  apply as betaApply,
  betaStatus,
  invites as betaInvites,
  redeem as betaRedeem,
  signOut as betaSignOut,
  relatedTags as betaRelatedTags,
  tags as betaTags,
} from "./beta.ts";
import {
  logError,
  log,
  newCallId,
  scope as currentScope,
  withScope,
  type Entry,
} from "../core/log.ts";
import type { Compiled, Doc, Layer, LayerType, Note } from "../core/types.ts";
import { propType, propsGuide, unknownProp } from "../core/props.ts";
import { TRANSITIONS } from "../core/types.ts";
import type { UIMessageChunk } from "ai";
import { collectText, type Where } from "../core/i18n.ts";
import { matching } from "./search-index.ts";
import { textScore } from "./search-text.ts";
import * as refs from "./refs.ts";
import { relPath } from "./rel.ts";
import { runScript } from "./script.ts";
import { ffmpeg } from "./ffmpeg.ts";
import {
  describedLine,
  describedRef,
  describedWords,
  descriptionOf,
  readDescriptions,
  writeDescription,
} from "./descriptions.ts";

/** What search finds. */
const SEARCH_KINDS = [
  "composition",
  "asset",
  "reference",
  "media",
  "example",
  "template",
  "phrase",
  "rule",
  "commit",
] as const;
/** Kinds search lists through the operation that already lists them (its filter is that operation's own input), and
 * indexed kinds that one lists when a filter asks for more than words: examples by verdict or score, missing references. */
const LISTS: Record<
  string,
  { op: (i: In) => string; fixed?: In; rows?: (r: any) => unknown[] }
> = {
  token: { op: () => "list_tokens" },
  preset: { op: () => "list_motion" },
  component: { op: () => "list_components" },
  package: {
    op: (i) => (i.filter?.outdated ? "hub_outdated" : "list_packages"),
  },
  skill: { op: () => "list_skills" },
  project: { op: () => "list_projects" },
  codebase: { op: () => "list_codebases" },
  code: {
    op: () => "browse",
    fixed: { kind: ["code"], deep: true },
    rows: (r) => r.items,
  },
  site: { op: () => "list_sites" },
  style: { op: () => "list_styles" },
  note: { op: () => "list_notes" },
  feature: { op: () => "list_features", rows: (r) => r.features },
  dimension: { op: () => "list_dimensions" },
  plugin: { op: () => "list_plugins" },
  computer_file: { op: () => "find_media" },
  hub_package: { op: () => "hub_search" },
  example: { op: () => "list_examples" },
  feedback: { op: () => "list_examples" },
  reference: {
    op: (i) => (i.filter?.missing ? "missing_references" : "list_references"),
  },
  phrase: { op: () => "list_phrases" },
};
/** Every kind search takes: what its index holds and what it lists through LISTS. */
const ALL_SEARCH_KINDS = [
  ...new Set([...SEARCH_KINDS, "feedback", ...Object.keys(LISTS)]),
];

// Inputs are checked against each operation's JSON Schema before run() sees them.
export type In = Record<string, any>;
/** An element id, or a list of ids that move as one (a card and its label). */
type Unit = string | string[];
const UNIT = {
  anyOf: [
    { type: "string" },
    { type: "array", items: { type: "string" }, minItems: 1 },
  ],
};
/** One object, or a list of them. */
const oneOrMany = (o: Record<string, unknown>) => ({
  anyOf: [o, { type: "array", items: o }],
});
export type Operation = {
  name: string;
  fr: string;
  description: string;
  input: {
    type: "object";
    required?: string[];
    properties: Record<string, unknown>;
  };
  positional?: string[];
  image?: boolean;
  mutates?: boolean;
  /** A change that runs long and changes the project through other operations (an agent's turn): it does not hold the
   * project's lock (history.exclusive), or those operations would wait for it. */
  unlocked?: boolean;
  /** Changes something outside the project's history: files it writes (out/, another folder), the MOGA home, the Studio, a
   * job, or a service. With mutates, it decides whether MCP calls the operation read-only. */
  writes?: boolean;
  /** Deletes or takes down something (MCP destructiveHint). */
  destructive?: boolean;
  /** Calling it again with the same input changes nothing more (MCP idempotentHint; read-only operations always are). */
  idempotent?: boolean;
  /** Reaches a service on the internet (MCP openWorldHint): MOGA Hub, a website, a Git remote. */
  openWorld?: boolean;
  /** Writes the history itself (restore and snapshot are not wrapped in a commit of their own). */
  keepsHistory?: boolean;
  /** The slow part of a change that needs nothing of the project's but to read it (a download, a page opened, a clone, a
   * proof run): done before the change takes the project's lock, so other changes (a person's drag in the Studio, the
   * agent of another conversation) do not wait for it. What it returns is `run`'s third argument; `run` then only
   * writes, under the lock. */
  prepare?: (ctx: Context, i: In) => Promise<unknown>;
  run: (ctx: Context, i: In, prepared?: any) => unknown;
  validate?: ValidateFunction;
};

// every good and bad case in the project, measured
// Every judged case: review notes with a verdict, and the library's marks on a composition (one store for judgements).
// A mark becomes a note-shaped case: its element, or its only circled element; with none it is judged on what is on screen.
/** The linked videos (absolute paths) a composition's video layers use. */
const clipsOf = (dir: string, d: Doc) =>
  MG.docLayers(resolveMedia(dir, d))
    .map((x) => x.layer)
    .filter((l) => l.type === "video" && path.isAbsolute(String(l.props?.src)))
    .map((l) => path.resolve(String(l.props!.src)));
/** How a layer names a file: "media:<id>", or its path while it is not on disk. */
const mediaRef = (dir: string, p: string) => {
  const id = idOf(dir, p);
  return id ? `media:${id}` : p;
};
/** Whether two files hold the same bytes, read a megabyte at a time. */
/** One kind of search, listed by the operation that lists it: words go to its own query when it has one, else every
 * word must match somewhere in an item; filter is checked against that operation's input. */
async function listKind(ctx: Context, kind: string, i: In): Promise<unknown[]> {
  const l = LISTS[kind]!;
  const name = l.op(i);
  const op = OPS[name]!;
  const props = ((op.input as { properties?: Record<string, unknown> })
    .properties ?? {}) as Record<string, unknown>;
  const filter: In = { ...i.filter };
  if (name === "hub_outdated") delete filter.outdated;
  if (name === "missing_references") delete filter.missing;
  const unknown = Object.keys(filter).filter((k) => !(k in props));
  if (unknown.length)
    throw new Error(
      `search kind ${kind}: filter takes ${
        Object.keys(props)
          .filter((k) => !["q", "query", "words", "composition"].includes(k))
          .join(", ") || "nothing"
      }, not ${unknown.join(", ")}`,
    );
  const q = String(i.q ?? "").trim();
  const asks = ["q", "query", "words"].find((k) => k in props);
  const input: In = {
    ...l.fixed,
    ...filter,
    ...(i.composition && "composition" in props
      ? { composition: i.composition }
      : {}),
    ...(q && asks ? { [asks]: q } : {}),
  };
  const r = await registry.run(name, input, ctx);
  let rows = (
    l.rows
      ? l.rows(r)
      : Array.isArray(r)
        ? r
        : (Object.values(r as object).find(Array.isArray) ?? [r])
  ) as Record<string, unknown>[];
  // a component or preset someone described is found by those words too
  if (kind === "component" || kind === "preset") {
    const all = readDescriptions(ctx.project);
    rows = rows.map((row) => {
      const ref = `${kind}:${String(row.tag ?? row.name ?? "")}`;
      return all[ref]
        ? {
            ...row,
            described: describedLine(descriptionOf(ctx.project, ref, all)),
          }
        : row;
    });
  }
  if (q && !asks) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    rows = rows.filter((row) => {
      const text = JSON.stringify(row);
      return words.every((w) => textScore(text, w) > 0);
    });
  }
  const tagged = i.tag
    ? rows.filter(
        (row) =>
          Array.isArray(row.tags) &&
          row.tags.some(
            (t) => String(t).toLowerCase() === String(i.tag).toLowerCase(),
          ),
      )
    : rows;
  const limited = q || i.limit ? tagged.slice(0, i.limit ?? 20) : tagged;
  return limited.map((row) => ({
    ...row,
    kind,
    ...(row.kind !== undefined && row.kind !== kind && row.type === undefined
      ? { type: row.kind }
      : {}),
  }));
}

/** Where a box sits in a frame of width × height: its center and four corners, the ninth of the frame it is in (place:
 * top-left … center … bottom-right) and its distance to each edge, so moving it "to the top right" is arithmetic. */
export function geometry(
  b: { x: number; y: number; w: number; h: number },
  width: number,
  height: number,
) {
  const cx = Math.round(b.x + b.w / 2);
  const cy = Math.round(b.y + b.h / 2);
  const col =
    cx < width / 3 ? "left" : cx > (2 * width) / 3 ? "right" : "center";
  const row =
    cy < height / 3 ? "top" : cy > (2 * height) / 3 ? "bottom" : "middle";
  const place =
    row === "middle" ? col : col === "center" ? row : `${row}-${col}`;
  return {
    center: [cx, cy],
    corners: {
      tl: [b.x, b.y],
      tr: [b.x + b.w, b.y],
      bl: [b.x, b.y + b.h],
      br: [b.x + b.w, b.y + b.h],
    },
    place,
    margin: {
      left: b.x,
      right: width - b.x - b.w,
      top: b.y,
      bottom: height - b.y - b.h,
    },
  };
}
/** An element as elements_at answers it, with where its box sits (and, over a stretch, where it went). */
function withPlace(e: Record<string, any>, width: number, height: number) {
  const to = e.boxTo ? geometry(e.boxTo, width, height) : undefined;
  return {
    ...e,
    ...(e.box ? geometry(e.box, width, height) : {}),
    ...(to ? { placeTo: to.place, centerTo: to.center } : {}),
  };
}

function sameBytes(a: string, b: string) {
  if (fs.statSync(a).size !== fs.statSync(b).size) return false;
  const [fa, fb] = [fs.openSync(a, "r"), fs.openSync(b, "r")];
  try {
    const [x, y] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)];
    for (let at = 0; ; ) {
      const n = fs.readSync(fa, x, 0, x.length, at);
      if (n === 0) return true;
      if (
        fs.readSync(fb, y, 0, n, at) !== n ||
        !x.subarray(0, n).equals(y.subarray(0, n))
      )
        return false;
      at += n;
    }
  } finally {
    fs.closeSync(fa);
    fs.closeSync(fb);
  }
}
function allCases(ctx: Context): Case[] {
  // the cases are what was said at an element with a verdict: comments, findings and good/bad marks alike
  return ctx.project
    .list("compositions")
    .flatMap((n) =>
      casesOf(
        ctx.project.compiled({ composition: n }),
        n,
        notesOf(ctx.project, n),
      ),
    );
}

/** Video encoders want even sides. */
function evenSides(i: { width?: number; height?: number }) {
  for (const v of [i.width, i.height])
    if (v !== undefined && v % 2)
      throw new Error(`a side of ${v} px: sizes must be even (1920, 1080)`);
}
/** A size from a named format (and an orientation that turns it), else width × height as given, else the fallback. */
function formatSize(
  i: { format?: string; orientation?: string; width?: number; height?: number },
  fallback: { width: number; height: number },
) {
  const f = i.format ? MG.FORMATS[i.format] : undefined;
  if (i.format && !f)
    throw new Error(
      `unknown format "${i.format}" (${Object.keys(MG.FORMATS).join(", ")})`,
    );
  let width = i.width ?? f?.width ?? fallback.width,
    height = i.height ?? f?.height ?? fallback.height;
  if (
    (i.orientation === "portrait" && width > height) ||
    (i.orientation === "landscape" && height > width)
  )
    [width, height] = [height, width];
  return { width, height };
}
const S = {
  side: {
    type: "integer",
    minimum: 16,
    maximum: 7680,
    description: "Pixels; even",
  },
  format: {
    type: "string",
    enum: Object.keys(MG.FORMATS),
    description:
      "A named size: " +
      Object.entries(MG.FORMATS)
        .map(([k, f]) => `${k} = ${f.label}`)
        .join("; ") +
      ". width / height given too win.",
  },
  orientation: {
    type: "string",
    enum: ["landscape", "portrait"],
    description:
      "Turn the size so it is wider (landscape) or taller (portrait)",
  },
  fps: {
    type: "number",
    minimum: 1,
    maximum: 120,
    description:
      "Frames per second, any from 1 to 120 (24, 25, 30, 50, 60 are common; 23.976 and 29.97 too)",
  },
  name: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$" },
  composition: {
    type: "string",
    description: "Composition name (file in compositions/ without .json)",
  },
  asset: {
    type: "string",
    description: "Asset name (file in assets/ without .json)",
  },
  reference: {
    type: "string",
    description:
      "A reference video: its path in the project, e.g. media/ref.mov (search kind reference)",
  },
  scores: {
    type: "object",
    additionalProperties: { type: "integer", minimum: 1, maximum: 5 },
    description:
      'Scores from 1 to 5 on the dimensions the library defines (search kind dimension), e.g. { "可读性": 2, "节奏": 4 }',
  },
  phrases: {
    type: "array",
    items: { type: "string" },
    description:
      "Reusable feedback: phrase ids or texts (search kind phrase). An existing text is linked, not copied; a new one becomes a phrase. Their tags are added.",
  },
  theme: { type: "string", enum: ["light", "dark"] },
  t: { type: "number", minimum: 0, description: "Time in seconds" },
  time: {
    type: ["number", "string"],
    minimum: 0,
    pattern: "^\\s*\\d+(\\.\\d+)?\\s*[fbs]?\\s*$",
    description:
      'Seconds (2.5), frames ("75f") or beats ("4b", needs meta.bpm). Snapped to a whole frame.',
  },
  element: {
    type: "string",
    description: "An element or nested composition id: limit to its time",
  },
  lang: {
    type: "string",
    pattern: "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$",
    description:
      "Language to show (e.g. en). Default: the source language the documents are written in; others come from locales/<lang>.json",
  },
  background: {
    type: "boolean",
    default: false,
    description:
      "Return a job at once and render in the background (MCP and HTTP only); follow it with jobs, stop it with cancel",
  },
};
const ENGINE = {
  enum: ["api", "claude", "codex", "deepseek"],
  description:
    "api: a model service on your own key (provider; the one set up with set_provider without it); claude: Claude Code on its login (a Claude subscription, or an API key); codex: Codex on its login (ChatGPT, or an API key); deepseek: DeepSeek on OpenCode Go",
};
const MODEL = {
  type: "string",
  description:
    "The model to answer with from here on, an id list_agent_models gives (the engine's default without it)",
};
const PROVIDER = {
  type: "string",
  description:
    "The api engine: the model service to answer with (one with a key; list_agent_models); the one set_provider made active without it",
};
// The command line waits for every render: its process ends with the command.
const background = (ctx: Context, i: In) =>
  !!i.background && ctx.surface !== undefined && ctx.surface !== "cli";
/** An operation result the HTTP surface sends as an AI SDK UI message stream instead of JSON. */
export class UIStream {
  readonly stream: ReadableStream<UIMessageChunk>;
  constructor(stream: ReadableStream<UIMessageChunk>) {
    this.stream = stream;
  }
}
const target = (i: In): Target => ({
  ...(i.asset ? { asset: i.asset } : { composition: i.composition }),
  ...(i.lang ? { lang: i.lang } : {}),
});
const langSuffix = (i: In) => (i.lang ? "-" + i.lang : "");
const needTarget = (i: In) => {
  if (!i.asset === !i.composition)
    throw new Error("give exactly one of composition or asset");
};
const rel = (ctx: Context, f: string) => relPath(ctx.project.dir, f);
/** A stretch of the history: from..to, or one commit (from its parent to it). */
const stretch = (ctx: Context, i: In): { from: string; to: string } => {
  if (i.commit && !i.from) {
    const c = history.get(ctx.project, i.commit);
    if (!c.parent)
      throw new Error(
        `commit ${c.id} is where the history starts: nothing before it to compare`,
      );
    return { from: c.parent, to: c.id };
  }
  if (!i.from) throw new Error("give from (and to), or commit");
  return { from: i.from, to: i.to ?? "now" };
};
const range = (ctx: Context, i: In) =>
  MG.frameRange(ctx.project.compiled(target(i)), {
    element: i.element,
    from: i.from,
    to: i.to,
  });
const toFrame = (ctx: Context, i: In, t: number | string) => {
  const c = ctx.project.compiled(target(i));
  return Math.min(
    c.frames - 1,
    Math.round(MG.toFrames(t, c.meta.fps, c.meta.bpm)),
  );
};

const GRIDS = ["1x1", "2x1", "2x2", "3x2", "3x3"];
/** n frames spread over from..to (both ends in), or its middle for one. */
const spread = (from: number, to: number, n: number) =>
  n === 1
    ? [Math.round((from + to) / 2)]
    : [
        ...new Set(
          Array.from({ length: n }, (_, k) =>
            Math.round(from + ((to - from) * k) / (n - 1)),
          ),
        ),
      ];
/** look: what is asked for as one image (lookSheet), and the frames in it. */
async function look(
  ctx: Context,
  i: In,
): Promise<{ file: string; frames: { t: number; frame: number }[] }> {
  const [cols, rows] = String(i.grid ?? "2x2")
    .split("x")
    .map(Number);
  const n = cols * rows;
  const one = i.t !== undefined;
  const e = i.example ? new Library(ctx.project).example(i.example) : undefined;
  // a file under media/: a video is looked at as a reference is, a picture as it is
  const media =
    i.media === undefined
      ? undefined
      : filePath(ctx.project.dir, String(i.media));
  if (media && !fs.existsSync(path.join(ctx.project.dir, media)))
    throw new Error(`no media file "${media}" (search kind media)`);
  const ref: string | undefined =
    (i.reference && filePath(ctx.project.dir, String(i.reference))) ??
    (media && mediaKind(media) === "video" ? media : undefined) ??
    e?.reference;
  let files: Still[];
  let name: string;
  if (media && !ref) {
    if (mediaKind(media) !== "image")
      throw new Error(
        `look shows pictures and videos; "${media}" is ${mediaKind(media) ?? "neither"}`,
      );
    name = path.basename(media);
    const file = path.join(ctx.outDir, "tmp", "look", `${name}.png`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const r = spawnSync(ffmpeg(), [
      "-y",
      "-v",
      "error",
      "-i",
      path.join(ctx.project.dir, media),
      "-frames:v",
      "1",
      file,
    ]);
    if (r.status) throw new Error(r.stderr.toString());
    files = [{ frame: 0, t: 0, file }];
  } else if (ref) {
    // a reference: its own seconds (or frames), at t, across from/to, or across all of it
    const r = probeReference(ctx.project.dir, ref);
    const sec = (v: number | string) => MG.toFrames(v, r.fps) / r.fps;
    const region = e?.region;
    const at = one
      ? [sec(i.t)]
      : i.from !== undefined ||
          i.to !== undefined ||
          e?.from !== undefined ||
          e?.t !== undefined
        ? (() => {
            const a =
              i.from !== undefined ? sec(i.from) : (e?.from ?? e?.t ?? 0);
            const b =
              i.to !== undefined ? sec(i.to) : (e?.to ?? e?.t ?? r.duration);
            return a === b
              ? [a]
              : spread(a * r.fps, Math.min(b, r.duration) * r.fps - 1, n).map(
                  (f) => f / r.fps,
                );
          })()
        : spread(0, r.duration * r.fps - 1, n).map((f) => f / r.fps);
    name = path.basename(ref);
    files = at.map((t) => {
      const file = path.join(
        ctx.outDir,
        "tmp",
        "look",
        `${name}-${t.toFixed(3)}.png`,
      );
      referenceFrame(ctx.project.dir, ref, t, file, { region });
      return { frame: Math.round(t * r.fps), t, file };
    });
  } else if (i.component) {
    const p = (await OPS.preview_component.run(ctx, {
      tag: i.component,
      frames: one ? 1 : n,
      theme: i.theme ?? "light",
    })) as {
      frames: { frame: number; t: number; file: string }[];
    };
    name = i.component;
    files = p.frames.map((f) => ({
      ...f,
      file: path.resolve(ctx.project.dir, f.file),
    }));
  } else {
    // a composition or an asset, or the one an example judged
    const tg: In = {
      ...i,
      composition: i.composition ?? e?.composition,
      asset: i.asset ?? e?.asset,
    };
    if (e && !one && i.from === undefined && i.to === undefined) {
      if (e.t !== undefined) tg.t = e.t;
      else if (e.from !== undefined)
        Object.assign(tg, { from: e.from, to: e.to ?? e.from });
    }
    needTarget(tg);
    const rg = range(ctx, tg);
    const frames =
      tg.t !== undefined
        ? [toFrame(ctx, tg, tg.t)]
        : spread(rg.fromFrame, rg.toFrame - 1, n);
    name = (tg.asset || tg.composition) + langSuffix(i);
    files = await ctx.renderer.stills(target(tg), frames, {
      theme: i.theme,
      outDir: path.join(ctx.outDir, "tmp", "look", name),
    });
  }
  const span =
    files.length === 1
      ? `f${files[0].frame}`
      : `f${files[0].frame}-${files.at(-1)!.frame}-${cols}x${rows}`;
  const out = path.join(
    ctx.outDir,
    "tmp",
    "look",
    `${name}-${span}${i.theme ? "-" + i.theme : ""}.jpg`,
  );
  const file = lookSheet(files, out, {
    cols,
    rows,
    maxEdge: i.max_edge ?? 1280,
  });
  return {
    file: rel(ctx, file),
    frames: files.map((f) => ({ t: +f.t.toFixed(3), frame: f.frame })),
  };
}

/** Bytes under a file or folder. */
const sizeOf = (f: string): number => {
  const st = fs.statSync(f);
  return st.isDirectory()
    ? fs.readdirSync(f).reduce((n, x) => n + sizeOf(path.join(f, x)), 0)
    : st.size;
};
/** What was made from a composition or asset under out/: renders, previews and sheets. Removed with it. */
function dropMade(ctx: Context, name: string) {
  const made: string[] = [];
  const mine = (f: string) =>
    f === name || f.startsWith(name + "-") || f.startsWith(name + ".");
  for (const d of [ctx.outDir, path.join(ctx.outDir, "preview")])
    if (fs.existsSync(d))
      for (const f of fs.readdirSync(d))
        if (mine(f)) {
          fs.rmSync(path.join(d, f), { recursive: true, force: true });
          made.push(rel(ctx, path.join(d, f)));
        }
  return made.length ? { removed: made } : {};
}
/** Marks on something deleted: kept (they list as gone, with their clip and snapshot) or deleted with their files. */
function dropMarks(
  ctx: Context,
  on: (e: Example) => boolean,
  what: "keep" | "delete" = "keep",
) {
  const lib = new Library(ctx.project);
  const ids = lib
    .examples()
    .filter(on)
    .map((e) => e.id);
  if (what === "delete")
    for (const id of ids) {
      lib.remove(id);
      forget(ctx.project, { kind: "example", name: id });
    }
  return ids.length
    ? { [what === "delete" ? "examples_deleted" : "examples_kept"]: ids }
    : {};
}

// ---- a mark on a stretch keeps the stretch as a clip: rendered after the mark is saved, so marking stays instant
const clipping = new Set<Promise<void>>();
/** Resolves when every clip being kept has been written (tests, and a CLI run that should not exit early). */
export const clipsSettled = () =>
  Promise.allSettled(clipping).then(() => undefined);

/** The seconds a mark covers on its own clock, or undefined for a single frame. */
async function stretchOf(
  ctx: Context,
  e: Example,
): Promise<{ from: number; to: number } | undefined> {
  const real = (from?: number, to?: number) =>
    from !== undefined && to !== undefined && to > from
      ? { from, to }
      : undefined;
  if (e.scope === "reference" || e.scope === "range") return real(e.from, e.to);
  if (e.scope === "frame") return undefined;
  if (e.scope === "asset" && !e.composition) {
    const c = ctx.project.compiled({ asset: e.asset! });
    return { from: 0, to: c.frames / c.meta.fps };
  }
  if (e.from !== undefined) return real(e.from, e.to);
  const tl = (await registry.run(
    "timeline",
    { composition: e.composition },
    ctx,
  )) as {
    duration: number;
    compositions: { id: string; start: number; end: number }[];
    tracks: {
      track: string;
      parts: { in: string; element: string; start: number; end: number }[];
    }[];
  };
  if (e.scope === "composition") return { from: 0, to: tl.duration };
  // a nested composition judged whole: its window
  const sc =
    e.scope === "layer"
      ? tl.compositions.find((x) => x.id === e.layer)
      : undefined;
  if (sc) return real(sc.start, sc.end);
  const parts = tl.tracks
    .filter((t) => (e.scope === "track" ? t.track === e.track : true))
    .flatMap((t) => t.parts)
    .filter((p) => (e.scope === "layer" ? p.element === e.layer : true));
  return parts.length
    ? real(
        Math.min(...parts.map((p) => p.start)),
        Math.max(...parts.map((p) => p.end)),
      )
    : undefined;
}

/**
 * Marked resolved: the last kept change it had is its fix (the attempt says so, and its message is the resolution, unless
 * one was written). A mark with no kept change archives nothing.
 */
function fixOf(e: Example): Partial<Example> {
  const a = e.attempts?.findLast((x) => x.outcome === "accepted");
  if (!a) return {};
  for (const x of e.attempts!) delete x.fixed;
  a.fixed = true;
  return e.resolution ? {} : { resolution: a.message };
}

/** What a verdict did to the feedback the change answered, for the result. */
const feedbackOf = (fb: {
  answered: string[];
  reopened: string[];
  waiting: string[];
}) => ({
  ...(fb.answered.length ? { answered: fb.answered } : {}),
  ...(fb.reopened.length ? { reopened: fb.reopened } : {}),
  ...(fb.waiting.length ? { waiting: fb.waiting } : {}),
});

/** The heights a kept clip can have, and the default: short clips at 720p are light enough to keep with every case. */
export const CLIP_HEIGHTS = [480, 720, 1080] as const;
const clipHeight = (ctx: Context) => ctx.project.config.clipHeight ?? 720;
/** The render scale that makes a target's clip the project's clip height (its shorter side, so a vertical video too). */
function clipScale(ctx: Context, tg: Target) {
  const m = ctx.project.compiled(tg).meta;
  return Math.min(1, clipHeight(ctx) / Math.min(m.width, m.height));
}
/** Renders a stretch of a composition (or asset) as a short MP4 at the clip height, with a strip of frames if asked. */
async function renderClip(
  ctx: Context,
  tg: Target,
  at: { from: number; to: number },
  name: string,
  strip = 0,
) {
  const rg = MG.frameRange(ctx.project.compiled(tg), {
    from: at.from,
    to: at.to,
  });
  return ctx.renderer.run(
    ctx.renderer.previewE(tg, {
      range: rg,
      scale: clipScale(ctx, tg),
      strip,
      video: true,
      outDir: path.join(ctx.outDir, "tmp", "clips"),
      name,
    }),
  );
}

/** Keeps how a fix looked: the stretch its elements are in, as the files hold them now (the change just kept). */
function keepFixClip(
  ctx: Context,
  id: string,
  span: { composition: string; from: number; to: number },
) {
  const job = (async () => {
    const lib = new Library(ctx.project);
    const n = lib.example(id).attempts?.length ?? 0;
    if (!n) return;
    const r = await renderClip(
      ctx,
      { composition: span.composition },
      span,
      `${id}-fix${n}`,
    );
    if (!r.video) return;
    const clip = lib.fixClipPath(id, n);
    fs.mkdirSync(path.dirname(clip), { recursive: true });
    fs.copyFileSync(r.video, clip);
    let now: Example;
    try {
      now = lib.example(id);
    } catch {
      return fs.rmSync(clip, { force: true });
    }
    const a = now.attempts?.[n - 1];
    if (!a || a.outcome !== "accepted") return fs.rmSync(clip, { force: true });
    a.clip = rel(ctx, clip);
    lib.save(now);
    ctx.onChange?.({ op: "review_change", input: { id, clip: true } });
  })().catch((err) =>
    console.error(
      `keeping the fix clip of ${id} failed: ${err instanceof Error ? err.message : err}`,
    ),
  );
  clipping.add(job);
  void job.finally(() => clipping.delete(job));
}

/** Renders (or cuts, for a reference) the mark's stretch and keeps it next to the example; no-op for a single frame. */
function keepClip(ctx: Context, e: Example) {
  const job = (async () => {
    const at = await stretchOf(ctx, e);
    if (!at) return;
    const lib = new Library(ctx.project);
    const clip = lib.clipPath(e.id);
    fs.mkdirSync(path.dirname(clip), { recursive: true });
    let strip: string | undefined;
    if (e.scope === "reference") {
      const p = spawnSync(ffmpeg(), [
        "-v",
        "error",
        "-y",
        "-ss",
        String(at.from),
        "-to",
        String(at.to),
        "-i",
        referenceFile(ctx.project.dir, e.reference!),
        "-vf",
        `scale=-2:${clipHeight(ctx)}`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-an",
        clip,
      ]);
      if (p.status || !fs.existsSync(clip))
        throw new Error("ffmpeg: " + p.stderr.toString().trim());
    } else {
      const tg: Target = e.composition
        ? { composition: e.composition }
        : { asset: e.asset! };
      const r = await renderClip(ctx, tg, at, e.id, 6);
      if (!r.video) return;
      fs.copyFileSync(r.video, clip);
      if (r.strip) fs.copyFileSync(r.strip, (strip = lib.stripPath(e.id)));
    }
    // the example may have changed meanwhile (scored, guarded): add to what is there now, if it is still there
    let now: Example;
    try {
      now = lib.example(e.id);
    } catch {
      for (const f of [clip, strip]) if (f) fs.rmSync(f, { force: true });
      return;
    }
    lib.save({
      ...now,
      clip: rel(ctx, clip),
      ...(strip ? { strip: rel(ctx, strip) } : {}),
    });
    ctx.onChange?.({ op: "mark_example", input: { id: e.id, clip: true } });
  })().catch((err) =>
    console.error(
      `keeping the clip of ${e.id} failed: ${err instanceof Error ? err.message : err}`,
    ),
  );
  clipping.add(job);
  void job.finally(() => clipping.delete(job));
}

// Each element by id, with the props and keyframed props it has.
function propsById(
  d: Doc,
): Map<string, { l: Layer; group: boolean; keys: Set<string> }> {
  const out = new Map<
    string,
    { l: Layer; group: boolean; keys: Set<string> }
  >();
  const walk = (ls: Layer[]) => {
    for (const l of ls) {
      const group = MG.isGroup(l);
      out.set(l.id, {
        l,
        group,
        keys: new Set([
          ...Object.keys(l.props ?? {}),
          ...(l.anim ?? []).flatMap((g) => (g.prop ? [g.prop] : [])),
        ]),
      });
      if (group) walk(l.elements!);
    }
  };
  walk(d.elements ?? []);
  return out;
}

// A prop an element's type does not have is ignored when it paints, so an edit that adds one fails instead, naming the
// prop the type has for it. Props an element had before the edit are left alone.
function newPropsCheck(ctx: Context, was: Doc, next: Doc): void {
  const before = propsById(was);
  const assets = ctx.project.assets() as Record<string, { type?: LayerType }>;
  let schemas: ReturnType<Project["components"]> | undefined;
  const bad: string[] = [];
  for (const [id, { l, group, keys }] of propsById(next)) {
    const old = before.get(id)?.keys;
    const added = [...keys].filter((k) => !old?.has(k));
    const oldAttrs = Object.keys(
      (before.get(id)?.l.props?.attrs as object) ?? {},
    );
    const addedAttrs = Object.keys((l.props?.attrs as object) ?? {}).filter(
      (k) => !oldAttrs.includes(k),
    );
    const audio =
      (l.type ?? (l.use ? assets[l.use]?.type : undefined)) === "audio";
    // a sound's level is keyframed (its volume curve); its other props are read once, so a keyframe there would not be heard
    if (audio)
      for (const g of l.anim ?? [])
        if (
          g.prop &&
          g.prop !== "volume" &&
          !before.get(id)?.l.anim?.some((h) => h.prop === g.prop)
        )
          bad.push(
            `${id}: of a sound's props only volume is keyframed (not ${g.prop}): key volume for its curve, or fadeIn and fadeOut (seconds)`,
          );
    if (!added.length && !addedAttrs.length) continue;
    const t = propType(
      l.type ?? (l.use ? assets[l.use]?.type : undefined),
      group,
    );
    const tag = t === "component" ? String(l.props?.tag ?? "") : "";
    const attrs = tag
      ? Object.keys(
          ((schemas ??= ctx.project.components())[tag]?.properties as object) ??
            {},
        )
      : undefined;
    const known = attrs?.length ? attrs : undefined;
    for (const k of added) {
      const why = unknownProp(t, k, known);
      if (why) bad.push(`${id}: ${why}`);
    }
    if (known)
      for (const k of addedAttrs)
        if (!known.includes(k))
          bad.push(
            `${id}: component ${tag} has no attr "${k}": its attrs are ${known.join(", ")}`,
          );
  }
  if (bad.length) throw new Error(bad.join("\n"));
}

// A name stands for its element wherever an id goes, so it names one element: no other has it as its name or its id.
function namesCheck(d: Doc, ids: string[]): void {
  const taken = new Map<string, string>();
  const walk = (ls: Layer[]) => {
    for (const l of ls) {
      if (l.name !== undefined) {
        const n = l.name;
        if (typeof n !== "string" || !n.trim())
          throw new Error(`${l.id}: a name is a non-empty string`);
        const other =
          taken.get(n) ?? (ids.includes(n) && n !== l.id ? n : undefined);
        if (other !== undefined) {
          let k = 2;
          while (taken.has(`${n} ${k}`) || ids.includes(`${n} ${k}`)) k++;
          throw new Error(
            `${l.id}: the name "${n}" is taken by ${other}: names are unique in a composition, e.g. "${n} ${k}"`,
          );
        }
        taken.set(n, l.id);
      }
      if (MG.isGroup(l)) walk(l.elements!);
    }
  };
  walk(d.elements ?? []);
}

function mutateComposition(
  ctx: Context,
  name: string,
  fn: (d: Doc) => Doc | void,
  create = false,
): Doc {
  const have = ctx.project.list("compositions");
  // only put_composition makes a new one: an edit to a name that is not a composition would write into a new, empty
  // document nobody sees (a nested composition is an element of its composition, not a composition of its own)
  if (!have.includes(name) && !create) {
    const inside = have.find((n) =>
      MG.elementIds(ctx.project.get("compositions", n) as Doc).includes(name),
    );
    throw new Error(
      inside
        ? `"${name}" is an element of composition "${inside}", not a composition: change it there (its elements are reached by id, or by its JSON Patch path from get_composition ${inside} --element ${name})`
        : `no composition "${name}": there are ${have.join(", ")} (put_composition makes a new one)`,
    );
  }
  const draft: Doc = have.includes(name)
    ? structuredClone(ctx.project.get("compositions", name))
    : { version: MG.DOC_VERSION, elements: [] };
  const was = MG.migrate(structuredClone(draft));
  const next = MG.migrate(fn(draft) || draft);
  next.version = MG.DOC_VERSION;
  newPropsCheck(ctx, was, next);
  // element ids name an element anywhere in the composition, so two may not share one
  const ids = MG.elementIds(next);
  const twice = ids.find((x, k) => ids.indexOf(x) !== k);
  if (twice !== undefined)
    throw new Error(
      `two elements have the id "${twice}": element ids are unique in a composition`,
    );
  namesCheck(next, ids);
  // throws on a broken doc, or one that nests itself (through the compositions it nests)
  MG.compile(
    ctx.project.withPrecomps(
      { ...next, assets: ctx.project.assets() },
      ctx.project.assets(),
      undefined,
      name,
    ),
    ctx.project.tokens(),
  );
  return ctx.project.put("compositions", name, next);
}
/**
 * Where each note sits now: an anchored note follows its element (its offset into it), is lost when the element is gone,
 * and is stale when what it is about changed after it was said (changed: how many fields).
 */
function placeNotes(
  ctx: Context,
  composition: string,
  c: ReturnType<Project["compiled"]>,
  notes: Note[],
) {
  const file = `compositions/${composition}.json`;
  const since = new Map<string, string[]>();
  const changedSince = (v: string) => {
    if (!since.has(v))
      try {
        since.set(
          v,
          history
            .diff(ctx.project, v, undefined, file)
            .files.flatMap((f) =>
              f.changes
                .map((x) => x.path)
                .filter((p) => !p.startsWith("/notes")),
            ),
        );
      } catch {
        since.set(v, []);
      }
    return since.get(v)!;
  };
  return notes.map((n) => {
    if (!n.anchor) return n;
    // about an element: on its clock; else on the clock of the composition it was said in ("" the top one)
    const id = n.layer ?? n.anchor.in;
    if (id === undefined) return n;
    // (a version 1 scene that is now the composition itself has no nested composition of its own: the top one's clock)
    const whole =
      id === "" || id === "main" || (!n.layer && !MG.groupOf(c, id));
    const s = whole ? c.groups[0] : (MG.groupOf(c, id) ?? MG.layerOf(c, id));
    const at = whole ? { key: "" } : MG.findElement(c.doc, id);
    if (!s || !at) return { ...n, lost: true };
    const t = +Math.min(s.start + n.anchor.offset, s.end).toFixed(3);
    const to =
      n.to !== undefined
        ? +Math.min(t + (n.to - n.t), s.end).toFixed(3)
        : undefined;
    const under = at.key;
    // moving it in the cut is not a change to what the note is about
    const moved = new Set([`${under}/start`, `${under}/end`]);
    // counted from the last fix made for it: the fix itself is the answer, not a sign the note is out of date
    const from =
      [...(n.thread || [])].reverse().find((r) => r.commit)?.commit ??
      n.anchor.version;
    const changed = changedSince(from).filter(
      (p) =>
        (!under || p === under || p.startsWith(under + "/")) && !moved.has(p),
    ).length;
    return {
      ...n,
      t,
      ...(to !== undefined ? { to } : {}),
      ...(changed ? { changed } : {}),
    };
  });
}
function onNote(
  ctx: Context,
  composition: string,
  id: string,
  fn: (n: Example) => void,
): Note {
  ctx.project.get("compositions", composition); // a composition that is not there says so
  return onFeedback(ctx.project, composition, id, fn);
}
/** What remove deletes, by kind: the operation that does it and the field it names the thing in. */
const REMOVE = {
  composition: ["delete_composition", "name"],
  asset: ["delete_asset", "name"],
  reference: ["delete_reference", "path"],
  codebase: ["unlink_codebase", "name"],
  site: ["delete_site", "name"],
  folder: ["remove_folder", "folder"],
  example: ["remove_example", "id"],
  rule: ["delete_lint_rule", "id"],
} as const;
/** A layer's motion presets as set_motion takes them: a list, or null for its asset's. */
const MOTION_LIST = {
  type: ["array", "null"],
  items: {
    type: "object",
    required: ["use"],
    properties: { use: { type: "string" }, at: S.time, by: { type: "number" } },
    additionalProperties: false,
  },
};
/** An element of a document by its id (unique in a composition), to edit in place. */
const elementOf = (doc: Doc, id: string): Layer => {
  const f = MG.findElement(doc, id);
  if (!f)
    throw new Error(
      `element "${id}" not found (elements: ${MG.elementIds(doc).slice(0, 30).join(", ")})`,
    );
  return f.el;
};
/** The list a new element goes into: a nested composition's (into), or the composition's own. */
const listOf = (doc: Doc, into?: string): Layer[] => {
  if (!into) return (doc.elements ??= []);
  const g = elementOf(doc, into);
  if (!MG.isGroup(g))
    throw new Error(`"${into}" is not a composition nested in this one`);
  return g.elements!;
};

/** Features of the elements of a compiled composition: one element, every element of a nested composition, or all. */
function measuredOf(
  c: Compiled,
  element?: string,
): {
  in: string;
  element: string;
  features: Record<string, number | string>;
}[] {
  const g = element !== undefined ? MG.groupOf(c, element) : undefined;
  if (element && !g && !MG.layerOf(c, element))
    throw new Error(`element "${element}" not found`);
  return c.groups
    .filter((x) => !g || x === g)
    .flatMap((x) =>
      x.layers
        .filter((l) => g || !element || l.id === element)
        .map((l) => ({ in: x.id, element: l.id, features: features(c, x, l) })),
    );
}

export const OPERATIONS: Operation[] = [
  // ------------------------------------------------------------------ read
  {
    name: "info",
    fr: "FR1",
    description:
      "Project summary: name, compositions with their duration, assets, token count. A quick first look at a project; search lists every item in it.",
    input: { type: "object", properties: {} },
    run: (ctx) => ({
      id: projects.idOf(ctx.project.dir),
      name: ctx.project.name,
      dir: ctx.project.dir,
      compositions: ctx.project.list("compositions").map((n) => {
        const c = ctx.project.compiled({ composition: n });
        return {
          name: n,
          title: c.meta.title || n,
          duration: MG.duration(c),
          elements: MG.layersOf(c).length,
          nested: c.groups.length - 1,
          width: c.meta.width,
          height: c.meta.height,
          fps: c.meta.fps,
          nests: MG.nestedNames(c.doc),
          openNotes: notesOf(ctx.project, n).filter(
            (x) => x.status !== "resolved" && !(x as { mark?: boolean }).mark,
          ).length,
        };
      }),
      assets: ctx.project.list("assets"),
      langs: ctx.project.langs(),
      tokens: Object.keys(MG.flattenTokens(ctx.project.tokens())).length,
    }),
  },
  {
    name: "list_assets",
    fr: "FR1",
    description:
      "List reusable assets with their type, description, which compositions use them, and the examples judged on them (good: proven to work, reuse these first; bad: failures not to repeat).",
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const uses: Record<string, Set<string>> = {};
      // which asset each layer of each composition shows, to credit examples judged on a layer to its asset
      const assetOf = new Map<string, string>();
      for (const n of ctx.project.list("compositions"))
        for (const { layer: l } of MG.docLayers(
          ctx.project.get("compositions", n),
        ))
          if (l.use) {
            (uses[l.use] = uses[l.use] || new Set()).add(n);
            assetOf.set(`${n}/${l.id}`, l.use);
          }
      const judged: Record<string, { good: string[]; bad: string[] }> = {};
      for (const e of new Library(ctx.project).examples()) {
        const names = new Set<string>();
        if (e.asset) names.add(e.asset);
        if (e.track) names.add(e.track);
        for (const l of [e.layer, ...(e.layers ?? [])]) {
          const a = l && e.composition && assetOf.get(`${e.composition}/${l}`);
          if (a) names.add(a);
        }
        for (const a of names)
          if (e.verdict)
            (judged[a] = judged[a] || { good: [], bad: [] })[e.verdict].push(
              e.id,
            );
      }
      return Object.entries(ctx.project.assets()).map(([name, a]) => ({
        name,
        type: a.type || null,
        description: a.description || "",
        usedBy: [...(uses[name] || [])],
        good: judged[name]?.good ?? [],
        bad: judged[name]?.bad ?? [],
      }));
    },
  },
  {
    name: "get_asset",
    fr: "FR1",
    description:
      "Read one asset definition in full (description, type, props, anim, motion), as put_asset writes it. search kind asset lists the names and where each is used.",
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: { ...S.name, description: "Asset name (search kind asset)" },
      },
    },
    positional: ["name"],
    run: (ctx, i) => ctx.project.get("assets", i.name),
  },
  {
    name: "list_compositions",
    fr: "FR1",
    description:
      "List compositions with title, duration, size (width × height, fps), the compositions each nests, and open review notes.",
    input: { type: "object", properties: {} },
    run: async (ctx) =>
      ((await OPS.info.run(ctx, {})) as { compositions: unknown[] })
        .compositions,
  },
  {
    name: "get_composition",
    fr: "FR1",
    description:
      "Read one composition document (its elements, the compositions nested in it, keyframes), or only one element of it (with its JSON Patch path).",
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: { ...S.name, description: "Composition name" },
        element: {
          type: "string",
          description: "Only this element (or nested composition)",
        },
      },
    },
    positional: ["name"],
    run: (ctx, i) => {
      const doc = ctx.project.get("compositions", i.name);
      const id = i.element;
      if (!id) return doc;
      const f = MG.findElement(doc, id);
      if (!f)
        throw new Error(
          `no element "${id}" in ${i.name} (elements: ${MG.elementIds(doc).slice(0, 30).join(", ")})`,
        );
      return { path: f.path, element: f.el };
    },
  },
  {
    name: "list_fonts",
    fr: "FR1",
    description:
      "List the font families installed on this machine, for a text layer's font (props.font takes a family name as well as sans, serif, mono or flex). A system font draws here, in the Studio and in renders made on this machine; another machine without it falls back to sans.",
    input: { type: "object", properties: {} },
    run: async () => ({
      bundled: ["sans", "serif", "mono", "flex"],
      system: await systemFonts(),
    }),
  },
  {
    name: "list_tokens",
    fr: "FR1",
    description:
      "List design tokens (DTCG: the M3 Expressive set plus MOGA video additions and the project's own) with resolved light/dark values for a colour scheme (meta.seed / meta.variant). own: the project sets it (put_token); uses: how many places in the compositions, assets and templates name it. Springs include their settle time in seconds.",
    input: {
      type: "object",
      properties: {
        type: {
          type: "string",
          description: "Filter by $type, e.g. color, spring, dimension",
        },
        seed: {
          type: "string",
          description:
            "Colour seed, e.g. classic-blue, mist-purple, forest-green, warm-amber (default classic-blue)",
        },
        variant: {
          type: "string",
          description:
            "Scheme variant: tonal-spot, vibrant, expressive, fidelity (default tonal-spot)",
        },
        composition: {
          type: "string",
          description:
            "The scheme of this composition (its meta.seed, meta.variant and the taste's): value is then the colour in its theme (meta.theme)",
        },
      },
    },
    positional: ["type"],
    run: (ctx, i) => {
      const meta = i.composition
        ? ctx.project.stageDoc(i.composition).meta
        : undefined;
      const scheme = {
        seed: i.seed ?? meta?.seed,
        variant: i.variant ?? meta?.variant,
      };
      const dark = meta?.theme === "dark";
      const tree = ctx.project.tokens();
      const ownTree = tokens.readOwn(ctx.project);
      const uses = tokens.useCounts(ctx.project);
      const kit = MG.flattenTokens(ctx.project.kitTokens(), scheme);
      return Object.entries(MG.flattenTokens(tree, scheme))
        .filter(([, v]) => !i.type || v.type === i.type)
        .map(([k, v]) => {
          const parts = k.split(".");
          const description = tokens.at(tree, parts)?.$description;
          const name = (
            tokens.at(tree, parts)?.$extensions as
              | { name?: unknown }
              | undefined
          )?.name;
          return {
            ref: `{${k}}`,
            type: v.type,
            value: dark && v.dark !== undefined ? v.dark : v.value,
            dark: v.dark,
            ...(dark && v.dark !== undefined ? { light: v.value } : {}),
            own: !!tokens.at(ownTree, parts),
            // the project's value of one of the kit's: deleting it goes back to the kit's
            ...(tokens.at(ownTree, parts) && k in kit ? { kit: true } : {}),
            uses: uses.get(`{${k}}`) ?? 0,
            ...(typeof description === "string" ? { description } : {}),
            ...(typeof name === "string" ? { name } : {}),
            ...(v.type === "spring"
              ? {
                  settle: MG.settleTime(v.value.stiffness, v.value.damping),
                  feel: MG.springFeel(v.value.stiffness, v.value.damping),
                }
              : {}),
          };
        });
    },
  },
  {
    name: "put_token",
    fr: "FR1",
    description:
      "Make a design token of the project's own, or change one: brand.red, size.title, space.gutter, font.display. Compositions use it as {brand.red}, and changing its value changes every place that uses it. Setting a kit token (md.sys.color.primary) makes the project's value win over the kit's. A colour can have its dark-theme value too. name gives it a name people read (the id stays what layers use). A known token can be renamed without its value. A new token needs its type; a known one keeps it. Each change is a step of the history, so undo takes it back.",
    mutates: true,
    input: {
      type: "object",
      required: ["ref"],
      properties: {
        ref: {
          type: "string",
          description:
            "Its name as used, {brand.red}: words of letters, digits, - and _ joined by dots",
        },
        type: {
          enum: tokens.TOKEN_TYPES,
          description:
            "For a new token: color, dimension (a size or spacing in px), number, fontFamily, duration (ms), spring, cubicBezier",
        },
        value: {
          description:
            'The value: #d93025, 96, "Inter", 300, { stiffness, damping }, [x1, y1, x2, y2]; another token\'s ref to follow it',
        },
        dark: { description: "A colour's value in the dark theme" },
        description: {
          type: "string",
          description: "A line on what it is for",
        },
        name: {
          type: "string",
          description:
            'Its name as people call it, shown in place of the id (品牌红, Brand red), as a Figma variable has; "" takes it away',
        },
      },
    },
    positional: ["ref", "value"],
    run: (ctx, i) => {
      const known = MG.flattenTokens(ctx.project.tokens())[
        tokens.pathOf(i.ref).join(".")
      ];
      const ref = tokens.putToken(
        ctx.project,
        i as Parameters<typeof tokens.putToken>[1],
        known as { type: string } | undefined,
      );
      return {
        token: ref,
        uses: tokens.usesOf(ctx.project, ref).reduce((s, u) => s + u.count, 0),
      };
    },
  },
  {
    name: "delete_token",
    destructive: true,
    fr: "FR1",
    description:
      "Delete one of the project's own tokens. One still in use needs replace, the token to put in every place instead (the compositions, assets and templates are rewritten). A kit token cannot be deleted; deleting the project's value of one goes back to the kit's, and the places using it keep it.",
    mutates: true,
    input: {
      type: "object",
      required: ["ref"],
      properties: {
        ref: { type: "string", description: "The token, {brand.red}" },
        replace: {
          type: "string",
          description: "The token to use in its place, {brand.blue}",
        },
      },
    },
    positional: ["ref", "replace"],
    run: (ctx, i) => {
      const before = MG.flattenTokens(ctx.project.tokens());
      const inKit =
        tokens.pathOf(i.ref).join(".") in
        MG.flattenTokens(ctx.project.kitTokens());
      const out = tokens.deleteToken(
        ctx.project,
        i.ref,
        i.replace,
        (r) => tokens.pathOf(r).join(".") in before && r !== i.ref,
        inKit,
      );
      if (!inKit)
        forget(ctx.project, {
          kind: "token",
          name: tokens.pathOf(i.ref).join("."),
        });
      return out;
    },
  },
  {
    name: "import_tokens",
    fr: "FR1",
    description:
      "Copy tokens of another project's own into this project's own, as files are copied (project: its id, from search kind project; refs: which, default all of them). The copies are this project's: changing one never changes the other. One here already with the same value is shared. One here with another value is a conflict: without conflicts nothing is copied and they are listed (ref, mine, theirs); conflicts replace puts theirs in place of this project's, copy keeps both, theirs under a free name ({brand.red-2}).",
    mutates: true,
    input: {
      type: "object",
      required: ["project"],
      properties: {
        project: { type: "string", pattern: "^p[0-9a-f]{10}$" },
        refs: {
          type: "array",
          items: { type: "string" },
          description:
            "The tokens to copy, {brand.red}; default: all of its own",
        },
        conflicts: { enum: ["replace", "copy"] },
      },
    },
    positional: ["project"],
    run: (ctx, i) =>
      tokens.importTokens(
        ctx.project,
        new ProjectDir(projects.projectById(i.project).dir),
        { refs: i.refs, conflicts: i.conflicts },
      ),
  },
  {
    name: "list_components",
    fr: "FR1",
    description:
      'List the components a "component" element can use (props.tag): the project\'s own (components/<tag>/), M3 Expressive\'s (m3e-button, m3e-shape…) among them once imported as packages, with their animatable props. Give a tag for its full prop schema (and a project component\'s source and files); set props through attrs{} or "attr:<prop>" and keyframe "attr:<prop>". A project component that does not load is listed with its error.',
    input: {
      type: "object",
      properties: { tag: { type: "string", description: "e.g. m3e-button" } },
    },
    positional: ["tag"],
    run: (ctx, i) => {
      const all = ctx.project.components();
      const { problems } = readProjectComponents(ctx.project.dir);
      if (i.tag) {
        const broken = problems.find((p) => p.tag === i.tag);
        if (broken) throw new Error(broken.error);
        if (!all[i.tag]) throw new Error(`unknown component "${i.tag}"`);
        const f = componentFiles(ctx.project.dir, i.tag);
        const pkg = packages
          .packageStatus(ctx.project)
          .find((x) => x.tag === i.tag);
        return {
          tag: i.tag,
          ...all[i.tag],
          source: "project",
          ...(pkg
            ? {
                package: {
                  name: pkg.name,
                  version: pkg.version,
                  modified: pkg.modified,
                },
              }
            : {}),
          files: componentPaths(ctx.project.dir, i.tag),
          code: fs.readFileSync(f.source!, "utf8"),
        };
      }
      const pkgs = new Map(
        packages
          .packageStatus(ctx.project)
          .map((x) => [
            x.tag,
            { name: x.name, version: x.version, modified: x.modified },
          ]),
      );
      return [
        ...Object.entries(all).map(([tag, s]) => ({
          tag,
          source: "project",
          ...(pkgs.has(tag) ? { package: pkgs.get(tag) } : {}),
          title: s.title,
          description: s.description,
          animatable: Object.entries(s.properties)
            .filter(([, p]) => p["x-m3e-animatable"])
            .map(([k]) => k),
        })),
        ...problems.map((p) => ({
          tag: p.tag,
          source: "project",
          error: p.error,
        })),
      ];
    },
  },
  {
    name: "new_component",
    fr: "FR1",
    description:
      'Start a project component (components/<tag>/): a custom element the project owns, used like a kit component by a "component" element (props.tag). Writes a working component.js (default export: a class extending HTMLElement with renderAt(t, props, ctx), drawn once per frame, deterministically) and its schema.json (props as JSON Schema; x-m3e-animatable marks numbers that can be keyframed as "attr:<prop>", x-m3e-text words to translate). Edit both with put_component (in TypeScript or JSX if you like), then look at it with preview_component.',
    mutates: true,
    input: {
      type: "object",
      required: ["tag"],
      properties: {
        tag: {
          type: "string",
          description:
            "Custom element name: lowercase, with a hyphen, e.g. price-ticker",
        },
        description: { type: "string" },
      },
    },
    positional: ["tag"],
    run: (ctx, i) => {
      const f = componentFiles(ctx.project.dir, i.tag);
      if (fs.existsSync(f.dir))
        throw new Error(
          `component "${i.tag}" exists already (put_component changes it)`,
        );
      const { code, schema } = scaffoldComponent(i.tag, i.description);
      const { $id: _id, ...plain } = schema;
      writeComponent(ctx.project.dir, i.tag, {
        name: "component.js",
        code,
        schema: plain,
      });
      return {
        tag: i.tag,
        files: componentPaths(ctx.project.dir, i.tag),
        props: schema.properties,
        code,
      };
    },
  },
  {
    name: "put_component",
    idempotent: true,
    fr: "FR1",
    description:
      "Create or replace a project component's source and/or props schema (components/<tag>/component.<file>, schema.json). code: an ES module whose default export is the element class, in JavaScript, TypeScript or JSX (file: component.js, .ts, .tsx, .jsx; default: the one there, else .js). Anything but a plain component.js is bundled into one module by MOGA (esbuild): it may import its own files in the folder and packages from the project's node_modules; JSX makes real DOM elements (SVG inside <svg>) unless the file asks for React (/** @jsxRuntime automatic */ /** @jsxImportSource react */). MOGA defines the tag and calls renderAt(t, props, ctx) every frame with t in seconds from the element's start, props typed and filled from the schema's defaults (colour tokens resolved for the theme), ctx { fps, frame, width, height, theme, seed, colors }. Draw only from t and props (no timers, Date or Math.random), so any frame renders the same in any order. schema: { title, description, properties }. Both are checked first, and the source must build: a failure leaves the component as it was. Look at it with preview_component.",
    mutates: true,
    input: {
      type: "object",
      required: ["tag"],
      properties: {
        tag: { type: "string" },
        code: { type: "string", description: "The whole source file" },
        file: {
          enum: [...COMPONENT_SOURCES],
          description:
            "Which source file code is (its language); a different one replaces the one there",
        },
        schema: {
          type: "object",
          description:
            "{ title, description, properties: { <prop>: { type, default, description, enum?, minimum?, maximum?, x-m3e-animatable?, x-m3e-text? } } }",
        },
      },
    },
    positional: ["tag"],
    run: (ctx, i) => {
      writeComponent(ctx.project.dir, i.tag, {
        name: i.file,
        code: i.code,
        schema: i.schema,
      });
      const used = ctx.project
        .list("compositions")
        .filter((n) =>
          JSON.stringify(ctx.project.get("compositions", n)).includes(
            `"${i.tag}"`,
          ),
        )
        .concat(
          Object.entries(ctx.project.assets()).flatMap(([n, a]) =>
            JSON.stringify(a).includes(`"${i.tag}"`) ? [`asset:${n}`] : [],
          ),
        );
      return {
        tag: i.tag,
        files: componentPaths(ctx.project.dir, i.tag),
        usedBy: used,
      };
    },
  },
  {
    name: "preview_component",
    fr: "FR4",
    description:
      'Look at a component on its own before putting it in a composition: frames over `dur` seconds as a contact sheet, in light and dark (or one theme), with props set (attrs) and keyframes on its animatable props (anim: [{ prop: "attr:<prop>", at, dur, from, to, ease? }]; by default every animatable number of a project component runs from its minimum to its maximum, else 0 to 1). Returns the sheets, each frame and any script error the component threw (fix those first).',
    input: {
      type: "object",
      required: ["tag"],
      properties: {
        tag: { type: "string" },
        attrs: {
          type: "object",
          description: "Props, as an element sets them",
        },
        anim: {
          type: "array",
          items: { type: "object" },
          description: "Keyframes, as an element's anim[]",
        },
        dur: { type: "number", exclusiveMinimum: 0, maximum: 30, default: 2 },
        frames: { type: "integer", minimum: 1, maximum: 12, default: 6 },
        w: { type: "number", minimum: 16, maximum: 1800, default: 480 },
        h: { type: "number", minimum: 16, maximum: 1000, default: 480 },
        theme: { enum: ["light", "dark", "both"], default: "both" },
      },
    },
    positional: ["tag"],
    image: true,
    run: async (ctx, i) => {
      const schema = ctx.project.components()[i.tag];
      if (!schema) {
        const broken = readProjectComponents(ctx.project.dir).problems.find(
          (p) => p.tag === i.tag,
        );
        throw new Error(
          broken?.error ??
            `unknown component "${i.tag}" (search kind component)`,
        );
      }
      const dur = i.dur ?? 2;
      const anim =
        i.anim ??
        (schema["x-moga-source"] === "project"
          ? Object.entries(schema.properties)
              .filter(
                ([k, p]) => p["x-m3e-animatable"] && i.attrs?.[k] === undefined,
              )
              .map(([k, p]) => ({
                prop: `attr:${k}`,
                at: 0,
                dur: dur * 0.8,
                from: p.minimum ?? 0,
                to:
                  p.maximum ??
                  (typeof p.default === "number" &&
                  p.default !== (p.minimum ?? 0)
                    ? p.default
                    : 1),
                ease: { curve: "outCubic", dur: dur * 0.8 },
              }))
          : []);
      const doc = {
        version: 2,
        meta: {
          title: i.tag,
          width: 1280,
          height: 720,
          fps: 30,
          background: "{md.sys.color.surface}",
          duration: dur,
        },
        elements: [
          {
            id: i.tag,
            type: "component",
            props: {
              tag: i.tag,
              x: 640,
              y: 360,
              w: i.w ?? 480,
              h: i.h ?? 480,
              attrs: i.attrs ?? {},
            },
            anim,
          },
        ],
      } as Doc;
      const lint = lintDoc(MG.compile(doc, ctx.project.tokens()), {
        components: ctx.project.components(),
      }).filter((x) => x.rule.startsWith("component/"));
      if (lint.length) throw new Error(lint.map((x) => x.message).join("; "));
      const n = i.frames ?? 6;
      const frames = Array.from({ length: n }, (_, k) =>
        Math.round(((dur * 30 - 1) * k) / Math.max(1, n - 1)),
      );
      const themes =
        i.theme === "light" || i.theme === "dark"
          ? [i.theme]
          : (["light", "dark"] as const);
      const out = path.join(ctx.outDir, "components", i.tag);
      const sheets: Record<string, string> = {};
      const errors = new Set<string>();
      let stills: { frame: number; t: number; file: string; theme: string }[] =
        [];
      for (const theme of themes) {
        const r = await ctx.renderer.docStills(
          ctx.project.withStageComponents(doc),
          frames,
          { theme, outDir: path.join(out, theme) },
        );
        r.errors.forEach((e) => errors.add(e));
        stills = stills.concat(
          r.files.map((f) => ({
            frame: f.frame,
            t: +f.t.toFixed(3),
            file: rel(ctx, f.file),
            theme,
          })),
        );
        // one frame is its own sheet
        sheets[theme] = rel(
          ctx,
          r.files.length > 1
            ? contactSheet(
                r.files,
                path.join(out, `${i.tag}-sheet-${theme}.png`),
                Math.min(n, 3),
              )
            : r.files[0].file,
        );
      }
      return { tag: i.tag, sheets, frames: stills, errors: [...errors] };
    },
  },
  // ------------------------------------------------------------------ write
  {
    name: "pack_folder",
    fr: "FR1",
    description:
      "Pack a library folder into one bundle anyone can import with import_package: what is filed in it and every folder below that is this project's own, its components (components/<tag>/), skills (skills/<name>/), code rules (lint/<id>.ts) and the rules written in TASTE.md, at out/packages/<name>-<version>.mogapkg (or in `to`). A package holds code, text, data, fonts and pictures only (no video or sound), up to 8 MB and 200 files, and each component must build on its own. name defaults to the folder's name (give one when that is not lowercase letters, digits and -), title to the folder's name, license to MIT; the cover is the first component's (preview_component's last frame). Returns the file, the manifest (items) and skipped: what the folder holds that a bundle leaves out, with why.",
    input: {
      type: "object",
      required: ["folder", "version"],
      properties: {
        folder: {
          type: "string",
          description: "A library folder, e.g. 片头/卡片",
        },
        version: { type: "string", description: "e.g. 1.0.0" },
        name: {
          type: "string",
          description: "Package name, e.g. @acme/motion-kit",
        },
        title: { type: "string" },
        description: { type: "string" },
        license: { type: "string", default: "MIT" },
        to: {
          type: "string",
          description: "The folder to write it in (default out/packages)",
        },
        preview: {
          type: "boolean",
          default: true,
          description: "Put the first component's light and dark covers in it",
        },
      },
    },
    positional: ["folder", "version"],
    run: async (ctx, i) => {
      const warnings: string[] = [];
      const { items } = bundles.folderContents(ctx.project, i.folder);
      const first = items.find((x) => x.kind === "component");
      const previews =
        first && i.preview !== false
          ? await coverOf(ctx, first.name, warnings)
          : undefined;
      const { bytes, manifest, skipped } = bundles.packFolder(
        ctx.project,
        i.folder,
        { ...(i as bundles.BundleOptions), previews },
      );
      const dir = i.to
        ? path.resolve(ctx.project.dir, i.to)
        : path.join(ctx.outDir, "packages");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, packages.fileName(manifest));
      fs.writeFileSync(file, bytes);
      const { files, ...m } = manifest;
      return {
        file,
        bytes: bytes.length,
        ...m,
        files: Object.keys(files),
        previews: Object.keys(previews ?? {}),
        ...(skipped.length ? { skipped } : {}),
        ...(warnings.length ? { warnings } : {}),
      };
    },
  },
  {
    name: "folder_bundle",
    fr: "FR1",
    description:
      "What pack_folder would put in a bundle of a library folder (items: its components, skills and rules of this project's own, from that folder and every folder below) and what it leaves out (skipped, with why). Reads only.",
    input: {
      type: "object",
      required: ["folder"],
      properties: { folder: { type: "string" } },
    },
    positional: ["folder"],
    run: (ctx, i) => bundles.folderContents(ctx.project, i.folder),
  },
  {
    name: "pack_component",
    writes: true,
    fr: "FR1",
    description:
      "Pack a project component (components/<tag>/) into one package file anyone can import into another project with import_package: out/packages/<name>-<version>.mogapkg, or in the folder `to`. It must build on its own (its own files only, nothing from this project's node_modules). name defaults to the tag (an optional @scope/: @acme/price-ticker), version is major.minor.patch, title and description default to the schema's, license to MIT. The same folder always packs to the same bytes and hash. Returns the file and the manifest (name, version, hash, files).",
    input: {
      type: "object",
      required: ["tag", "version"],
      properties: {
        tag: { type: "string" },
        version: { type: "string", description: "e.g. 1.0.0" },
        name: {
          type: "string",
          description: "Package name, default the tag; e.g. @acme/price-ticker",
        },
        title: { type: "string" },
        description: { type: "string" },
        license: { type: "string", default: "MIT" },
        to: {
          type: "string",
          description: "The folder to write it in (default out/packages)",
        },
        preview: {
          type: "boolean",
          default: true,
          description:
            "Put light and dark covers in it (the settled last frame, from preview_component), shown on its card",
        },
      },
    },
    positional: ["tag", "version"],
    run: async (ctx, i) => {
      const warnings: string[] = [];
      const previews =
        i.preview !== false ? await coverOf(ctx, i.tag, warnings) : undefined;
      const { bytes, manifest } = packages.packComponent(
        ctx.project.dir,
        i.tag,
        { ...(i as packages.PackOptions), previews },
      );
      const dir = i.to
        ? path.resolve(ctx.project.dir, i.to)
        : path.join(ctx.outDir, "packages");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, packages.fileName(manifest));
      fs.writeFileSync(file, bytes);
      const { files, ...m } = manifest;
      return {
        file,
        bytes: bytes.length,
        ...m,
        files: Object.keys(files),
        previews: Object.keys(previews ?? {}),
        ...(warnings.length ? { warnings } : {}),
      };
    },
  },
  {
    name: "import_package",
    openWorld: true,
    fr: "FR1",
    description:
      "Import a component package (a .mogapkg from pack_component) into this project, from a file (path), a web address (url, https) or its bytes (data, base64). It is checked whole first (every file's hash and the package hash), copied into components/<tag>/ (as: another tag) and recorded in moga.json packages { name, version, hash }: the copy is the project's own, renders never read the package again, and nothing changes when the package is updated or taken down. The same content already here is left as it is (already); another version of the same package replaces one not changed here (replaced); a component changed here, or another one under that tag, needs as or replace. Use it like any project component afterwards (search kind component, preview_component).",
    mutates: true,
    input: {
      type: "object",
      properties: {
        path: { type: "string", description: "A .mogapkg file" },
        url: {
          type: "string",
          description: "https://…/<name>-<version>.mogapkg",
        },
        data: { type: "string", description: "The file, base64" },
        as: {
          type: "string",
          description:
            "Import under this tag instead of the one it was packed as",
        },
        replace: {
          type: "boolean",
          default: false,
          description:
            "Overwrite what is under the tag, changes made here included",
        },
      },
    },
    positional: ["path"],
    // a download is made before the project's lock is taken
    prepare: async (_ctx, i) => {
      if ([i.path, i.url, i.data].filter(Boolean).length !== 1)
        throw new Error(
          "give one of path (a .mogapkg file), url or data (base64)",
        );
      const fromUrl = !i.path && !i.data && /^[a-z]+:\/\//i.test(i.url ?? "");
      return fromUrl ? await packages.fetchPackage(i.url) : undefined;
    },
    run: (ctx, i, fetched?: Uint8Array) => {
      const fromUrl = !!fetched;
      const bytes = i.data
        ? Buffer.from(i.data, "base64")
        : fetched
          ? fetched
          : fs.readFileSync(path.resolve(ctx.project.dir, i.path ?? i.url));
      if (readAny(bytes).manifest.kind === "bundle")
        return bundles.importBundle(ctx.project, bytes, {
          replace: i.replace,
          url: fromUrl ? i.url : undefined,
          folder: i.as,
        });
      return packages.importPackage(ctx.project, bytes, {
        as: i.as,
        replace: i.replace,
        url: fromUrl ? i.url : undefined,
      });
    },
  },
  {
    name: "list_packages",
    fr: "FR1",
    description:
      "The component packages imported into this project (moga.json packages), by tag: name, version, hash, the address it came from, and whether its folder was changed here since (modified: it is the project's own from then on) or is gone (missing).",
    input: { type: "object", properties: {} },
    run: (ctx) => packages.packageStatus(ctx.project),
  },
  {
    name: "hub_search",
    openWorld: true,
    fr: "FR1",
    description:
      "Search MOGA Hub, the online library of component packages (no sign-in): words match a package's name, title, description or tag; with none, the newest. Each result: name, tag, title, description, version, size, imports, preview pictures (light, dark) and, when this project has it, imported { tag, version }. Bring one in with hub_import. Fails when offline; nothing local depends on it.",
    input: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 30 },
      },
    },
    positional: ["query"],
    run: (ctx, i) => hub.searchFor(ctx.project, i.query ?? "", i.limit ?? 30),
  },
  {
    name: "hub_info",
    openWorld: true,
    fr: "FR1",
    description:
      "One package on MOGA Hub: what search shows, and every version (listed, or taken down with the reason).",
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string", description: "e.g. @moga/stat-tile" },
      },
    },
    positional: ["name"],
    run: (_ctx, i) => hub.info(i.name),
  },
  {
    name: "hub_import",
    openWorld: true,
    fr: "FR1",
    description:
      "Import a package from MOGA Hub: <name> (its newest version) or <name>@<version>. It is downloaded, checked whole and copied into components/<tag>/ like import_package (as: another tag; replace: overwrite changes made here), pinned by its hash in moga.json packages. The copy is the project's own from then on.",
    mutates: true,
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string", description: "<name> or <name>@<version>" },
        as: { type: "string" },
        replace: { type: "boolean", default: false },
      },
    },
    positional: ["name"],
    prepare: (ctx, i) => hub.fetchFromHub(ctx.project, i.name),
    run: (ctx, i, fetched: hub.HubFetch) =>
      hub.importFetched(ctx.project, fetched, { as: i.as, replace: i.replace }),
  },
  {
    name: "hub_outdated",
    openWorld: true,
    fr: "FR1",
    description:
      "The imported packages MOGA Hub has a newer version of (latest), or took down (takenDown: why), with whether the copy here was changed (modified). Update one with hub_import <name> (replace: true if modified and the changes may go).",
    input: { type: "object", properties: {} },
    run: (ctx) => hub.outdated(ctx.project),
  },
  {
    name: "hub_publish",
    writes: true,
    openWorld: true,
    fr: "FR1",
    description:
      "Publish a project component (tag) or a library folder as a bundle (folder: its components, skills and rules) to MOGA Hub: packs it (pack_component or pack_folder: version, name, title, description, license, with light and dark previews) and sends it; it is listed at once for anyone to import, under the name of whoever signed in. A name belongs to whoever published it first; a version once published never changes: publish a new version instead. Needs an account (hub_sign_in), or MOGA_HUB_TOKEN.",
    input: {
      type: "object",
      required: ["version"],
      properties: {
        tag: { type: "string" },
        folder: {
          type: "string",
          description:
            "A library folder to publish as a bundle, instead of tag",
        },
        cover: {
          type: "string",
          description:
            "A picture file for its card, in place of the packed covers (as hub_cover)",
        },
        cover_data: { type: "string", description: "The cover itself, base64" },
        version: { type: "string" },
        name: {
          type: "string",
          description: "e.g. @acme/price-ticker (default the tag)",
        },
        title: { type: "string" },
        description: { type: "string" },
        license: { type: "string", default: "MIT" },
        preview: { type: "boolean", default: true },
      },
    },
    positional: ["tag", "version"],
    run: async (ctx, i) => {
      if (!i.tag === !i.folder)
        throw new Error(
          "give tag (a component) or folder (a bundle), one of them",
        );
      const packed = (await registry.run(
        i.folder ? "pack_folder" : "pack_component",
        i,
        ctx,
      )) as { file: string; warnings?: string[]; skipped?: unknown[] };
      const r = await hub.publish(new Uint8Array(fs.readFileSync(packed.file)));
      const cover =
        i.cover || i.cover_data
          ? (
              await hub.setCover(
                r.name,
                coverBytes(ctx, { image: i.cover, image_data: i.cover_data }),
              )
            ).cover
          : undefined;
      return {
        ...r,
        file: packed.file,
        ...(cover ? { cover } : {}),
        ...(packed.warnings ? { warnings: packed.warnings } : {}),
        ...(packed.skipped ? { skipped: packed.skipped } : {}),
      };
    },
  },
  {
    name: "hub_yank",
    writes: true,
    destructive: true,
    openWorld: true,
    fr: "FR1",
    description:
      "Take a version down from MOGA Hub (<name>@<version>, with a reason): it leaves search and can no longer be downloaded; projects that imported it keep their copy and see why in search kind package with filter {outdated: true}. Only its publisher can (hub_sign_in).",
    input: {
      type: "object",
      required: ["name", "reason"],
      properties: {
        name: { type: "string" },
        reason: { type: "string", minLength: 1 },
      },
    },
    positional: ["name", "reason"],
    run: (_ctx, i) => hub.yank(i.name, i.reason),
  },
  {
    name: "hub_sign_in",
    fr: "FR1",
    description:
      "Sign in to MOGA Hub to publish (searching and importing need no account). Returns a code and the page to confirm it on (verification_uri_complete: open it; the person signs in with Google or GitHub there). With wait (the CLI default when run in a terminal), it waits for the confirmation and keeps the session in the MOGA home; otherwise finish with hub_sign_in_check.",
    input: {
      type: "object",
      properties: {
        wait: {
          type: "boolean",
          default: false,
          description:
            "Wait here until the code is confirmed (up to its expiry)",
        },
      },
    },
    run: async (_ctx, i) => {
      const s = await hub.signIn();
      if (!i.wait) return s;
      process.stderr.write(
        `Open ${s.verification_uri_complete} and confirm ${s.user_code}\n`,
      );
      let every = (s.interval || 5) * 1000;
      const until = Date.now() + (s.expires_in || 300) * 1000;
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, every));
        const r = await hub.signInCheck(s.device_code);
        if ("user" in r) return r;
        if (r.slow) every += 5000;
      }
      throw new Error(
        "the code expired before it was confirmed; sign in again",
      );
    },
  },
  {
    name: "hub_sign_in_check",
    fr: "FR1",
    description:
      "Whether the code from hub_sign_in was confirmed: { pending: true } (ask again after its interval; slow: wait longer), or { user } once it was, the session then kept on this computer for every Hub call.",
    input: {
      type: "object",
      required: ["device_code"],
      properties: { device_code: { type: "string" } },
    },
    positional: ["device_code"],
    run: (_ctx, i) => hub.signInCheck(i.device_code),
  },
  {
    name: "hub_sign_out",
    fr: "FR1",
    description:
      "Sign out of MOGA Hub on this computer (the session ends on the Hub too).",
    input: { type: "object", properties: {} },
    run: () => hub.signOut(),
  },
  {
    name: "hub_me",
    fr: "FR1",
    description:
      "Who is signed in to MOGA Hub on this computer: { user: { id, name, email, avatar } }, or { user: null }.",
    input: { type: "object", properties: {} },
    run: async () => ({ user: await hub.me() }),
  },
  {
    name: "hub_profile",
    fr: "FR1",
    description:
      'Change what MOGA Hub shows on your packages: name (1 to 40 characters) and/or avatar (a PNG or JPEG file up to 512 KB; "" removes it). Starts from what the Google or GitHub sign-in brought.',
    input: {
      type: "object",
      properties: {
        name: { type: "string" },
        avatar: {
          type: "string",
          description: 'A picture file, or "" for none',
        },
        avatar_data: {
          type: "string",
          description: "The picture itself, base64 (instead of avatar)",
        },
      },
    },
    run: (ctx, i) =>
      hub.setProfile({
        name: i.name,
        avatar: i.avatar_data
          ? new Uint8Array(Buffer.from(i.avatar_data, "base64"))
          : i.avatar === undefined
            ? undefined
            : i.avatar === ""
              ? null
              : new Uint8Array(
                  fs.readFileSync(path.resolve(ctx.project.dir, i.avatar)),
                ),
      }),
  },
  {
    name: "hub_mine",
    fr: "FR1",
    description:
      "What you published on MOGA Hub, newest first, each with imports (every download) and projects (how many different projects imported it). Needs hub_sign_in.",
    input: { type: "object", properties: {} },
    run: async (ctx) => {
      const r = await hub.myPackages();
      // local: this project has the component under its tag, so hub_update can publish its next version from here
      const here = new Set(folders(ctx.project));
      return {
        packages: r.packages.map((c) => ({
          ...c,
          local:
            c.kind === "bundle"
              ? !!c.folder && here.has(c.folder)
              : fs.existsSync(path.join(ctx.project.dir, "components", c.tag)),
        })),
      };
    },
  },
  {
    name: "hub_update",
    fr: "FR1",
    description:
      "Publish this project's copy of one of your MOGA Hub packages as its next version: the component under the package's tag (or tag), or for a bundle the library folder it was packed from (or folder), is packed with the same name, title, description and license, as the patch after the newest version ever published (or version). Fails when nothing changed since the newest version. Projects that imported an earlier version keep their copy; search kind package with filter {outdated: true} shows them the new one. Needs hub_sign_in.",
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: {
          type: "string",
          description: "The package, e.g. @acme/price-ticker",
        },
        tag: {
          type: "string",
          description:
            "The project component to publish (default the package's tag)",
        },
        folder: {
          type: "string",
          description:
            "A bundle's library folder (default the one it was packed from)",
        },
        version: {
          type: "string",
          description: "Default: the patch after the newest",
        },
        preview: {
          type: "boolean",
          default: true,
          description: "New light and dark covers",
        },
      },
    },
    positional: ["name"],
    run: async (ctx, i) => {
      const pkg = await hub.info(i.name);
      const bundle = pkg.kind === "bundle";
      const tag = i.tag ?? pkg.tag;
      const folder = i.folder ?? pkg.folder ?? "";
      const what = bundle ? `folder ${folder}` : tag;
      if (pkg.version) {
        const now = bundle
          ? bundles.packFolder(ctx.project, folder, {
              version: pkg.version,
              name: i.name,
            }).manifest.files
          : packages.packComponent(ctx.project.dir, tag, {
              version: pkg.version,
              name: i.name,
            }).manifest.files;
        const was = (await hub.manifestOf(i.name, pkg.version)).files;
        const same =
          Object.keys(now).length === Object.keys(was).length &&
          Object.entries(now).every(([f, h]) => was[f] === h);
        if (same && !i.version)
          throw new Error(
            `${what} has not changed since ${i.name}@${pkg.version}`,
          );
      }
      const version =
        i.version ?? hub.nextVersion(pkg.versions.map((v) => v.version));
      const r = (await registry.run(
        "hub_publish",
        {
          ...(bundle ? { folder } : { tag }),
          version,
          name: i.name,
          title: pkg.title,
          description: pkg.description,
          license: pkg.license,
          preview: i.preview,
        },
        ctx,
      )) as Record<string, unknown>;
      return { ...r, previous: pkg.version };
    },
  },
  {
    name: "hub_cover",
    fr: "FR1",
    description:
      "Choose the cover on one of your MOGA Hub packages' cards, in place of the light and dark covers packed with each version: image (a PNG, JPEG or WebP file) or image_data (its bytes, base64), up to 2 MB; 16:9 fills the card (1600×900 is a good size), anything else is cropped to the middle. reset: true goes back to the packed covers. Kept across new versions. Needs hub_sign_in.",
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        image: { type: "string", description: "A picture file" },
        image_data: {
          type: "string",
          description: "The picture itself, base64",
        },
        reset: { type: "boolean", default: false },
      },
    },
    positional: ["name", "image"],
    run: (ctx, i) => {
      if ([i.image, i.image_data, i.reset].filter(Boolean).length !== 1)
        throw new Error("give image, image_data or reset: true, one of them");
      return hub.setCover(i.name, i.reset ? null : coverBytes(ctx, i));
    },
  },
  {
    name: "read_picture",
    fr: "FR1",
    description:
      "A PNG, JPEG or WebP file on this computer as { type, size, data } (data: its bytes, base64), up to 2 MB: what a picture dropped on the desktop Studio becomes, as a cover to show and send to hub_cover.",
    input: {
      type: "object",
      required: ["path"],
      properties: { path: { type: "string", description: "The picture file" } },
    },
    positional: ["path"],
    run: (ctx, i) => {
      const bytes = fs.readFileSync(path.resolve(ctx.project.dir, i.path));
      const type = pictureType(bytes);
      if (!type)
        throw new Error(
          `${path.basename(i.path)} is not a PNG, JPEG or WebP picture`,
        );
      if (bytes.length > 2 * 1024 * 1024)
        throw new Error(`${path.basename(i.path)} is over 2 MB`);
      return { type, size: bytes.length, data: bytes.toString("base64") };
    },
  },
  {
    name: "hub_unlist",
    fr: "FR1",
    description:
      "Take one of your packages off MOGA Hub, every version at once: it leaves search and can no longer be downloaded, until hub_relist puts it back. Projects that imported it keep their copy. Needs hub_sign_in.",
    input: {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" } },
    },
    positional: ["name"],
    run: (_ctx, i) => hub.setListed(i.name, false),
  },
  {
    name: "hub_relist",
    fr: "FR1",
    description:
      "Put a package you took off MOGA Hub (hub_unlist) back: it is in search and can be imported again. Needs hub_sign_in.",
    input: {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" } },
    },
    positional: ["name"],
    run: (_ctx, i) => hub.setListed(i.name, true),
  },
  {
    name: "hub_delete",
    fr: "FR1",
    description:
      "Delete one of your packages from MOGA Hub for good: every version, its covers and its import counts. Projects that imported it keep their copy (it is theirs); the name becomes free for anyone. To hide it for a while instead, hub_unlist. Needs hub_sign_in.",
    input: {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" } },
    },
    positional: ["name"],
    run: (_ctx, i) => hub.remove(i.name),
  },
  {
    name: "taste",
    fr: "FR1",
    description:
      "The project's taste: the style package TASTE.md extends (name, version, hash), the colour scheme, motion presets and limits, maxHold, the transitions (what each type does on the frame), and the prose of the style and of TASTE.md. Diagnostics list anything in STYLE.md or TASTE.md that was ignored. TASTE.md is edited by hand; this only reads it.",
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const t = ctx.project.taste();
      return {
        ...t,
        file: t.file && rel(ctx, t.file),
        motion: Object.fromEntries(
          Object.entries(t.motion).map(([k, p]) => [
            k,
            { role: p.role, description: p.description },
          ]),
        ),
        // a transition: { type, dur } on the nested composition it leads into
        transitions: TRANSITIONS,
      };
    },
  },
  {
    name: "list_styles",
    fr: "FR1",
    description:
      'Style packages a TASTE.md can extend ("extends: <name>@<hash prefix>"): the project\'s own (styles/<name>/STYLE.md) and the built-ins. taste shows the one the project extends now; to switch, edit TASTE.md.',
    input: { type: "object", properties: {} },
    run: (ctx) =>
      listStyles(ctx.project.dir).map((s) => ({
        ...s,
        hash: s.hash.slice(0, 12),
        dir: undefined,
      })),
  },
  {
    name: "list_motion",
    fr: "FR1",
    description:
      "Motion presets of the project (style + TASTE.md): role, description and each step with its spring measured (stiffness, damping, feel { bounce, dur }, overshoot, settle seconds, peak speed per unit of travel). Elements use them with motion: [{ use, at, by }].",
    input: {
      type: "object",
      properties: {
        role: {
          type: "string",
          enum: ["enter", "exit", "emphasis", "hold", "progress"],
        },
      },
    },
    positional: ["role"],
    run: (ctx, i) => motionPresets(ctx.project, i.role),
  },
  {
    name: "put_asset",
    idempotent: true,
    fr: "FR1",
    description:
      "Create or replace a whole asset: { description, type: text|shape|image|component, props, anim[], preview? }. To change a few props where the asset is used, edit_elements on the element leaves the asset alone.",
    mutates: true,
    input: {
      type: "object",
      required: ["name", "asset"],
      properties: {
        name: { ...S.name, description: "Asset name" },
        asset: { type: "object", description: "The whole asset" },
      },
    },
    positional: ["name"],
    run: (ctx, i) => {
      MG.compile(
        {
          meta: { duration: 1 },
          elements: [{ id: "a", use: i.name }],
          assets: { [i.name]: i.asset },
        } as Doc,
        ctx.project.tokens(),
      );
      return ctx.project.put("assets", i.name, i.asset);
    },
  },
  {
    name: "put_composition",
    idempotent: true,
    fr: "FR1",
    description:
      'Create or replace a whole composition document: { version: 2, meta, elements } (a version 1 document is turned into this on the way in). Footage is an element of type "video" (props src: a path under media/, or the absolute path of a linked video, as search kind reference gives it; in, start, rate, fit); music, voice-over and effects are elements of type "audio" (props src, in, volume, fadeIn, fadeOut; start and end place them; see add_sound).',
    mutates: true,
    input: {
      type: "object",
      required: ["name", "composition"],
      properties: {
        name: S.name,
        composition: {
          type: "object",
          anyOf: [{ required: ["elements"] }, { required: ["scenes"] }],
        },
      },
    },
    positional: ["name"],
    run: (ctx, i) => mutateComposition(ctx, i.name, () => i.composition, true),
  },
  {
    name: "new_composition",
    fr: "FR1",
    description:
      'Start an empty composition with its format: a named size (`format`: 1080p, 2k, 4k, 720p, vertical = 9:16 1080×1920 for short video, vertical-2k, vertical-4k, square, portrait = 4:5, 4:3) or any width × height in pixels (even, 16 to 7680), and a frame rate (any from 1 to 120: 24, 25, 30, 50, 60…). `orientation` turns a named size: vertical 2k with "portrait", a vertical one on its side with "landscape". The format sets how the preview steps and what render writes; change it later with set_format. It lasts `duration` seconds (meta.duration) and holds no element yet. Nest it in another composition with nest_composition.',
    mutates: true,
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: S.name,
        title: { type: "string" },
        format: S.format,
        orientation: S.orientation,
        width: S.side,
        height: S.side,
        fps: { ...S.fps, default: 30 },
        duration: {
          type: "number",
          exclusiveMinimum: 0,
          maximum: 3600,
          default: 5,
        },
        theme: { enum: ["light", "dark"], default: "light" },
      },
    },
    positional: ["name"],
    run: (ctx, i) => {
      if (ctx.project.list("compositions").includes(i.name))
        throw new Error(`composition "${i.name}" exists already`);
      const size = formatSize(i, { width: 1920, height: 1080 });
      evenSides(size);
      const doc = mutateComposition(
        ctx,
        i.name,
        () => ({
          version: MG.DOC_VERSION,
          meta: {
            ...(i.title ? { title: i.title } : {}),
            ...size,
            fps: i.fps ?? 30,
            duration: i.duration ?? 5,
            theme: i.theme ?? "light",
          },
          elements: [],
        }),
        true,
      );
      return { name: i.name, meta: doc.meta };
    },
  },
  {
    name: "set_format",
    idempotent: true,
    fr: "FR1",
    description:
      "Change a composition's size (a named `format`, or width and height in pixels; `orientation` turns it) or frame rate (1 to 120). Times stay in seconds, so elements keep their length; frames are counted at the new rate. Elements keep their pixel positions: move them for the new frame.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        format: S.format,
        orientation: S.orientation,
        width: S.side,
        height: S.side,
        fps: S.fps,
      },
    },
    positional: ["composition"],
    run: (ctx, i) => {
      const cur = ctx.project.compiled({ composition: i.composition }).meta;
      const size = formatSize(i, { width: cur.width, height: cur.height });
      evenSides(size);
      const doc = mutateComposition(ctx, i.composition, (d) => {
        d.meta = { ...d.meta, ...size, ...(i.fps ? { fps: i.fps } : {}) };
      });
      return { composition: i.composition, meta: doc.meta };
    },
  },
  {
    name: "nest_composition",
    fr: "FR1",
    description:
      'Place one composition inside another as an element (as a precomp in After Effects): a 9:16 card in a 16:9 video, a 4K shot shrunk into a frame. The nested one keeps its own size, frame rate, nested compositions and camera and plays from the element\'s `start` (seconds into the element) at `rate`, beginning `in` seconds into it; past its end it is gone unless `loop`. Its box is w × h (default: its own size, so scale 1 is pixel for pixel; `scale` and keyframes move it like any element), filled by `fit`: contain (whole picture, default), cover (fills, cropped) or fill (stretched). It paints its own background unless its meta.background is "transparent". A composition cannot nest itself, directly or through others. The element is type "composition" with props.composition; change it later with edit_elements.',
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "nested"],
      properties: {
        composition: S.composition,
        nested: {
          type: "string",
          description:
            "The composition to place inside (search kind composition)",
        },
        into: {
          type: "string",
          description:
            "A composition nested inline in this one to put it in (default: this composition itself)",
        },
        id: {
          type: "string",
          description: "Element id (default: the nested composition's name)",
        },
        x: {
          type: "number",
          description: "Centre x in px (default: the frame centre)",
        },
        y: {
          type: "number",
          description: "Centre y in px (default: the frame centre)",
        },
        w: {
          type: "number",
          exclusiveMinimum: 0,
          description:
            "Box width in px (default: the nested composition's width)",
        },
        h: {
          type: "number",
          exclusiveMinimum: 0,
          description:
            "Box height in px (default: the nested composition's height)",
        },
        scale: { type: "number", exclusiveMinimum: 0 },
        fit: { enum: ["contain", "cover", "fill"], default: "contain" },
        in: {
          type: "number",
          minimum: 0,
          description:
            "Seconds into the nested composition at the element's start",
        },
        start: {
          type: "number",
          minimum: 0,
          description:
            "Seconds into the element it starts playing (held on its first frame before)",
        },
        rate: {
          type: "number",
          exclusiveMinimum: 0,
          maximum: 16,
          description: "Playback speed (1 = as made)",
        },
        loop: {
          type: "boolean",
          description: "Start over at its end instead of disappearing",
        },
        radius: {
          type: "number",
          minimum: 0,
          description: "Corner radius of the box in px",
        },
      },
    },
    positional: ["composition", "nested"],
    run: (ctx, i) => {
      if (!ctx.project.list("compositions").includes(i.nested))
        throw new Error(
          `composition "${i.nested}" does not exist (search kind composition)`,
        );
      const outer = ctx.project.compiled({ composition: i.composition }).meta;
      const id = i.id ?? i.nested;
      const props: Record<string, unknown> = {
        composition: i.nested,
        x: i.x ?? outer.width / 2,
        y: i.y ?? outer.height / 2,
      };
      for (const k of [
        "w",
        "h",
        "scale",
        "fit",
        "in",
        "start",
        "rate",
        "loop",
        "radius",
      ])
        if (i[k] !== undefined) props[k] = i[k];
      mutateComposition(ctx, i.composition, (d) => {
        if (MG.findElement(d, id))
          throw new Error(
            `${i.composition} has an element "${id}" already: pass another id`,
          );
        listOf(d, i.into).push({
          id,
          type: "composition",
          props: props as Layer["props"],
        });
      });
      const c = ctx.project.compiled({ composition: i.composition });
      const l = MG.layerOf(c, id)!;
      const n = c.nested![i.nested].meta;
      return {
        composition: i.composition,
        element: id,
        nested: {
          name: i.nested,
          width: n.width,
          height: n.height,
          fps: n.fps,
        },
        box: { x: l.props.x, y: l.props.y, w: l.props.w, h: l.props.h },
      };
    },
  },
  {
    name: "add_code",
    fr: "FR1",
    description:
      'Add a code element: a page you write (HTML, CSS, JavaScript) drawn into a box, for what keyframes cannot say: three.js and WebGL 3D, shaders, canvas, particles and physics, GSAP, Lottie, CSS animations. It runs in a sandboxed frame (no network to the project, no operations) and gets `window.MOGA_CODE` = { fps, width, height, seed, theme, colors: { "md.sys.color.primary": "#…", … }, t }. How it is driven (`drive`, default auto, picked from what the page offers): seek — set `window.seek = (t) => { … }` and draw time t (seconds from the element\'s start); any frame in any order, the fastest and the one to prefer, e.g. three.js: pose the scene for t and call renderer.render. adapter — no seek and no clock of its own: GSAP timelines, Lottie and CSS / Web Animations are seeked to t for you. clock — anything else (requestAnimationFrame loops, timers, Date, performance.now, stateful simulations): its clocks are virtual and step exactly one frame at a time, so frames are the same every run, but reaching a time means stepping there from the start (scrubbing back reloads the page). Math.random is seeded by `seed` in every mode. three.js is there already: `import * as THREE from "three"` and its addons from "three/addons/…" in a module script (the skill:three-d guide). Load other libraries from the project (import_file, then "/media/<file>" in an import or a script src) rather than the network. Values the page moves by (a camera angle, a progress, a speed) can be MOGA keyframes instead of numbers in the code, so each segment has its own curve like any keyframe (a bezier [x1, y1, x2, y2], a spring, a named curve): set props "param:<name>" and keyframe "param:<name>" with edit_elements, and the page reads them at t as `MOGA_CODE.params.<name>` and as seek\'s second argument, `window.seek = (t, params) => { … }`. To shape a move inside the code instead, `MOGA_CODE.bezier(u, [x1, y1, x2, y2])` is the same speed curve a keyframe takes (u from 0 to 1). The element is type "code" with props.html; change it later with edit_elements (props html, drive, seed; start; motion; keyframes) like any element.',
    mutates: true,
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        html: {
          type: "string",
          description:
            "The page: markup, <style> and <script> (module scripts work)",
        },
        file: {
          type: "string",
          description:
            "Or an .html file on disk (absolute, or relative to the project) whose text becomes html",
        },
        into: {
          type: "string",
          description:
            "A composition nested inline in this one to put it in (default: this composition itself)",
        },
        id: { type: "string", description: 'Element id (default: "code")' },
        x: {
          type: "number",
          description: "Centre x in px (default: the frame centre)",
        },
        y: {
          type: "number",
          description: "Centre y in px (default: the frame centre)",
        },
        w: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Box width in px (default: the frame width)",
        },
        h: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Box height in px (default: the frame height)",
        },
        start: {
          type: "number",
          minimum: 0,
          description:
            "Seconds into the element where the page's time 0 falls (held on its first frame before)",
        },
        drive: { enum: ["auto", "seek", "adapter", "clock"], default: "auto" },
        seed: {
          type: "integer",
          minimum: 1,
          description: "Seed for Math.random (default 1)",
        },
        radius: {
          type: "number",
          minimum: 0,
          description: "Corner radius of the box in px",
        },
      },
    },
    positional: ["composition"],
    run: (ctx, i) => {
      if ((i.html === undefined) === (i.file === undefined))
        throw new Error("give the page as html or as file, one of the two");
      const html =
        i.html ??
        fs.readFileSync(path.resolve(ctx.project.dir, i.file), "utf8");
      const meta = ctx.project.compiled({ composition: i.composition }).meta;
      const id = i.id ?? "code";
      const props: Record<string, unknown> = {
        html,
        x: i.x ?? meta.width / 2,
        y: i.y ?? meta.height / 2,
        w: i.w ?? meta.width,
        h: i.h ?? meta.height,
      };
      for (const k of ["start", "seed", "radius"])
        if (i[k] !== undefined) props[k] = i[k];
      if (i.drive && i.drive !== "auto") props.drive = i.drive;
      mutateComposition(ctx, i.composition, (d) => {
        if (MG.findElement(d, id))
          throw new Error(
            `${i.composition} has an element "${id}" already: pass another id`,
          );
        listOf(d, i.into).push({
          id,
          type: "code",
          props: props as Layer["props"],
        });
      });
      const l = MG.layerOf(
        ctx.project.compiled({ composition: i.composition }),
        id,
      )!;
      return {
        composition: i.composition,
        element: id,
        box: { x: l.props.x, y: l.props.y, w: l.props.w, h: l.props.h },
        bytes: html.length,
      };
    },
  },
  {
    name: "add_sound",
    fr: "FR1",
    description:
      "Put music, a voice-over or an effect under a composition: an audio element, mixed in when a video renders and heard while the Studio plays. src is a sound file under media/ (bring one in with import_file first); at = seconds into the composition it starts (its start); in = seconds into the file; dur = how long it plays (default: to the end of the composition); volume (1 = as recorded); fadeIn and fadeOut in seconds (for a level that moves, a duck under a voice or a swell, keyframe volume with edit_elements, each stop eased like any keyframe); id names the element (default: from the file name). A video element's own sound is not played: add its file here to hear it.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "src"],
      properties: {
        composition: S.composition,
        src: { type: "string", minLength: 1 },
        at: { type: "number", minimum: 0, default: 0 },
        in: { type: "number", minimum: 0 },
        dur: { type: "number", exclusiveMinimum: 0 },
        volume: { type: "number", minimum: 0, maximum: 4 },
        fadeIn: { type: "number", minimum: 0 },
        fadeOut: { type: "number", minimum: 0 },
        id: { type: "string", minLength: 1 },
      },
    },
    positional: ["composition", "src"],
    run: (ctx, i) => {
      const { composition, id: wanted, at, dur, ...sound } = i;
      const ref = MEDIA_REF.exec(String(sound.src));
      const src = ref
        ? pathOf(ctx.project.dir, ref[1])
        : String(sound.src).replace(/^\//, "");
      if (src === undefined)
        throw new Error(
          `${sound.src} is not a file of this project (search kind media lists them)`,
        );
      if (!ctx.project.list("compositions").includes(composition))
        throw new Error(`composition "${composition}" not found`);
      if (
        !path.isAbsolute(src) &&
        !fs.existsSync(path.join(ctx.project.dir, src))
      )
        throw new Error(`no file at ${src}: import it with import_file first`);
      let element: Layer | undefined;
      mutateComposition(ctx, composition, (d) => {
        const ids = new Set(MG.elementIds(d));
        if (wanted && ids.has(wanted))
          throw new Error(`there is already an element "${wanted}"`);
        const base =
          wanted ||
          src
            .split("/")
            .pop()!
            .replace(/\.[^.]*$/, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") ||
          "sound";
        let id = base;
        for (let k = 2; ids.has(id); k++) id = `${base}-${k}`;
        element = {
          id,
          type: "audio",
          ...(at ? { start: at } : {}),
          ...(dur !== undefined ? { end: (at ?? 0) + dur } : {}),
          props: { ...sound, src: mediaRef(ctx.project.dir, src) },
        };
        (d.elements ??= []).push(element);
      });
      return { composition, element };
    },
  },
  {
    name: "patch_composition",
    fr: "FR1",
    description:
      'Apply an RFC 6902 JSON Patch (add, replace, remove, test) to a composition. In a list, a path step may be an item\'s id instead of its index, and an element\'s id or name finds it however deep it is nested: /elements/card1/props/x (the element ids get_composition and timeline show). Give each element you add a short name people would call it ("name": "标题"), unique in the composition: tools take it wherever they take an id. A nested composition\'s transition in is { type, dur } on it: type cut, fade, push, zoom, blur, iris or ink (taste says what each does on the frame).',
    mutates: true,
    input: {
      type: "object",
      required: ["name", "patch"],
      properties: {
        name: { ...S.name, description: "Composition name" },
        patch: {
          type: "array",
          items: {
            type: "object",
            required: ["op", "path"],
            properties: {
              op: { enum: ["add", "replace", "remove", "test"] },
              path: { type: "string" },
              value: {},
            },
          },
        },
      },
    },
    positional: ["name"],
    run: (ctx, i) =>
      mutateComposition(ctx, i.name, (d) => {
        // a path step may be an element's name too
        const names = MG.elementNames(d),
          ids = new Set(MG.elementIds(d));
        const plain = (k: string) => k.replace(/~1/g, "/").replace(/~0/g, "~");
        const path = (p: string) =>
          p
            .split("/")
            .map((k) =>
              !ids.has(plain(k)) && names.has(plain(k))
                ? names.get(plain(k))!
                : k,
            )
            .join("/");
        return applyPatch(
          d,
          (i.patch as PatchOp[]).map((o) => ({ ...o, path: path(o.path) })),
        );
      }),
  },
  {
    name: "move_element",
    fr: "FR1",
    description:
      'Change where an element is drawn among the elements of the composition it is in (drawn in order, the last on top): front (top of all), forward (above the next one), backward (below the one under it), back (under all). elements moves several in one change, each among its own. With into, move it into a composition nested inline in this one (or "" for this composition itself), on top; its start and end stay counted from its new parent\'s start.',
    mutates: true,
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        element: { type: "string" },
        elements: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "Several elements in one change, instead of element",
        },
        to: { enum: ["front", "forward", "backward", "back"] },
        into: {
          type: "string",
          description:
            'A nested composition id, or "" for this composition itself',
        },
      },
    },
    run: (ctx, i) => {
      if (!i.to && i.into === undefined)
        throw new Error("give to (front, forward, backward, back) or into");
      const ids: string[] =
        i.elements ?? (i.element !== undefined ? [i.element] : []);
      if (!ids.length) throw new Error("give element or elements");
      mutateComposition(ctx, i.composition, (d) => {
        for (const id of ids) {
          const f = MG.findElement(d, id);
          if (!f) throw new Error(`element "${id}" is not in ${i.composition}`);
          if (i.into !== undefined) {
            if (
              i.into === id ||
              (i.into &&
                MG.isGroup(f.el) &&
                MG.findElement({ elements: f.el.elements }, i.into))
            )
              throw new Error(`"${id}" cannot go into itself`);
            f.list.splice(f.index, 1);
            listOf(d, i.into).push(f.el);
            continue;
          }
          const ls = f.list,
            k = f.index;
          const to =
            i.to === "front"
              ? ls.length - 1
              : i.to === "back"
                ? 0
                : Math.max(
                    0,
                    Math.min(ls.length - 1, k + (i.to === "forward" ? 1 : -1)),
                  );
          const [l] = ls.splice(k, 1);
          ls.splice(to, 0, l);
        }
      });
      return {
        elements: ids,
        ...(i.to ? { to: i.to } : {}),
        ...(i.into !== undefined ? { into: i.into } : {}),
      };
    },
  },
  {
    name: "set_props",
    idempotent: true,
    fr: "FR1",
    description:
      'Set static props on an element, or on several at once with elements (each merged over what the element has and its asset, so a prop it takes from its asset is set too). Values may be token refs like "{md.sys.color.primary}".',
    mutates: true,
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        element: { type: "string", description: "The element id" },
        props: { type: "object" },
        elements: {
          type: "array",
          description:
            "Several elements in one change, instead of element and props",
          items: {
            type: "object",
            required: ["element", "props"],
            properties: {
              element: { type: "string" },
              props: { type: "object" },
            },
          },
        },
      },
    },
    run: (ctx, i) => {
      const each: { element: string; props: Layer["props"] }[] =
        i.elements ??
        (i.element && i.props ? [{ element: i.element, props: i.props }] : []);
      if (!each.length)
        throw new Error(
          "set_props takes element and props, or elements: [{ element, props }]",
        );
      return mutateComposition(ctx, i.composition, (d) => {
        for (const x of each) {
          const l = elementOf(d, x.element);
          l.props = { ...l.props, ...x.props };
        }
      });
    },
  },
  {
    name: "edit_elements",
    idempotent: true,
    fr: "FR1",
    description:
      'Change elements of a composition in one change, sending only what changes. An element is named by its id or its name. Per element, name renames it (unique in the composition). To line elements up, centre them or space them evenly, give align or distribute and let them measure the boxes on screen: do not work out x or y yourself. Per element: props (where it sits: x, y (its centre, not its corner), w, h, scale, rotate, opacity, or any prop of its type, listed at the end; tokens like "{md.sys.color.primary}"; null removes one), start and end (when it is on its composition\'s clock: seconds, "12f" or "4b"), motion (presets: [{ use, at, by? }], search kind preset lists them; null goes back to the asset\'s), keyframes (per prop a list of stops { t, v, ease? }: t from the element\'s start, ease shapes the move into that stop: a spring token such as "{md.sys.motion.spring.standard.spatial.default}", a cubic bezier [x1, y1, x2, y2] as in an editor\'s speed curve, or "linear"; null clears that prop\'s keyframes), order (front, forward, backward, back) and into (a nested composition id, "" the top). To start several one after another, give each its own start or motion at. align: { elements, edge: left | center | right | top | middle | bottom, to: frame | safe | selection | an element id }, e.g. the top edges of three cards to the top of the frame. distribute: { elements, axis: horizontal | vertical, gap? }: with gap, the first (left- or top-most) stays where it is and the rest follow it gap pixels apart, their widths measured for you; without gap, three or more spread evenly between the outer two. Moving to a corner or an edge of the frame is align too (two aligns, edge right and edge top; to safe keeps it inside the title-safe area lint checks). In either, an entry can be a list of ids that move as one, such as a card and its label: [["card1", "label1"], ["card2", "label2"]]. Give a list of aligns or distributes for several. Both measure at t (default: half-way through the first element\'s time). Many elements by one rule (a grid, a stagger, a wave, the same change to a set): script, a JavaScript body that computes and assigns them, instead of listing each one: in scope inside(id) (the elements in that nested composition: narrow to the set asked for), els (every element of every nested composition), el(id), $(glob) (elements: $("card*")), comps (the nested compositions: start, end, shift), W, H, fps; per element e: e.x, e.y (centre), e.w, e.h, e.left, e.right, e.top, e.bottom, e.opacity, e.scale, e.rotate, e.fontSize to read and assign, e.set({ prop: v }), e.start, e.end (seconds on this composition\'s clock; assigning start moves it), e.shift(dt), e.motion ([{ use, at }], at from its own start; edit in place); e.g. inside("team").forEach((e, k) => { e.left = 120 + k * 300; e.motion[0].at = 0.2 + k * 0.08 }). The script reads every value itself, so it needs no read of the composition first. It runs first, and align and distribute measure where it put things; elements apply last. Props by type (a prop its type lacks is refused): ' +
      propsGuide() +
      ".",
    mutates: true,
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        elements: {
          type: "array",
          items: {
            type: "object",
            required: ["element"],
            properties: {
              element: {
                type: "string",
                description: "Element id or name (timeline lists them)",
              },
              name: {
                type: ["string", "null"],
                description:
                  "A new name for it, unique in the composition; null removes it",
              },
              props: {
                type: "object",
                description:
                  'Props to set, e.g. { x: 120, opacity: 0.8, text: "Hi" }',
              },
              start: S.time,
              end: S.time,
              dur: {
                ...S.time,
                description:
                  "In a sequence: how long this part lasts; later parts move with it",
              },
              motion: MOTION_LIST,
              keyframes: {
                type: "object",
                description:
                  'Per prop, its stops: { "opacity": [{ "t": 0, "v": 0 }, { "t": 0.4, "v": 1, "ease": "{md.sys.motion.spring.standard.effects.default}" }] }; ease may also be a bezier [0.4, 0, 0.2, 1] or "linear"; null clears',
              },
              order: { enum: ["front", "forward", "backward", "back"] },
              into: {
                type: "string",
                description:
                  'Nested composition id to move it into ("" the top)',
              },
            },
          },
        },
        align: oneOrMany({
          type: "object",
          required: ["elements", "edge"],
          properties: {
            elements: { type: "array", items: UNIT, minItems: 1 },
            edge: {
              enum: ["left", "center", "right", "top", "middle", "bottom"],
            },
            to: {
              type: "string",
              description:
                "frame (default), safe (the title-safe area lint checks, 5 % in from each edge), selection (their joint box) or an element id",
            },
          },
        }),
        distribute: oneOrMany({
          type: "object",
          required: ["elements", "axis"],
          properties: {
            elements: { type: "array", items: UNIT, minItems: 2 },
            axis: { enum: ["horizontal", "vertical"] },
            gap: { type: "number", description: "Pixels between neighbours" },
          },
        }),
        t: {
          ...S.time,
          description: "When align and distribute measure the boxes",
        },
        script: {
          type: "string",
          minLength: 1,
          description:
            "A JavaScript body that changes many elements by a rule (see above)",
        },
      },
    },
    run: async (ctx, i) => {
      const each: In[] = i.elements ?? [];
      if (!each.length && !i.align && !i.distribute && !i.script)
        throw new Error(
          'give elements, align or distribute: elements: [{ element: "headline", props: { fontSize: 140 } }]',
        );
      // a script with align or distribute runs first, on its own, so they measure where it put things
      let ran: ReturnType<typeof runScript> | undefined;
      let script: string | undefined = i.script;
      if (script && (i.align || i.distribute)) {
        const now = ctx.project.compiled({ composition: i.composition });
        mutateComposition(ctx, i.composition, (d) => {
          ran = runScript(
            d,
            now,
            ctx.project.assets() as Record<string, { motion?: unknown[] }>,
            script!,
          );
        });
        script = undefined;
      }
      // align and distribute: moves worked out from the boxes on screen, applied as x / y deltas
      const moves = new Map<string, { x?: number; y?: number }>();
      const aligns: { elements: Unit[]; edge: string; to?: string }[] = [
        i.align ?? [],
      ].flat();
      const distributes: { elements: Unit[]; axis: string; gap?: number }[] = [
        i.distribute ?? [],
      ].flat();
      if (aligns.length || distributes.length) {
        const ids = [...aligns, ...distributes].flatMap((x) =>
          x.elements.flat(),
        );
        const c = ctx.project.compiled({ composition: i.composition });
        const first = c.groups
          .flatMap((g) => g.layers)
          .find((l) => l.id === ids[0]);
        const t =
          i.t ?? (first ? +((first.start + first.end) / 2).toFixed(3) : 0);
        const seen = (await OPS.elements_at!.run(ctx, {
          composition: i.composition,
          t,
        })) as {
          elements: {
            element: string;
            box: { x: number; y: number; w: number; h: number };
          }[];
        };
        // an entry is an element or a list that moves as one (a card and its label): its box is their joint box
        const boxOf = (u: Unit) => {
          const bs = [u].flat().map((id) => {
            const b = seen.elements.find((e) => e.element === id)?.box;
            if (!b)
              throw new Error(
                `"${id}" is not on screen at ${t} s: give t when it shows`,
              );
            return b;
          });
          const x = Math.min(...bs.map((b) => b.x)),
            y = Math.min(...bs.map((b) => b.y));
          return {
            x,
            y,
            w: Math.max(...bs.map((b) => b.x + b.w)) - x,
            h: Math.max(...bs.map((b) => b.y + b.h)) - y,
          };
        };
        const W = c.meta.width,
          H = c.meta.height;
        const shift = (u: Unit, d: { x?: number; y?: number }) => {
          for (const id of [u].flat()) {
            const m = moves.get(id) ?? {};
            moves.set(id, {
              x: (m.x ?? 0) + (d.x ?? 0),
              y: (m.y ?? 0) + (d.y ?? 0),
            });
          }
        };
        for (const al of aligns) {
          const bs = al.elements.map(boxOf);
          const to = al.to ?? "frame";
          const ref =
            to === "frame"
              ? { x: 0, y: 0, w: W, h: H }
              : to === "safe"
                ? { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 }
                : to === "selection"
                  ? boxOf(al.elements.flat())
                  : boxOf(to);
          const e = al.edge;
          al.elements.forEach((u, k) => {
            const b = bs[k]!;
            if (e === "left") shift(u, { x: ref.x - b.x });
            if (e === "right") shift(u, { x: ref.x + ref.w - (b.x + b.w) });
            if (e === "center")
              shift(u, { x: ref.x + ref.w / 2 - (b.x + b.w / 2) });
            if (e === "top") shift(u, { y: ref.y - b.y });
            if (e === "bottom") shift(u, { y: ref.y + ref.h - (b.y + b.h) });
            if (e === "middle")
              shift(u, { y: ref.y + ref.h / 2 - (b.y + b.h / 2) });
          });
        }
        for (const di of distributes) {
          if (di.elements.length < 3 && di.gap === undefined)
            throw new Error("distribute needs three or more, or a gap");
          const h = di.axis === "horizontal";
          const pos = (b: { x: number; y: number }) => (h ? b.x : b.y);
          const size = (b: { w: number; h: number }) => (h ? b.w : b.h);
          const row = di.elements
            .map((u) => ({ u, b: boxOf(u) }))
            .sort((a, b) => pos(a.b) - pos(b.b));
          const span =
            pos(row.at(-1)!.b) + size(row.at(-1)!.b) - pos(row[0]!.b);
          const gap =
            di.gap ??
            (span - row.reduce((a, r) => a + size(r.b), 0)) / (row.length - 1);
          let at = pos(row[0]!.b);
          for (const r of row) {
            shift(r.u, h ? { x: at - r.b.x } : { y: at - r.b.y });
            at += size(r.b) + gap;
          }
        }
        // a move is on the prop the element has, or its asset gives it
        for (const [id, d] of moves) {
          const now = MG.layerOf(c, id)?.props ?? {};
          const props: Record<string, number> = {};
          if (d.x) props.x = Math.round(Number(now.x ?? 0) + d.x);
          if (d.y) props.y = Math.round(Number(now.y ?? 0) + d.y);
          const was = each.find((x) => x.element === id);
          if (was) was.props = { ...props, ...was.props };
          else each.push({ element: id, props });
        }
      }
      // a script runs on the document as it is now, before the edits listed beside it
      const before = script
        ? ctx.project.compiled({ composition: i.composition })
        : undefined;
      const doc = mutateComposition(ctx, i.composition, (d) => {
        if (before && script)
          ran = runScript(
            d,
            before,
            ctx.project.assets() as Record<string, { motion?: unknown[] }>,
            script,
          );
        for (const x of each) {
          const l = elementOf(d, x.element);
          if (x.name === null) delete l.name;
          else if (x.name !== undefined) l.name = x.name;
          if (x.props)
            for (const [k, v] of Object.entries(
              x.props as Record<string, unknown>,
            )) {
              // an attr is a component's: on a text or a picture it would be kept and never drawn
              if (
                k.startsWith("attr:") &&
                ["text", "image", "video", "audio", "shape"].includes(
                  l.type ?? "",
                )
              )
                throw new Error(
                  `"${x.element}" is a ${l.type} element, which has no attrs: set "${k.slice(5)}" itself, not "${k}"`,
                );
              if (v === null) {
                delete (l.props ??= {})[k];
                // "attr:<prop>": null removes the attr however it was set, so the component's default shows
                const attrs = (l.props as { attrs?: Record<string, unknown> })
                  .attrs;
                if (k.startsWith("attr:") && attrs) delete attrs[k.slice(5)];
              } else (l.props ??= {})[k] = v as never;
            }
          if (x.start !== undefined) l.start = x.start;
          if (x.end !== undefined) l.end = x.end;
          if (x.dur !== undefined) {
            // dur is a part's length in a sequence, or how long an attached element lasts; anywhere else nothing reads it
            const inSequence = (
              els: Layer[] | undefined,
              seq: boolean | undefined,
            ): boolean | undefined => {
              for (const e of els ?? []) {
                if (e.id === x.element) return !!seq || !!e.attach;
                const r = inSequence(e.elements, e.sequence);
                if (r !== undefined) return r;
              }
              return undefined;
            };
            if (!inSequence(d.elements, d.sequence))
              throw new Error(
                `"${x.element}" is not in a sequence, so dur would change nothing: set its start and end (and move the shots after it)`,
              );
            l.dur = x.dur;
          }
          if (x.motion === null) delete l.motion;
          else if (x.motion !== undefined) l.motion = x.motion;
          if (x.keyframes)
            for (const [prop, stops] of Object.entries(
              x.keyframes as Record<
                string,
                { t: number | string; v: unknown; ease?: unknown }[] | null
              >,
            )) {
              l.anim = (l.anim ?? []).filter((g) => g.prop !== prop);
              if (!stops?.length) continue;
              const at = (s: { t: number | string }) =>
                typeof s.t === "number"
                  ? s.t
                  : Number(toFrame(ctx, i, s.t)) /
                    ctx.project.compiled({ composition: i.composition }).meta
                      .fps;
              if (stops.length === 1)
                l.anim.push({
                  prop,
                  to: stops[0]!.v as never,
                  at: at(stops[0]!),
                });
              for (let k = 1; k < stops.length; k++) {
                const a = stops[k - 1]!,
                  b = stops[k]!;
                const e =
                  b.ease ?? "{md.sys.motion.spring.standard.spatial.default}";
                // a bezier [x1, y1, x2, y2], as an editor's speed curve, spans the time to its stop (the segment's dur)
                const ease = Array.isArray(e) ? { bezier: e } : e;
                l.anim.push({
                  prop,
                  from: a.v as never,
                  to: b.v as never,
                  at: at(a),
                  dur: +(at(b) - at(a)).toFixed(3),
                  ease: ease as never,
                });
              }
            }
          if (!l.anim?.length) delete l.anim;
        }
        // order and into last, so the edits above find each element where it was
        for (const x of each) {
          if (x.order === undefined && x.into === undefined) continue;
          const f = MG.findElement(d, x.element)!;
          if (x.into !== undefined) {
            if (
              x.into === x.element ||
              (x.into &&
                MG.isGroup(f.el) &&
                MG.findElement({ elements: f.el.elements }, x.into))
            )
              throw new Error(`"${x.element}" cannot go into itself`);
            f.list.splice(f.index, 1);
            listOf(d, x.into).push(f.el);
            continue;
          }
          const ls = f.list,
            k = f.index;
          const to =
            x.order === "front"
              ? ls.length - 1
              : x.order === "back"
                ? 0
                : Math.max(
                    0,
                    Math.min(
                      ls.length - 1,
                      k + (x.order === "forward" ? 1 : -1),
                    ),
                  );
          const [el] = ls.splice(k, 1);
          ls.splice(to, 0, el!);
        }
      });
      return {
        elements: each.map((x) => {
          const f = MG.findElement(doc, x.element);
          return {
            element: x.element,
            ...(f?.el.name !== undefined ? { name: f.el.name } : {}),
            path: f?.path,
            props: f?.el.props,
            start: f?.el.start,
            end: f?.el.end,
            motion: f?.el.motion,
            anim: f?.el.anim,
          };
        }),
        ...(ran ? { script: ran } : {}),
      };
    },
  },
  {
    name: "set_keyframe",
    fr: "FR1",
    description:
      'Add a keyframe segment to an element, or update the one with the same prop and index. "at" is the time from the element\'s start: seconds, "12f" or "1b"; it snaps to a whole frame. ease must be a {md.sys.motion.spring.*} token. Prefer set_motion with a named preset: a hand-keyed move is a review finding.',
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "element", "prop", "to", "at"],
      properties: {
        composition: S.composition,
        element: { type: "string", description: "The element id" },
        prop: {
          type: "string",
          description: "The prop to move, e.g. x, opacity, scale",
        },
        from: { description: "Value at the start of the segment" },
        to: { description: "Value at its end" },
        at: S.time,
        ease: {
          type: "string",
          default: "{md.sys.motion.spring.standard.spatial.default}",
          description: "A spring token",
        },
        index: {
          type: "integer",
          minimum: 0,
          description:
            "Update this segment (index in the element's anim) instead of adding one",
        },
      },
    },
    run: (ctx, i) =>
      mutateComposition(ctx, i.composition, (d) => {
        const l = elementOf(d, i.element);
        l.anim = l.anim || [];
        const seg = {
          prop: i.prop,
          ...(i.from !== undefined ? { from: i.from } : {}),
          to: i.to,
          at: i.at,
          ease: i.ease || "{md.sys.motion.spring.standard.spatial.default}",
        };
        if (i.index !== undefined) {
          if (!l.anim[i.index])
            throw new Error(`no segment ${i.index} on ${i.element}`);
          l.anim[i.index] = seg;
        } else l.anim.push(seg);
      }),
  },
  // ------------------------------------------------------------------ review (HITL)
  {
    name: "set_motion",
    idempotent: true,
    fr: "FR1",
    description:
      "Set an element's motion presets, or several elements' at once with elements: motion: [{ use, at, by? }] (use: a preset from search kind preset; at: from the element's start, seconds, \"12f\" or \"1b\"; by: how far, replacing the preset's relative distance). It replaces the element's list, and the asset's; [] means no preset motion, null goes back to the asset's.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        element: { type: "string", description: "The element id" },
        motion: MOTION_LIST,
        elements: {
          type: "array",
          description:
            "Several elements in one change, instead of element and motion",
          items: {
            type: "object",
            required: ["element", "motion"],
            properties: { element: { type: "string" }, motion: MOTION_LIST },
          },
        },
      },
    },
    run: (ctx, i) => {
      const each: { element: string; motion: Layer["motion"] | null }[] =
        i.elements ??
        (i.element && i.motion !== undefined
          ? [{ element: i.element, motion: i.motion }]
          : []);
      if (!each.length)
        throw new Error(
          "set_motion takes element and motion, or elements: [{ element, motion }]",
        );
      return mutateComposition(ctx, i.composition, (d) => {
        for (const x of each) {
          const l = elementOf(d, x.element);
          if (x.motion === null) delete l.motion;
          else l.motion = x.motion;
        }
      });
    },
  },
  {
    name: "stagger_layers",
    fr: "FR1",
    description:
      'Start several elements one after another, the way Anime.js stagger() does: each element\'s first motion preset starts at `at` plus `each` seconds per step of distance from where the wave starts (from: first, last, center, edges, random, an index in elements, or [x, y] as fractions of the box they fill). Distance is measured on the frame, so a grid of cards waves out in rings from the centre; ease (a named curve, "in(2)", "out(3)") bends the spread, seed fixes random. Returns each element\'s new start (whole frames). Elements the wave starts together (mirrored cards) get allow.together, so motion/stagger knows it is meant.',
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "elements", "each"],
      properties: {
        composition: S.composition,
        elements: {
          type: "array",
          items: { type: "string" },
          minItems: 2,
          description: "Element ids, in order (first and last follow it)",
        },
        at: {
          type: "number",
          minimum: 0,
          description:
            "Seconds from the start of the composition the first element is in that the wave starts (default: the earliest start now)",
        },
        each: {
          type: "number",
          exclusiveMinimum: 0,
          maximum: 1,
          description: "Seconds per step",
        },
        from: {
          oneOf: [
            { enum: ["first", "last", "center", "edges", "random"] },
            { type: "integer", minimum: 0 },
            {
              type: "array",
              items: { type: "number" },
              minItems: 2,
              maxItems: 2,
            },
          ],
        },
        ease: {
          type: "string",
          description: "A named curve that bends the spread",
        },
        seed: { type: "integer", minimum: 1 },
      },
    },
    run: (ctx, i) => {
      const c = ctx.project.compiled(target(i));
      const compiled = (i.elements as string[]).map((id) => {
        const k = MG.layerOf(c, id);
        if (!k) throw new Error(`element "${id}" not found`);
        return k;
      });
      // one clock for the wave: the composition the first element is in; each element's own times count from its start
      const zero = MG.groupOf(c, compiled[0].group)!.start;
      const assets = ctx.project.assets();
      const out: { element: string; at: number; frame: number }[] = [];
      mutateComposition(ctx, i.composition, (d) => {
        const ls = (i.elements as string[]).map((id) => elementOf(d, id));
        const motions = ls.map((l) =>
          structuredClone(
            l.motion ?? (l.use ? assets[l.use]?.motion : undefined) ?? [],
          ),
        );
        const bare = ls.filter((_, j) => !motions[j].length).map((l) => l.id);
        if (bare.length)
          throw new Error(
            `no motion preset on ${bare.join(", ")}: give each element an entrance with edit_elements (motion) first`,
          );
        const points = ls.map((_l, j): [number, number] => {
          const p = compiled[j].props;
          const n = (k: string) =>
            Number(MG.resolve(p[k] as any, c.tokens)) || 0;
          return [n("x") + n("w") / 2, n("y") + n("h") / 2];
        });
        // starts land on whole frames ("12f"), as everything that renders does
        const fps = c.meta.fps;
        const secs = (t: unknown) =>
          typeof t === "string" && /^\d+f$/.test(t)
            ? parseInt(t) / fps
            : Number(t) || 0;
        const off = compiled.map((k) => k.start - zero);
        const base =
          i.at ?? Math.min(...motions.map((m, j) => off[j] + secs(m[0].at)));
        const delays = MG.staggerDelays(points, {
          each: i.each,
          from: i.from,
          ease: i.ease,
          seed: i.seed,
        });
        ls.forEach((l, j) => {
          const f = Math.round((base + delays[j]) * fps);
          motions[j][0].at = `${f - Math.round(off[j] * fps)}f`;
          l.motion = motions[j];
          out.push({ element: l.id, at: +(f / fps).toFixed(3), frame: f });
        });
        // mirrored layers of one wave start together on purpose: say so where motion/stagger reads it
        ls.forEach((l, j) => {
          const twin = out.some((o, k) => k !== j && o.frame === out[j].frame);
          if (twin)
            l.allow = {
              ...l.allow,
              together: `one stagger wave from ${JSON.stringify(i.from ?? "first")}`,
            };
          else if (l.allow?.together) {
            const { together: _, ...rest } = l.allow;
            l.allow = Object.keys(rest).length ? rest : undefined;
          }
        });
      });
      return out;
    },
  },
  {
    name: "pick_variant",
    fr: "FR1",
    description:
      "A person compared variants and picked one (Anime.js keeps versions to switch between; here the choice is taste): the picked composition is marked good and every other one bad, on the same element (or nested composition) when given (else the whole composition), each mark naming what it was compared with. They become cases like any mark, so after a few picks distill can say what the person keeps choosing. Make the variants first as separate compositions (copies with one thing changed: a curve, a stagger, a timing).",
    mutates: true,
    input: {
      type: "object",
      required: ["variants", "pick"],
      properties: {
        variants: {
          type: "array",
          items: S.composition,
          minItems: 2,
          description: "The compositions compared",
        },
        pick: {
          ...S.composition,
          description: "The one the person chose (one of variants)",
        },
        element: {
          type: "string",
          description:
            "The element or nested composition compared (same id in every variant)",
        },
        note: {
          type: "string",
          minLength: 1,
          description: "Why, in the person's words",
        },
        still: {
          type: "boolean",
          default: false,
          description: "Render the judged frame next to each mark",
        },
      },
    },
    run: async (ctx, i) => {
      const variants = [...new Set(i.variants as string[])];
      if (!variants.includes(i.pick))
        throw new Error(`pick "${i.pick}" is not one of the variants`);
      for (const v of variants) ctx.project.get("compositions", v);
      const mark = OPERATIONS.find((o) => o.name === "mark_example")!;
      const scope = i.element ? "element" : "composition";
      const others = variants.filter((v) => v !== i.pick);
      const out = [];
      for (const v of variants) {
        const good = v === i.pick;
        const said = good
          ? `picked over ${others.join(", ")}`
          : `${i.pick} was picked over this`;
        out.push(
          await mark.run(ctx, {
            verdict: good ? "good" : "bad",
            scope,
            composition: v,
            ...(i.element ? { element: i.element } : {}),
            note: i.note ? `${i.note} (${said})` : said,
            tags: ["variant"],
            still: i.still ?? false,
            clip: false,
          }),
        );
      }
      return out;
    },
  },
  {
    name: "list_notes",
    fr: "FR7",
    description:
      "The review notes on one composition, each with its id, time, element (if it is on one), text, author, verdict and status. Before changing a composition read trail instead: it adds what each fix changed and the person's verdict on it. search finds feedback across every composition.",
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        status: {
          enum: ["open", "resolved"],
          description: "Only open or only resolved notes (default: both)",
        },
      },
    },
    positional: ["composition"],
    run: (ctx, i) => {
      ctx.project.get("compositions", i.composition);
      return notesOf(ctx.project, i.composition).filter(
        (n) => !i.status || (n.status || "open") === i.status,
      );
    },
  },
  {
    name: "add_note",
    fr: "FR7",
    description:
      'Leave a review note at a moment, or on a stretch from t to `to` (and optionally an element, several elements, or a track). People write here; agents read open notes and fix them. Returns the note with its id: reply_note adds to its thread, resolve_note closes it. verdict "good" or "bad" makes the note a case of the person\'s taste: distill turns good and bad cases into rules.',
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "t", "text"],
      properties: {
        composition: S.composition,
        t: S.t,
        to: {
          type: "number",
          minimum: 0,
          description:
            "End of the stretch the note is about (seconds); leave out for one moment.",
        },
        text: {
          type: "string",
          minLength: 1,
          description: "What the note says",
        },
        element: {
          type: "string",
          description: "The element (or nested composition) the note is about",
        },
        elements: {
          type: "array",
          items: { type: "string" },
          description:
            "The elements it is about, when several were picked together",
        },
        track: {
          type: "string",
          description:
            "The track it is about: an asset name (every element showing it) or an inline element id",
        },
        author: {
          type: "string",
          default: "human",
          description: "Who wrote it",
        },
        refines: {
          type: "string",
          description:
            "The id of a vaguer note or example this one makes precise (an agent naming the asset a person meant)",
        },
        about: {
          type: "string",
          description:
            "The id of the change (commit) this feedback is about: a person writing on a step of the history",
        },
        verdict: {
          enum: ["good", "bad"],
          description: "good: keep doing this; bad: never again",
        },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Words to group notes by",
        },
        scores: {
          type: "object",
          additionalProperties: { type: "integer", minimum: 1, maximum: 5 },
          description:
            "Scores on the library's dimensions (1 to 5), by dimension id",
        },
        phrases: {
          type: "array",
          items: { type: "string" },
          description: "Ids of reusable feedback phrases this note uses",
        },
      },
    },
    run: (ctx, i) => {
      const c = ctx.project.compiled({ composition: i.composition });
      // its clock: the element's it is about, else the nested composition on screen at t
      const on = i.element
        ? (MG.layerOf(c, i.element) ?? MG.groupOf(c, i.element))
        : MG.groupAtTime(c, i.t);
      if (!on)
        throw new Error(`element "${i.element}" is not in ${i.composition}`);
      const elements: string[] = [...new Set((i.elements ?? []) as string[])];
      for (const l of elements)
        if (!MG.layerOf(c, l) && !MG.groupOf(c, l))
          throw new Error(`element "${l}" is not in ${i.composition}`);
      if (i.track && !trackElements(ctx.project, i.composition, i.track).length)
        throw new Error(
          `no element in ${i.composition} is on track "${i.track}"`,
        );
      const t = +i.t.toFixed(3);
      const to =
        i.to !== undefined && i.to > i.t ? +i.to.toFixed(3) : undefined;
      // where it sits is the composition's it is in, not the film's: it follows that composition when it moves, and
      // knows the version it was said about, so a later change shows it may be out of date
      const e: Example = {
        id:
          "n" + Date.now().toString(36) + crypto.randomBytes(1).toString("hex"),
        scope: to !== undefined ? "range" : "frame",
        composition: i.composition,
        ...(i.element ? { layer: i.element } : {}),
        ...(elements.length ? { layers: elements } : {}),
        ...(i.track ? { track: i.track } : {}),
        t,
        ...(to !== undefined ? { from: t, to } : {}),
        note: i.text,
        author: i.author || "human",
        status: "open",
        ...(i.verdict ? { verdict: i.verdict } : {}),
        tags: i.tags ?? [],
        ...(i.scores && Object.keys(i.scores).length
          ? { scores: i.scores }
          : {}),
        ...(i.phrases?.length ? { phrases: i.phrases } : {}),
        ...(i.refines ? { refines: i.refines } : {}),
        ...(i.about ? { about: history.get(ctx.project, i.about).id } : {}),
        createdAt: new Date().toISOString(),
        snapshot: undefined,
        anchor: {
          offset: +(i.t - on.start).toFixed(3),
          version: history.checkpoint(ctx.project),
          ...(i.element ? {} : { in: (on as { id: string }).id }),
        },
      };
      delete e.snapshot;
      new Library(ctx.project).save(e);
      return asNote(e);
    },
  },
  {
    name: "features",
    fr: "FR3",
    description:
      "What can be measured about an element (or every element of a composition nested in this one): its entrance (preset, time, time after the cut, spring, overshoot, settle, peak speed, distance), text (size at 1080p, length, split, stagger, typing rate), blur peak, press, its colour (color.*: OKLCH lightness, chroma, hue and family, distance from the brand colours, a text's contrast against what is behind it) and place (layout.*: distance to the frame edge and to its nearest neighbour, how far off the nearest alignment line, area), and the composition it is in (transition in and out, length, background, hue families, strongest chroma, fill, visual balance, margin, type scale). Taste rules and cases speak in these names; search kind feature explains the colour and layout ones.",
    input: {
      type: "object",
      required: ["composition"],
      properties: { composition: S.composition, element: S.element },
    },
    positional: ["composition"],
    run: (ctx, i) => {
      const c = ctx.project.compiled({ composition: i.composition });
      return measuredOf(c, i.element);
    },
  },
  {
    name: "list_features",
    fr: "FR3",
    description:
      'Turn vague feedback into something measurable. Lists the colour and layout features (what each measures, its unit, how to make variants that differ in it alone); with words (the person\'s feedback, e.g. "颜色有点土", "太挤了"), also the features those words point at, strongest first, so the agent can ask which one the person means, make two or three variants that change only that, record the pick with pick_variant, and after a few picks propose the rule distill finds. With composition (and element), each listed feature carries its current values there.',
    input: {
      type: "object",
      properties: {
        words: {
          type: "string",
          description: "The person's feedback, in their words",
        },
        composition: S.composition,
        element: S.element,
      },
    },
    positional: ["words"],
    run: (ctx, i) => {
      const measured = i.composition
        ? measuredOf(
            ctx.project.compiled({ composition: i.composition }),
            i.element,
          )
        : [];
      const known = [
        ...new Set([
          ...DESIGN_FEATURES.map((f) => f.name),
          ...measured.flatMap((m) => Object.keys(m.features)),
        ]),
      ];
      const now = (name: string) => {
        const at = measured.filter((m) => m.features[name] !== undefined);
        if (!at.length) return {};
        // a feature of the composition once per composition, an element's per element
        const whole = name.startsWith("composition.");
        const seen = new Set<string>();
        return {
          now: at
            .filter((m) => {
              const k = whole ? m.in : `${m.in}/${m.element}`;
              return !seen.has(k) && !!seen.add(k);
            })
            .map((m) =>
              whole
                ? { in: m.in, value: m.features[name] }
                : { element: m.element, value: m.features[name] },
            ),
        };
      };
      const info = (name: string) => {
        const f = DESIGN_FEATURES.find((x) => x.name === name);
        if (!f) return {};
        const { name: _, ...rest } = f;
        return rest;
      };
      return {
        ...(i.words
          ? {
              pointedAt: suggestFeatures(i.words, known).map((x) => ({
                ...x,
                ...info(x.feature),
                ...now(x.feature),
              })),
            }
          : {}),
        features: DESIGN_FEATURES.map((f) => ({ ...f, ...now(f.name) })),
      };
    },
  },
  {
    name: "cases",
    fr: "FR3",
    description:
      "Every good and bad case in the project (notes with a verdict, and the library's marks), each measured at its element in the features taste rules use. distill proposes rules from these same cases; read cases to see the evidence behind one.",
    input: { type: "object", properties: {} },
    run: (ctx) => allCases(ctx),
  },
  {
    name: "distill",
    fr: "FR3",
    description:
      "Propose taste rules from the good and bad cases: for each measured feature, a bound every bad case breaks and no good case does (a max or min halfway between, or the names to avoid), ranked by how many cases back it. Proposals are not applied; accept_rule writes one into TASTE.md. Rules TASTE.md already has for a feature are not proposed again.",
    input: {
      type: "object",
      properties: {
        min_support: { type: "integer", minimum: 2, default: 2 },
        limit: { type: "integer", minimum: 1, default: 10 },
      },
    },
    run: (ctx, i) => {
      const cases = allCases(ctx);
      return {
        cases: {
          good: cases.filter((x) => x.verdict === "good").length,
          bad: cases.filter((x) => x.verdict === "bad").length,
        },
        proposals: distill(
          cases,
          ctx.project.taste().rules,
          i.min_support || 2,
        ).slice(0, i.limit || 10),
      };
    },
  },
  {
    name: "accept_rule",
    idempotent: true,
    fr: "FR3",
    mutates: true,
    description:
      "Write a taste rule into TASTE.md (rules:), replacing one with the same id: usually a proposal from distill, as is or adjusted. It must still hold for its own cases (each bad value breaks it, no good one does); CI keeps checking that.",
    input: {
      type: "object",
      required: ["rule"],
      properties: {
        rule: {
          type: "object",
          description:
            "{ id, feature, max? | min? | not? | only?, where?: { type }, severity?, because?, cases? }",
        },
      },
    },
    run: (ctx, i) => {
      const rule = checkRule(i.rule);
      if (typeof rule === "string")
        throw new Error(`not a taste rule: ${rule}`);
      const broken = regressions(rule);
      if (broken.length)
        throw new Error(
          `the rule contradicts its own cases: ${broken.join("; ")}`,
        );
      writeRule(ctx.project.dir, rule);
      return { rule, file: "TASTE.md" };
    },
  },
  {
    name: "check_lint_rule",
    fr: "FR3",
    description:
      "Check a code rule the agent wrote with its own file tools: lint/<id>.ts, a module that does `export default { description, severity?, frames?, themes?, check(x) }` written as plain JavaScript (no type annotations or imports: the web version runs it untranspiled, and everything it needs comes in x), for what a bound on one feature cannot say (a share of the frame, a relation between elements, a pixel measure). check gets x.doc (the compiled composition), x.groups (the composition itself, with an empty id, and the compositions nested in it, each with its elements), x.features(element) (every feature taste rules use; a nested composition's id gives its own), x.box(element), x.color (oklch, deltaE, contrast, family; a colour is a hex string or a pixel [r, g, b] from at) and, with frames: true, x.frames: the middle frame of each shot painted (light, or themes), with width, height, RGBA data and at(x, y) in composition pixels. It returns [{ message, fix?, element?, t?, severity? }], reported as project/<id> on every composition and asset lint checks; guard_example proves one catches a bad example. With id: loads the file and runs it on every composition, and answers with what it finds on each now (with render, also the rules that read frames), or fails with why it does not load or run. Without id: every code rule and whether it loads.",
    input: {
      type: "object",
      properties: {
        id: {
          type: "string",
          pattern: "^[a-z0-9][a-z0-9-]{0,63}$",
          description: "Rule id: lint/<id>.ts",
        },
        render: {
          type: "boolean",
          default: false,
          description: "Also paint frames for a rule that reads pixels",
        },
      },
    },
    positional: ["id"],
    run: async (ctx, i) => {
      if (!i.id)
        return (await codeRules(ctx.project)).map((r) =>
          "error" in r
            ? { id: r.id, error: r.error }
            : {
                id: r.id,
                description: r.description,
                severity: r.severity,
                frames: r.frames,
              },
        );
      const file = ruleFile(ctx.project, i.id);
      if (!fs.existsSync(file))
        throw new Error(`no code rule "${i.id}": write lint/${i.id}.ts first`);
      try {
        const rule = await loadRule(file);
        const found: Record<string, unknown[]> = {};
        for (const n of ctx.project.list("compositions")) {
          if (n.startsWith("zz-example-")) continue;
          const tg = { composition: n };
          const hits = await runCodeRules(
            ctx,
            tg,
            ctx.project.compiled(tg),
            !!i.render,
            [rule],
          );
          const broken = hits.find((h) => / failed: /.test(h.message));
          if (broken) throw new Error(`${broken.message} (on ${n})`);
          found[n] = hits;
        }
        return {
          id: rule.id,
          file: rel(ctx, file),
          description: rule.description,
          severity: rule.severity,
          frames: rule.frames,
          found,
        };
      } catch (e) {
        throw new Error(
          `lint/${i.id}.ts does not work yet: ${(e as Error).message.split("\n")[0]}`,
        );
      }
    },
  },
  {
    name: "delete_lint_rule",
    destructive: true,
    fr: "FR3",
    mutates: true,
    description:
      "Delete a code rule: lint/<id>.ts goes, so lint and ci stop reporting project/<id>. Bad examples it guarded become open lessons again (check_examples lists them) and need another guard. The deletion is a commit: restore brings it back.",
    input: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "The rule id (lint/<id>.ts)" },
      },
    },
    positional: ["id"],
    run: (ctx, i) => {
      const file = ruleFile(ctx.project, i.id);
      if (!fs.existsSync(file)) throw new Error(`no code rule "${i.id}"`);
      fs.rmSync(file);
      forget(ctx.project, { kind: "rule", name: i.id });
      return { removed: i.id };
    },
  },
  {
    name: "read_item",
    fr: "FR1",
    description:
      'A library item that is text, as the Studio shows it in a document tab (an agent reads the files with its own file tools instead): a rule (a taste rule as a page: what it measures, its bound, why, its cases and where it fires now; a code rule as its source), a skill (its SKILL.md), a file in a linked codebase (code by id "<codebase>/<path>", up to 256 KB), a project component\'s source (component by its tag), or one element of a composition as written (element by id "<composition>#<element>": a code element\'s page as HTML, an element showing a project component as that component\'s source, any other element as its JSON). Returns { kind, name, title, format: markdown | code, language?, text, path? }.',
    input: {
      type: "object",
      required: ["kind", "name"],
      properties: {
        kind: { enum: ["rule", "skill", "code", "component", "element"] },
        name: { type: "string", minLength: 1 },
      },
    },
    positional: ["kind", "name"],
    run: async (ctx, i) => {
      const LANG: Record<string, string> = {
        ts: "typescript",
        tsx: "tsx",
        js: "javascript",
        jsx: "jsx",
        mjs: "javascript",
        json: "json",
        css: "css",
        html: "html",
        yml: "yaml",
        yaml: "yaml",
        py: "python",
        rs: "rust",
        swift: "swift",
        kt: "kotlin",
        go: "go",
        sh: "bash",
        toml: "toml",
      };
      const langOf = (f: string) =>
        LANG[path.extname(f).slice(1).toLowerCase()] ?? "";
      if (i.kind === "skill") {
        const k = ctx.chats.skills().find((x) => x.name === i.name);
        if (!k) throw new Error(`no skill "${i.name}"`);
        return {
          kind: "skill",
          name: k.name,
          title: "/" + k.name,
          format: "markdown",
          text: `${k.description ? `> ${k.description}\n\n` : ""}${k.body}\n`,
        };
      }
      if (i.kind === "element") {
        // the element as the composition writes it, not compiled: what a person or an agent would change; a project
        // component's element opens at the component's source
        const parts = i.name.split("#");
        const comp = parts[0],
          layerId = parts[parts.length - 1];
        if (parts.length < 2 || !comp)
          throw new Error(
            `an element is named "<composition>#<element>", not "${i.name}"`,
          );
        const f = MG.findElement(
          ctx.project.get("compositions", comp),
          layerId,
        );
        if (!f) throw new Error(`no element "${layerId}" in "${comp}"`);
        const l = f.el;
        // an element that shows the project's own component opens at its source, where what it draws is written
        const own =
          l.type === "component"
            ? componentFiles(ctx.project.dir, String(l.props?.tag ?? "")).source
            : null;
        if (own)
          return {
            kind: "component",
            name: i.name,
            title: `<${l.props!.tag}>`,
            format: "code",
            language: langOf(own),
            text: fs.readFileSync(own, "utf8"),
            path: rel(ctx, own),
          };
        const html =
          l.type === "code" && typeof l.props?.html === "string"
            ? l.props.html
            : null;
        return {
          kind: "element",
          name: i.name,
          title: layerId,
          format: "code",
          language: html === null ? "json" : "html",
          text: html ?? JSON.stringify(l, null, 2),
          path: `compositions/${comp}.json · ${layerId}`,
        };
      }
      if (i.kind === "component") {
        const f = componentFiles(ctx.project.dir, i.name);
        if (!f.source)
          throw new Error(
            `no project component "${i.name}" (search kind component)`,
          );
        return {
          kind: "component",
          name: i.name,
          title: `<${i.name}>`,
          format: "code",
          language: langOf(f.source),
          text: fs.readFileSync(f.source, "utf8"),
          path: rel(ctx, f.source),
        };
      }
      if (i.kind === "code") {
        const { codebase, path: rel } = splitCodeId(
          codebases(ctx.project.config),
          i.name,
        );
        const f = inside(codebase, rel);
        if (!fs.existsSync(f) || fs.statSync(f).isDirectory())
          throw new Error(`"${i.name}" is not a file`);
        if (fs.statSync(f).size > 256 * 1024)
          throw new Error(`"${i.name}" is over 256 KB: open it in an editor`);
        const text = fs.readFileSync(f, "utf8");
        const md = /\.(md|markdown|mdx)$/i.test(f);
        return {
          kind: "code",
          name: i.name,
          title: path.basename(f),
          format: md ? "markdown" : "code",
          ...(md ? {} : { language: langOf(f) }),
          text,
          path: f,
        };
      }
      const taste = ctx.project.taste();
      const r = taste.rules.find(
        (x) => x.id === i.name.replace(/^(rule:)?(taste|project)\//, ""),
      );
      if (!r) {
        // a built-in lint rule (layout/collision) is not a library item: lookup opens its doc
        if (i.name.includes("/") && !/^(rule:)?(taste|project)\//.test(i.name))
          throw new Error(
            `"${i.name}" is one of MOGA's built-in lint rules, not the project's: open it with lookup { ref: "rule:${i.name.replace(/^rule:/, "")}" }`,
          );
        const file = ruleFile(
          ctx.project,
          i.name.replace(/^(rule:)?(taste|project)\//, ""),
        );
        if (!fs.existsSync(file)) throw new Error(`no rule "${i.name}"`);
        return {
          kind: "rule",
          name: i.name,
          title: i.name,
          format: "code",
          language: "typescript",
          text: fs.readFileSync(file, "utf8"),
          path: rel(ctx, file),
        };
      }
      // a taste rule as a page: what it wants, why, the cases it must keep telling apart, and where it fires now
      const cell = (v: unknown) =>
        String(v).replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
      const lines = [
        `# ${r.id}`,
        "",
        r.because ? `${r.because}\n` : "",
        `- **量什么**：\`${r.feature}\``,
        `- **边界**：${boundOf(r).slice(r.feature.length).trim()}`,
        `- **严重程度**：${r.severity}`,
        `- **写在**：${taste.ruleFrom[r.id] === "style" ? `风格 ${taste.style.name}` : "TASTE.md"}`,
        `- **lint**：\`taste/${r.id}\``,
        "",
      ];
      const cs = r.cases ?? [];
      if (cs.length)
        lines.push(
          "## 来自这些例子",
          "",
          "| 例子 | 判断 | 当时的值 |",
          "| --- | --- | --- |",
          ...cs.map(
            (k) =>
              `| ${cell(k.id)} | ${k.verdict === "good" ? "好" : "不好"} | ${cell(k.value)} |`,
          ),
          "",
        );
      const hits: string[] = [];
      for (const n of ctx.project.list("compositions")) {
        if (n.startsWith("zz-example-")) continue;
        for (const x of checkRules(ctx.project.compiled({ composition: n }), [
          r,
        ]))
          hits.push(
            `| ${cell(n)} | ${cell(x.layer ?? "")} | ${cell(x.message)} |`,
          );
      }
      lines.push(
        "## 现在在哪里报问题",
        "",
        ...(hits.length
          ? ["| 合成 | 元素 | 问题 |", "| --- | --- | --- |", ...hits]
          : ["没有：每个合成都符合这条规则。"]),
        "",
      );
      return {
        kind: "rule",
        name: r.id,
        title: r.id,
        format: "markdown",
        text: lines
          .filter((l, k) => l !== "" || lines[k - 1] !== "")
          .join("\n"),
      };
    },
  },
  {
    name: "resolve_note",
    idempotent: true,
    fr: "FR7",
    description:
      "Mark a review note fixed, saying what was changed: the answer joins the note's thread with the change that made the fix (commit; default the latest change), and the note waits for the person's review_note.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "id"],
      properties: {
        composition: S.composition,
        id: { type: "string" },
        resolution: { type: "string" },
        commit: { type: "string" },
      },
    },
    run: (ctx, i) =>
      onNote(ctx, i.composition, i.id, (note) => {
        const commit = i.commit ?? history.head(ctx.project)?.id;
        const by = commitOf(ctx, "resolve_note", {}).author.kind;
        note.thread = [
          ...(note.thread || []),
          {
            author: by,
            text: i.resolution || "改好了",
            at: new Date().toISOString(),
            ...(commit ? { commit } : {}),
          },
        ];
        Object.assign(note, {
          status: "resolved",
          review: "waiting",
          ...(i.resolution ? { resolution: i.resolution } : {}),
        });
      }),
  },
  {
    name: "set_note_status",
    fr: "FR7",
    description:
      "A person marks a piece of feedback on a composition (a note or a good / bad mark) handled, or open again: handled ones leave the preview and the timeline unless shown.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "id", "status"],
      properties: {
        composition: S.composition,
        id: { type: "string" },
        status: { enum: ["open", "resolved"] },
      },
    },
    run: (ctx, i) =>
      onNote(ctx, i.composition, i.id, (note) => {
        Object.assign(note, {
          status: i.status,
          ...(i.status === "resolved" ? fixOf(note) : {}),
        });
      }),
  },
  {
    name: "note",
    fr: "FR7",
    description:
      "Write on a review note. Without id: leave a new note at a moment t of a composition, or on a stretch t to `to`, optionally about an element, several elements or a track, with a verdict (good: keep doing this; bad: never again). With id: add text to that note's thread (a follow-up, a question, why something was done); with resolve, mark it fixed, text saying what was changed (it joins the thread with the change that made the fix, commit; default the latest), and the note waits for the person's review. search kind note lists notes; trail reads their threads.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        id: {
          type: "string",
          description:
            "A note to answer or resolve; leave out to leave a new one",
        },
        text: {
          type: "string",
          minLength: 1,
          description:
            "What the note or the reply says; with resolve, what was changed",
        },
        resolve: {
          type: "boolean",
          description: "With id: mark the note fixed",
        },
        commit: {
          type: "string",
          description:
            "With resolve: the change that made the fix (default the latest)",
        },
        t: S.t,
        to: {
          type: "number",
          minimum: 0,
          description: "End of the stretch a new note is about (seconds)",
        },
        element: {
          type: "string",
          description:
            "The element (or nested composition) a new note is about",
        },
        elements: {
          type: "array",
          items: { type: "string" },
          description:
            "The elements it is about, when several were picked together",
        },
        track: {
          type: "string",
          description:
            "The track it is about: an asset name or an inline element id",
        },
        verdict: { enum: ["good", "bad"] },
        tags: { type: "array", items: { type: "string" } },
        refines: {
          type: "string",
          description:
            "The id of a vaguer note or example this one makes precise",
        },
      },
    },
    run: (ctx, i) => {
      if (i.id && i.resolve)
        return OPS.resolve_note!.run(ctx, {
          composition: i.composition,
          id: i.id,
          resolution: i.text,
          commit: i.commit,
        });
      if (i.id) {
        if (!i.text) throw new Error("give text: the reply");
        return OPS.reply_note!.run(ctx, {
          composition: i.composition,
          id: i.id,
          text: i.text,
        });
      }
      if (i.t === undefined || !i.text)
        throw new Error(
          "a new note takes t and text (or give id to answer one)",
        );
      const { id: _id, resolve: _r, commit: _c, ...add } = i;
      return OPS.add_note!.run(ctx, add);
    },
  },
  {
    name: "reply_note",
    fr: "FR7",
    description:
      "Add to a note's thread: a follow-up, a question, or why something was done.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "id", "text"],
      properties: {
        composition: S.composition,
        id: { type: "string", description: "Note id" },
        text: { type: "string", minLength: 1, description: "The reply" },
      },
    },
    run: (ctx, i) =>
      onNote(ctx, i.composition, i.id, (note) => {
        note.thread = [
          ...(note.thread || []),
          {
            author: commitOf(ctx, "reply_note", {}).author.kind,
            text: i.text,
            at: new Date().toISOString(),
          },
        ];
      }),
  },
  {
    name: "review_note",
    fr: "FR7",
    description:
      "The person's verdict on a fix. accepted: the note is done, and what its fixes changed is kept (each value with the one it replaced); an agent can no longer set those back. not_fixed: the note opens again, and text says what is still wrong.",
    mutates: true,
    input: {
      type: "object",
      required: ["composition", "id", "verdict"],
      properties: {
        composition: S.composition,
        id: { type: "string" },
        verdict: { enum: ["accepted", "not_fixed"] },
        text: { type: "string" },
      },
    },
    run: (ctx, i) =>
      onNote(ctx, i.composition, i.id, (note) => {
        if (i.text)
          note.thread = [
            ...(note.thread || []),
            { author: "person", text: i.text, at: new Date().toISOString() },
          ];
        if (i.verdict === "accepted")
          Object.assign(note, {
            status: "resolved",
            review: "accepted",
            keep: keepOf(ctx.project, i.composition, note.thread || []),
            ...fixOf(note),
          });
        else Object.assign(note, { status: "open", review: "rejected" });
      }),
  },
  {
    name: "trail",
    fr: "FR7",
    description:
      "Read this before changing a composition: every note as a thread (what the person said, what each fix changed field by field, their verdict, follow-ups) and the values accepted fixes set. Move forward from it: do not undo an earlier fix on your own; when the person asks for an older value, do it.",
    input: {
      type: "object",
      required: ["composition"],
      properties: { composition: S.composition },
    },
    positional: ["composition"],
    run: (ctx, i) => trail(ctx.project, i.composition),
  },
  // ------------------------------------------------------------------ timeline and the library
  {
    name: "timeline",
    fr: "FR1",
    description:
      'Read a composition along its time, read-only. With t (seconds, "80f" or "4b"; or a list of times), or with element alone (then half-way through its time): what is on screen, each element with its box, center and four corners in composition pixels, where it sits in the frame (place: top-left … center … bottom-right) and its margin to each edge, the nested composition it is in and the asset it shows; element also gives that element in full (props, keyframes, motion) with its JSON Patch path. With t and to: every element seen in that stretch, when it is first and last on screen and where it went (boxTo). Without either: the nested compositions with their times and tracks (every element showing the same asset) with when each part is on screen, judged examples and review notes. region keeps elements overlapping a rectangle. One call usually answers where something is and how far to move it.',
    input: {
      type: "object",
      properties: {
        composition: S.composition,
        asset: S.asset,
        reference: S.reference,
        t: {
          anyOf: [
            S.time,
            { type: "array", items: S.time, minItems: 1, maxItems: 20 },
          ],
          description: "A time, or a list of times: what is on screen then",
        },
        to: { ...S.time, description: "End of a stretch from t" },
        element: {
          type: "string",
          description: "Also read this element (or nested composition) in full",
        },
        region: {
          type: "object",
          required: ["x", "y", "w", "h"],
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            w: { type: "number" },
            h: { type: "number" },
          },
          description:
            "Only elements overlapping this rectangle, in composition pixels",
        },
      },
    },
    positional: ["composition", "t"],
    run: async (ctx, i) => {
      const whole =
        i.element && i.composition
          ? OPS.get_composition!.run(ctx, {
              name: i.composition,
              element: i.element,
            })
          : undefined;
      // an element alone: where it sits half-way through its time on screen, so one call answers "where is it"
      if (i.t === undefined && i.element && i.composition && whole) {
        const c = ctx.project.compiled(target(i));
        const part =
          c.groups.flatMap((g) => g.layers).find((l) => l.id === i.element) ??
          c.groups.find((g) => g.id === i.element);
        if (part) i.t = +((part.start + part.end) / 2).toFixed(3);
      }
      if (i.t !== undefined) {
        const seen = (await OPS.elements_at!.run(ctx, {
          ...(i.composition
            ? { composition: i.composition }
            : { asset: i.asset }),
          t: i.t,
          ...(i.to !== undefined ? { to: i.to } : {}),
          ...(i.region ? { region: i.region } : {}),
        })) as Record<string, any>;
        const c = ctx.project.compiled(target(i));
        const placed = (r: Record<string, any>) => ({
          ...r,
          elements: (r.elements as Record<string, any>[]).map((e) =>
            withPlace(e, c.meta.width, c.meta.height),
          ),
        });
        const out = Array.isArray(seen) ? seen.map(placed) : placed(seen);
        return whole
          ? {
              size: { width: c.meta.width, height: c.meta.height },
              at: out,
              element: whole,
            }
          : Array.isArray(out)
            ? out
            : { size: { width: c.meta.width, height: c.meta.height }, ...out };
      }
      if (i.reference) {
        // a reference is pixels: one track, the whole video, with the marks made on it
        const r = probeReference(ctx.project.dir, i.reference);
        return {
          composition: null,
          asset: null,
          reference: r.path,
          duration: r.duration,
          fps: r.fps,
          width: r.width,
          height: r.height,
          compositions: [],
          tracks: [
            {
              track: r.name,
              asset: null,
              composition: null,
              type: "video",
              parts: [{ in: "", element: r.name, start: 0, end: r.duration }],
            },
          ],
          examples: new Library(ctx.project)
            .examples({ reference: r.path })
            .map(({ snapshot: _s, ...e }) => e),
          notes: [],
        };
      }
      needTarget(i);
      const c = ctx.project.compiled(target(i));
      const raw: Doc | null = i.composition
        ? MG.migrate(ctx.project.get("compositions", i.composition))
        : null;
      const tracks = new Map<
        string,
        {
          track: string;
          asset: string | null;
          composition: string | null;
          type: string;
          component?: string;
          parts: {
            in: string;
            element: string;
            name?: string;
            start: number;
            end: number;
          }[];
        }
      >();
      // a component element drawing one of the project's own components says which: it can be packed (pack_component)
      const own = new Set(
        readProjectComponents(ctx.project.dir).components.map((x) => x.tag),
      );
      for (const g of c.groups)
        for (const l of g.layers) {
          const rawLayer = raw ? MG.findElement(raw, l.id)?.el : undefined;
          const key = rawLayer ? trackOf(rawLayer) : l.id;
          const nested =
            l.type === "composition" && typeof l.props.composition === "string"
              ? l.props.composition
              : null;
          const tag =
            l.type === "component" &&
            typeof l.props.tag === "string" &&
            own.has(l.props.tag)
              ? l.props.tag
              : undefined;
          const t = tracks.get(key) || {
            track: key,
            asset: l.use ?? null,
            composition: nested,
            type: l.type,
            ...(tag ? { component: tag } : {}),
            parts: [],
          };
          t.parts.push({
            in: g.id,
            element: l.id,
            ...(l.name !== undefined ? { name: l.name } : {}),
            start: +l.start.toFixed(3),
            end: +l.end.toFixed(3),
          });
          tracks.set(key, t);
        }
      const examples = new Library(ctx.project).examples(
        i.composition ? { composition: i.composition } : { asset: i.asset },
      );
      return {
        composition: i.composition ?? null,
        asset: i.asset ?? null,
        reference: null,
        duration: +MG.duration(c).toFixed(3),
        fps: c.meta.fps,
        width: c.meta.width,
        height: c.meta.height,
        compositions: c.groups
          .filter((g) => g.parent !== null)
          .map((g) => ({
            id: g.id,
            parent: g.parent,
            start: +g.start.toFixed(3),
            end: +g.end.toFixed(3),
            transition: g.transition?.type ?? "cut",
          })),
        // the top element first, as an editor or Figma lists them: a composition draws its elements in order, the last on top
        tracks: [...tracks.values()].reverse(),
        examples: examples.map(({ snapshot: _s, ...e }) => e),
        // every piece of feedback, comments and marks alike, where it sits now
        notes: i.composition
          ? placeNotes(
              ctx,
              i.composition,
              c,
              notesOf(ctx.project, i.composition),
            )
          : [],
        // a copy taken from another project says where from
        from:
          (i.composition
            ? ctx.project.get("compositions", i.composition).meta?.from
            : ctx.project.get("assets", i.asset!).from) ?? null,

        ...(whole ? { element: whole } : {}),
      };
    },
  },
  {
    name: "mark_example",
    fr: "FR1",
    description:
      "Record a judgement as an example: verdict good (an exemplar to reuse) or bad (a failure that must not come back, checked like a failing test). scope says what is judged: composition, range (from/to), frame (t, optionally a circled region in composition pixels and the elements in it), track (an asset name, or an element id for an inline element), element (an element, or a nested composition as a whole; from/to narrows it to part of the element's time, kept on the film's clock and as local seconds on the element's own), asset, or reference (a video under media/: from/to or t in its seconds, optionally a region in its own pixels; a good one says which part is worth copying). @names in the note are kept as mentions. A snapshot of exactly what was judged is kept, and the frame is rendered next to it unless still=false.",
    mutates: true,
    input: {
      type: "object",
      required: ["verdict", "scope"],
      properties: {
        verdict: { enum: ["good", "bad"] },
        scope: {
          enum: [
            "composition",
            "range",
            "frame",
            "track",
            "element",
            "asset",
            "reference",
          ],
        },
        composition: S.composition,
        asset: S.asset,
        reference: S.reference,
        track: { type: "string" },
        element: {
          type: "string",
          description:
            "With scope element: the element or nested composition judged",
        },
        t: S.t,
        from: S.t,
        to: S.t,
        region: {
          type: "object",
          required: ["x", "y", "w", "h"],
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            w: { type: "number", exclusiveMinimum: 0 },
            h: { type: "number", exclusiveMinimum: 0 },
          },
          description:
            "The circled part of the frame, in composition pixels (a reference: in its own pixels)",
        },
        elements: {
          type: "array",
          items: { type: "string" },
          description: "Elements inside the region",
        },
        note: {
          type: "string",
          minLength: 1,
          description:
            "What is good or bad about it, in a sentence (may be left out when phrases say it)",
        },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "e.g. typing, cursor-click, transition",
        },
        scores: S.scores,
        phrases: S.phrases,
        mentions: {
          type: "array",
          items: { type: "string" },
          description: "Who it is addressed to; @names in the note are added",
        },
        refines: {
          type: "string",
          description:
            "The id of a vaguer note or example this one makes precise (an agent naming the asset a person meant)",
        },

        author: { type: "string", default: "human" },
        still: {
          type: "boolean",
          default: true,
          description: "Render the judged frame next to the example",
        },
        clip: {
          type: "boolean",
          description:
            "Keep the judged stretch as a small MP4 and a strip of frames (good or bad), rendered after the mark is saved. Default: on for a stretch (not a single frame) whenever still is on",
        },
      },
    },
    run: async (ctx, i) => {
      const lib = new Library(ctx.project);
      // kept as the library keeps it: an element is a layer there
      const { still, clip, phrases: said, element, elements, ...rest } = i;
      if (rest.scope === "element") rest.scope = "layer";
      if (element !== undefined) rest.layer = element;
      if (elements !== undefined) rest.layers = elements;
      if (rest.region && rest.scope !== "frame" && rest.scope !== "reference")
        throw new Error("a region belongs to a frame: use scope frame with t");
      rest.scores = checkScores(ctx.project, rest.scores);
      if (!rest.scores) delete rest.scores;
      if (!rest.note && !said?.length)
        throw new Error("say what is good or bad: a note, or phrases");
      if (said?.length) {
        const used = usePhrases(ctx.project, said, {
          verdict: rest.verdict,
          tags: rest.tags,
        });
        rest.phrases = used.ids;
        rest.tags = [...new Set([...(rest.tags ?? []), ...used.tags])];
        rest.note ??= used.texts.join("；");
      }
      const e: Example = lib.make(rest as Parameters<Library["make"]>[0]);
      if (still !== false && e.scope === "reference") {
        const t =
          e.t ?? (e.from !== undefined ? (e.from + (e.to ?? e.from)) / 2 : 0);
        e.still = rel(
          ctx,
          referenceFrame(
            ctx.project.dir,
            e.reference!,
            t,
            lib.stillPath(e.id),
            { region: e.region },
          ),
        );
      } else if (still !== false) {
        const tg: Target =
          e.scope === "asset"
            ? { asset: e.asset! }
            : { composition: e.composition! };
        const c = ctx.project.compiled(tg);
        const sc =
          e.scope === "layer" && e.layer
            ? MG.groupOf(c, e.layer === "main" ? "" : e.layer)
            : undefined;
        const t =
          e.t ??
          (e.from !== undefined
            ? ((e.from ?? 0) + (e.to ?? e.from)) / 2
            : sc
              ? (sc.start + sc.end) / 2
              : (c.frames - 1) / c.meta.fps);
        const frame = Math.min(c.frames - 1, Math.round(t * c.meta.fps));
        const [f] = await ctx.renderer.stills(tg, [frame], {
          outDir: path.join(ctx.outDir, "tmp", "examples"),
        });
        const out = lib.stillPath(e.id);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.copyFileSync(f.file, out);
        e.still = rel(ctx, out);
      }
      lib.save(e);
      if (clip ?? still !== false) keepClip(ctx, e);
      const { snapshot: _s, ...shown } = e;
      return shown;
    },
  },
  {
    name: "list_examples",
    fr: "FR1",
    description:
      "Judged examples, oldest first, without their snapshots. Each has an address: where it sits as one path (teaser/endcard/logo, teaser@5s-10s#x,y,w,h, asset:botCard, media/ref.mov@1.5s-3s). open=true: bad ones no rule guards yet and good ones not reused yet. get_example reads one with its snapshot and frame; check_examples tests the bad ones against their rules.",
    input: {
      type: "object",
      properties: {
        verdict: {
          enum: ["good", "bad"],
          description: "Only good or only bad ones",
        },
        composition: S.composition,
        asset: S.asset,
        reference: S.reference,
        open: { type: "boolean", description: "Only open lessons" },
        dimension: {
          type: "string",
          description:
            "Only marks scored on this dimension (search kind dimension), between min and max",
        },
        min: {
          type: "integer",
          minimum: 1,
          maximum: 5,
          description: "Lowest score on dimension",
        },
        max: {
          type: "integer",
          minimum: 1,
          maximum: 5,
          description: "Highest score on dimension",
        },
        phrase: {
          type: "string",
          description:
            "Only marks that say this phrase (its id, search kind phrase)",
        },
      },
    },
    run: (ctx, i) =>
      new Library(ctx.project).examples(i).map(({ snapshot: _s, ...e }) => e),
  },
  {
    name: "rate_example",
    fr: "FR1",
    description:
      "Add scores, reusable phrases, tags or a note to a judged example after the fact, e.g. scoring it on a dimension defined later. Scores merge (a dimension set again is replaced); phrases and tags are added.",
    mutates: true,
    input: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string" },
        scores: S.scores,
        phrases: S.phrases,
        tags: { type: "array", items: { type: "string" } },
        note: { type: "string", minLength: 1 },
      },
    },
    positional: ["id"],
    run: (ctx, i) => {
      const lib = new Library(ctx.project);
      const e = lib.example(i.id);
      const scores = checkScores(ctx.project, i.scores);
      if (scores) e.scores = { ...e.scores, ...scores };
      if (i.tags?.length) e.tags = [...new Set([...e.tags, ...i.tags])];
      if (i.phrases?.length) {
        const used = usePhrases(ctx.project, i.phrases, {
          verdict: e.verdict,
          tags: e.tags,
        });
        e.phrases = [...new Set([...(e.phrases ?? []), ...used.ids])];
        e.tags = [...new Set([...e.tags, ...used.tags])];
      }
      if (i.note) e.note = i.note;
      lib.save(e);
      const { snapshot: _s, ...shown } = e;
      return shown;
    },
  },
  {
    name: "list_dimensions",
    fr: "FR1",
    description:
      "The dimensions this library judges along (e.g. 可读性, 节奏, 品牌感), each scored 1 to 5 on marks, with how many marks are scored on it and their mean.",
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const all = new Library(ctx.project).examples();
      return dimensions(ctx.project).map((d) => {
        const v = all
          .map((e) => e.scores?.[d.id])
          .filter((x): x is number => x !== undefined);
        return {
          ...d,
          scored: v.length,
          mean: v.length
            ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)
            : null,
        };
      });
    },
  },
  {
    name: "set_dimension",
    fr: "FR1",
    description:
      'Define or change a dimension to score marks on, for the whole library, e.g. { id: "可读性", description: "文字能不能一眼读完", scale: { "1": "读不完", "5": "一眼读完" } }.',
    mutates: true,
    input: {
      type: "object",
      required: ["id"],
      properties: {
        id: {
          type: "string",
          description: "Short and stable: letters, digits, _ and -",
        },
        name: { type: "string" },
        description: { type: "string" },
        scale: {
          type: "object",
          additionalProperties: { type: "string" },
          description: "What 1 and 5 (and steps between) mean",
        },
      },
    },
    positional: ["id"],
    run: (ctx, i) =>
      setDimension(ctx.project, {
        id: i.id,
        name: i.name ?? i.id,
        description: i.description,
        scale: i.scale,
      }),
  },
  {
    name: "remove_dimension",
    fr: "FR1",
    description:
      "Stop scoring on a dimension. Scores already given stay on the marks.",
    mutates: true,
    input: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    },
    positional: ["id"],
    run: (ctx, i) => (removeDimension(ctx.project, i.id), { removed: i.id }),
  },
  {
    name: "list_phrases",
    fr: "FR1",
    description:
      "Reusable feedback phrases (e.g. 画面太简陋), most used first: every word of q must be in the text, tags or dimension; tag lists the phrases that go with a tag. Use one by passing its id (or text) in phrases on mark_example.",
    input: {
      type: "object",
      properties: {
        q: { type: "string", description: "Words to look for" },
        tag: { type: "string", description: "Only phrases with this tag" },
        verdict: {
          enum: ["good", "bad"],
          description: "Only phrases for good or for bad",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 200,
          default: 20,
          description: "Most phrases to return",
        },
      },
    },
    positional: ["q"],
    run: (ctx, i) => findPhrases(ctx.project, i),
  },
  {
    name: "set_phrase",
    fr: "FR1",
    description:
      "Edit a reusable phrase: its text, the verdict and dimension it speaks to, and the tags it goes with. Marks keep linking to it by id.",
    mutates: true,
    input: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string" },
        text: { type: "string", minLength: 1 },
        verdict: { enum: ["good", "bad"] },
        dimension: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
    },
    run: (ctx, i) =>
      setPhrase(ctx.project, i as Parameters<typeof setPhrase>[1]),
  },
  {
    name: "search",
    fr: "FR1",
    description:
      'Find or list anything in brief, each hit with a ref to open with lookup. q: words in any language, all must match (full-text; Chinese also by pinyin, 卡片 as "kapian"); without q, every item of kind. kind: composition, asset, reference (videos), media, feedback (comments, findings, good/bad marks), note (a composition\'s review notes), template, phrase, rule, commit (history), token (resolved values), preset (motion presets), component, package, skill, style, feature, dimension, plugin, codebase, code (files in linked codebases), site, project, computer_file (on this computer, to import), hub_package (MOGA Hub). filter: that kind\'s options, e.g. {verdict: "bad", open: true} for feedback, {status: "open"} for note, {role: "enter"} for preset, {type: "color"} for token, {missing: true} for reference, {outdated: true} for package. folder: what is filed in a library folder. #tag in q keeps tagged hits; 可读性<=2 keeps marks scored so.',
    input: {
      type: "object",
      properties: {
        q: { type: "string", description: 'Words, e.g. "button bad", "卡片"' },
        kind: {
          anyOf: [
            { enum: ALL_SEARCH_KINDS },
            { type: "array", items: { enum: ALL_SEARCH_KINDS } },
          ],
          description:
            "One kind, or a list of kinds (default: the project's own things)",
        },
        filter: { type: "object", description: "Options of that kind" },
        composition: {
          type: "string",
          description: "Only things in or about this composition",
        },
        folder: { type: "string", description: 'Library folder ("" the top)' },
        tag: {
          type: "string",
          description: "Keep hits with this tag (as #tag in q)",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 500,
          description: "Most results (default 20 with q, all without)",
        },
      },
    },
    positional: ["q"],
    run: async (ctx, i) => {
      const asked: string[] = i.kind === undefined ? [] : [i.kind].flat();
      // a library folder: what browse shows there
      if (i.folder !== undefined)
        return OPS.browse!.run(ctx, {
          folder: i.folder,
          deep: !!(i.q || i.tag),
          ...(asked.length
            ? {
                kind: asked.filter((k) =>
                  (KINDS as readonly string[]).includes(k),
                ),
              }
            : {}),
          ...(i.q ? { q: i.q } : {}),
          ...(i.tag ? { tag: i.tag } : {}),
        });
      // kinds another operation lists: always for those the index does not hold, and for indexed ones a filter asks of
      const indexed = new Set<string>([...SEARCH_KINDS, "feedback"]);
      const listed = asked.filter(
        (k) =>
          LISTS[k] &&
          (!indexed.has(k) || (i.filter && Object.keys(i.filter).length)),
      );
      const out: unknown[] = [];
      for (const k of listed) out.push(...(await listKind(ctx, k, i)));
      const rest = asked.filter((k) => !listed.includes(k));
      if (asked.length && !rest.length) return out;
      if (asked.length) i.kind = rest;
      i.q = i.q ?? "";
      const lib = new Library(ctx.project);
      // #tag in the words, or tag: hits with that tag
      const tagged = [...String(i.q).matchAll(/(?:^|\s)#(\S+)/gu)].map((m) =>
        m[1]!.toLowerCase(),
      );
      if (i.tag) tagged.push(String(i.tag).toLowerCase());
      i.q = String(i.q).replace(/(?:^|\s)#\S+/gu, " ");
      const verdictWords: Record<string, "good" | "bad"> = {
        good: "good",
        bad: "bad",
        好: "good",
        不好: "bad",
        正例: "good",
        反例: "bad",
      };
      const words = String(i.q).toLowerCase().split(/\s+/).filter(Boolean);
      const verdict = words.map((w) => verdictWords[w]).find(Boolean);
      // 可读性<=2, 节奏>=4, readability=3: marks scored that way on a dimension
      const cmp = words
        .map((w) => /^(.+?)(<=|>=|=|<|>)([1-5])$/u.exec(w))
        .filter((m): m is RegExpExecArray => !!m);
      const terms = words.filter(
        (w) => !verdictWords[w] && !cmp.some((m) => m[0] === w),
      );
      const okScore = (sc?: Record<string, number>) =>
        cmp.every(([, d, op, n]) => {
          const v = Object.entries(sc ?? {}).find(
            ([k]) => k.toLowerCase() === d,
          )?.[1];
          if (v === undefined) return false;
          return op === "<="
            ? v <= +n
            : op === ">="
              ? v >= +n
              : op === "<"
                ? v < +n
                : op === ">"
                  ? v > +n
                  : v === +n;
        });
      const said = new Map(phrases(ctx.project).map((f) => [f.id, f.text]));
      type Hit = {
        kind: string;
        id: string;
        title: string;
        address: string;
        detail?: string;
        verdict?: string;
        tags?: string[];
        scores?: Record<string, number>;
        ref?: string;
        /** More words it is found by, not shown. */
        words?: string[];
      };
      // feedback is what refs call an example (feedback:<id>)
      const kinds =
        i.kind === undefined
          ? null
          : new Set<string>(
              [i.kind]
                .flat()
                .map((k: string) => (k === "feedback" ? "example" : k)),
            );
      const want = (k: string) => !kinds || kinds.has(k);
      // what an agent wrote down after looking (describe): found by its words, shown in the hit's one line
      const described = readDescriptions(ctx.project);
      const said_ = (ref: string) => {
        const d = descriptionOf(ctx.project, ref, described);
        return { line: describedLine(d), words: describedWords(d) };
      };
      const all: Hit[] = [
        ...ctx.project.list("compositions").map((n) => {
          const d = ctx.project.get("compositions", n) as Doc & {
            meta?: { title?: string };
          };
          const ds = said_(`composition:${n}`);
          // its own words, always as it is now: element ids, text, the media, components and compositions it uses
          const own = MG.docLayers(d).flatMap(({ layer: l }) => {
            const p = (l.props ?? {}) as Record<string, unknown>;
            return [
              l.id,
              l.name,
              l.use,
              p.text,
              p.src,
              p.tag,
              p.composition,
            ].filter((x): x is string => typeof x === "string");
          });
          return {
            kind: "composition",
            id: n,
            title: d.meta?.title ?? n,
            address: n,
            ...(ds.line ? { detail: ds.line } : {}),
            words: [...ds.words, ...own],
          };
        }),
        ...Object.entries(ctx.project.assets()).map(([n, a]) => {
          const ds = said_(`asset:${n}`);
          return {
            kind: "asset",
            id: n,
            title: n,
            address: `asset:${n}`,
            detail: `${a.type} · ${ds.line || (a.description ?? "")}`,
            words: ds.words,
          };
        }),
        ...listReferences(ctx.project.dir, ctx.project.config.references).map(
          (r) => {
            const ds = said_(`media:${r.path}`);
            return {
              kind: "reference",
              id: r.path,
              title: r.name,
              address: mediaRef(ctx.project.dir, r.path),
              detail: `${r.duration} s · ${r.width}×${r.height}${ds.line ? " · " + ds.line : " · not described yet"}`,
              words: ds.words,
            };
          },
        ),
        ...listMedia(ctx.project.dir).map((m) => {
          const ds = said_(`media:${m.path}`);
          return {
            kind: "media",
            id: m.path,
            title: m.name,
            address: mediaRef(ctx.project.dir, m.path),
            detail: `${m.kind}${ds.line ? " · " + ds.line : m.kind === "subtitle" ? "" : " · not described yet"}`,
            words: ds.words,
          };
        }),
        // every piece of feedback: comments and findings as well as marks
        ...lib.examples({ all: true }).map((e) => ({
          kind: "example",
          id: e.id,
          title: e.note,
          address: e.address!,
          verdict: e.verdict,
          tags: [
            ...e.tags,
            ...(e.mentions ?? []).map((m) => "@" + m),
            ...(e.phrases ?? []).map((f) => said.get(f) ?? f),
          ],
          detail: [e.layer, e.track, e.asset, ...(e.layers ?? [])]
            .filter(Boolean)
            .join(" "),
          ...(e.scores ? { scores: e.scores } : {}),
        })),
        ...phrases(ctx.project).map((f) => ({
          kind: "phrase",
          id: f.id,
          title: f.text,
          address: `phrase:${f.id}`,
          detail: `用过 ${f.uses} 次${f.dimension ? ` · ${f.dimension}` : ""}`,
          tags: f.tags,
          ...(f.verdict ? { verdict: f.verdict } : {}),
        })),
        ...lib
          .templates()
          .map((t) => ({
            kind: "template",
            id: t.name,
            title: t.name,
            address: `template:${t.name}`,
            detail: `${t.kind} · ${t.description}`,
          })),
        // rules and the history only when asked for, or for words: a bare palette query is about the project's things
        ...(want("rule") && (kinds || terms.length || tagged.length)
          ? refs
              .rules(ctx)
              .map((r) => ({
                kind: "rule",
                id: r.id,
                title: r.title,
                address: r.ref,
                detail: r.summary,
                tags: r.tags,
              }))
          : []),
        ...(want("commit") && (kinds || terms.length)
          ? history
              .commits(ctx.project)
              .reverse()
              .map((c) => ({
                kind: "commit",
                id: c.id,
                title: c.message,
                address: `commit:${c.id}`,
                detail: [
                  c.at.slice(0, 16).replace("T", " "),
                  c.op,
                  ...(c.feedback ?? []).map((f) => `feedback:${f}`),
                  ...(c.basis ?? []),
                ].join(" "),
                tags: [c.author.kind, c.op],
              }))
          : []),
      ];
      // the ref a hit is opened with (lookup) and named by on a change (basis)
      const refOf = (h: Hit) =>
        h.kind === "example"
          ? `feedback:${h.id}`
          : h.kind === "composition"
            ? `composition:${h.id}`
            : h.kind === "reference" || h.kind === "media"
              ? `${h.kind}:${h.id}`
              : h.address;
      const fieldsOf = (h: Hit) => [
        h.id,
        h.title,
        h.address,
        h.detail ?? "",
        ...(h.tags ?? []),
        ...(h.words ?? []),
      ];
      // a word inside the name, title or address counts for more than one inside the detail or a tag
      const score = (h: Hit) => {
        let s = 0;
        for (const w of terms)
          s += Math.max(
            ...fieldsOf(h).map((f, k) => {
              const v = textScore(f, w);
              return k >= 3 && v === 2 ? 1 : v;
            }),
          );
        return s || 1;
      };
      const keyOf = (h: Hit) => `${h.kind}:${h.id}`;
      const hasTags = (h: Hit) =>
        tagged.every((t) =>
          (h.tags ?? []).some(
            (x) => x.toLowerCase() === t || x.toLowerCase() === "@" + t,
          ),
        );
      const found = await matching(
        ctx.project.dir,
        all.map((h) => ({ key: keyOf(h), fields: fieldsOf(h) })),
        terms,
      );
      const inComposition = (h: Hit) =>
        !i.composition ||
        h.address === i.composition ||
        h.address.startsWith(i.composition + "/") ||
        h.address.startsWith(i.composition + "@");
      return [
        ...out,
        ...all
          .filter((h) => found.has(keyOf(h)) && inComposition(h))
          .filter(
            (h) =>
              want(h.kind) &&
              hasTags(h) &&
              (!verdict || h.verdict === verdict) &&
              (!cmp.length || (h.kind === "example" && okScore(h.scores))),
          )
          // in brief: a title and one line, so a page of hits stays small; lookup has the rest
          .map((full) => {
            const { words: _, ...h } = full;
            return {
              ...h,
              ref: refOf(h),
              title: refs.brief(h.title, 80),
              ...(h.detail ? { detail: refs.brief(h.detail, 240) } : {}),
              score: score(full),
            };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, i.limit ?? 20),
      ];
    },
  },
  {
    name: "list_references",
    fr: "FR1",
    description:
      "Reference videos under media/: path, duration, fps and size, with the ids of the marks made on them (good: worth copying; bad: avoid). A mark says which seconds and which part of the frame; read it with get_example, look with reference_frame.",
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const marks = new Library(ctx.project)
        .examples()
        .filter((e) => e.reference);
      return listReferences(ctx.project.dir, ctx.project.config.references).map(
        (r) => ({
          ...r,
          good: marks
            .filter((e) => e.reference === r.path && e.verdict === "good")
            .map((e) => e.id),
          bad: marks
            .filter((e) => e.reference === r.path && e.verdict === "bad")
            .map((e) => e.id),
        }),
      );
    },
  },
  {
    name: "link_reference",
    fr: "FR1",
    description:
      'Use a video where it already is on disk as a reference, without copying it (kept in moga.json "references"). Returns it as search kind reference does, with its id and src ("media:<id>", what a video layer names it by).',
    mutates: true,
    input: {
      type: "object",
      required: ["path"],
      properties: {
        path: { type: "string", description: "Absolute path of the video" },
      },
    },
    positional: ["path"],
    run: (ctx, i) => {
      if (!path.isAbsolute(i.path))
        throw new Error(
          "link a video by its absolute path; videos inside the project need no link",
        );
      const r = probeReference(ctx.project.dir, i.path);
      const f = path.join(ctx.project.dir, "moga.json");
      const cfg = JSON.parse(fs.readFileSync(f, "utf8"));
      cfg.references = [...new Set([...(cfg.references ?? []), r.path])];
      fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
      ctx.project.config.references = cfg.references;
      const id = idOf(ctx.project.dir, r.path)!;
      return { ...r, id, src: `media:${id}` };
    },
  },
  {
    name: "missing_references",
    fr: "FR1",
    description:
      "Linked videos (used where they are on disk, not copied) that are no longer there, moved or deleted, with the compositions whose video elements use each. Point the project at where one is now with relink_reference.",
    input: { type: "object", properties: {} },
    run: (ctx) =>
      (ctx.project.config.references ?? [])
        .map((r) => path.resolve(ctx.project.dir, r))
        .filter((f) => !fs.existsSync(f))
        .map((f) => ({
          path: f,
          name: path.basename(f),
          compositions: ctx.project
            .list("compositions")
            .filter((n) =>
              clipsOf(
                ctx.project.dir,
                ctx.project.get("compositions", n) as Doc,
              ).includes(f),
            ),
        })),
  },
  {
    name: "relink_reference",
    idempotent: true,
    fr: "FR1",
    description:
      "A linked video was moved or renamed: from is the path the project knows it by, to where it is now (absolute). The link and every video element that used from now use to. Returns the video as search kind reference does.",
    mutates: true,
    input: {
      type: "object",
      required: ["from", "to"],
      properties: {
        from: { type: "string", description: "The old absolute path" },
        to: { type: "string", description: "Where the video is now, absolute" },
      },
    },
    positional: ["from", "to"],
    run: async (ctx, i) => {
      if (!path.isAbsolute(i.to))
        throw new Error("to must be an absolute path");
      const from = path.resolve(i.from);
      if (
        !(ctx.project.config.references ?? []).some(
          (r) => path.resolve(ctx.project.dir, r) === from,
        )
      )
        throw new Error(`${i.from} is not a linked video`);
      // the id of the old path now names the new one, so layers that name it by id follow; link_reference gave to an id
      // of its own, which goes
      const known = Object.entries(mediaTable(ctx.project.dir)).find(
        ([, e]) => path.resolve(ctx.project.dir, e.path) === from,
      )?.[0];
      const r = (await registry.run(
        "link_reference",
        { path: path.resolve(i.to) },
        ctx,
      )) as Reference & { id: string; src: string };
      if (known && known !== r.id) {
        forgetMedia(ctx.project.dir, r.id);
        moved(ctx.project.dir, known, r.path);
        Object.assign(r, { id: known, src: `media:${known}` });
      }
      const f = path.join(ctx.project.dir, "moga.json");
      const cfg = JSON.parse(fs.readFileSync(f, "utf8"));
      cfg.references = (cfg.references as string[]).filter(
        (x) => path.resolve(ctx.project.dir, x) !== from,
      );
      fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
      ctx.project.config.references = cfg.references;
      for (const n of ctx.project.list("compositions"))
        if (
          clipsOf(
            ctx.project.dir,
            ctx.project.get("compositions", n) as Doc,
          ).includes(from)
        )
          mutateComposition(ctx, n, (d) => {
            for (const { layer: l } of MG.docLayers(d, false))
              if (
                l.type === "video" &&
                path.isAbsolute(String(l.props?.src)) &&
                path.resolve(String(l.props!.src)) === from
              )
                l.props!.src = r.path;
          });
      return r;
    },
  },
  {
    name: "move_media",
    fr: "FR1",
    description:
      'Rename a file under media/ or move it to another folder there, as an editor files its footage: every element names it by its id ("media:<id>"), so nothing that uses it changes. to is its new path in the project (media/brand/logo.png), or a folder ending in / (media/brand/) to keep its name. A file moved on disk outside MOGA is found again by itself; a linked video that moved is relink_reference. Returns { id, src, from, to }.',
    mutates: true,
    input: {
      type: "object",
      required: ["media", "to"],
      properties: {
        media: {
          type: "string",
          description:
            'The file: "media:<id>" (search kind media, its address) or its path',
        },
        to: {
          type: "string",
          description: "Its new path under media/, or a folder ending in /",
        },
      },
    },
    positional: ["media", "to"],
    run: (ctx, i) => {
      const dir = ctx.project.dir;
      const ref = MEDIA_REF.exec(i.media);
      const id = ref ? ref[1] : idOf(dir, i.media);
      const from = id === undefined ? undefined : pathOf(dir, id);
      if (id === undefined || from === undefined)
        throw new Error(
          `${i.media} is not a file of this project (search kind media lists them)`,
        );
      if (path.isAbsolute(from))
        throw new Error(
          `media:${id} is a linked video at ${from}: move it on disk, then relink_reference`,
        );
      const want = String(i.to).replace(/^\//, "");
      const to = path
        .normalize(
          want.endsWith("/") ? path.join(want, path.basename(from)) : want,
        )
        .split(path.sep)
        .join("/");
      if (!to.startsWith("media/") || to.includes(".."))
        throw new Error(`to is a path under media/ (${i.to})`);
      if (to === from) return { id, src: `media:${id}`, from, to };
      if (path.extname(to).toLowerCase() !== path.extname(from).toLowerCase())
        throw new Error(`keep the extension: ${path.extname(from)}`);
      const f = path.join(dir, to);
      if (fs.existsSync(f)) throw new Error(`${to} exists already`);
      // a document that still names it by its path names it by its id first (reading it writes that)
      for (const kind of ["compositions", "assets"] as const)
        for (const n of ctx.project.list(kind))
          ctx.project.get(kind as "assets", n);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.renameSync(path.join(dir, from), f);
      moved(dir, id, to);
      // it stays in its library folder, and the marks on a reference video stay on it
      for (const kind of ["media", "reference"] as const)
        renamed(ctx.project, { kind, name: from }, { kind, name: to });
      const lib = new Library(ctx.project);
      for (const e of lib.examples({ all: true }))
        if (e.reference === from) {
          const {
            address: _a,
            gone: _g,
            ...own
          } = e as Example & { address?: string; gone?: boolean };
          lib.save({ ...own, reference: to });
        }
      return { id, src: `media:${id}`, from, to };
    },
  },
  {
    name: "clip_height",
    fr: "FR1",
    description:
      'How tall the short clips kept with feedback are: a mark\'s stretch, and how a kept fix looked. height sets it (480, 720 or 1080; kept in moga.json "clipHeight"); without it, says what it is. Default 720.',
    mutates: true,
    input: {
      type: "object",
      properties: { height: { enum: [...CLIP_HEIGHTS] } },
    },
    positional: ["height"],
    run: (ctx, i) => {
      if (i.height === undefined)
        return { height: clipHeight(ctx), heights: CLIP_HEIGHTS };
      const f = path.join(ctx.project.dir, "moga.json");
      const cfg = JSON.parse(fs.readFileSync(f, "utf8"));
      if (i.height === 720) delete cfg.clipHeight;
      else cfg.clipHeight = i.height;
      fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
      ctx.project.config.clipHeight = cfg.clipHeight;
      return { height: clipHeight(ctx), heights: CLIP_HEIGHTS };
    },
  },
  {
    name: "list_media",
    fr: "FR1",
    description:
      "Pictures, sounds and subtitle files under media/ (videos are search kind reference): path in the project (media/…; an image element's src is it with a leading /), name, kind and size in bytes. These are what a person @-mentions by name in the Studio.",
    input: { type: "object", properties: {} },
    run: (ctx) => listMedia(ctx.project.dir),
  },
  {
    name: "find_media",
    fr: "FR1",
    description:
      "Look for footage, pictures, music or voice files on this computer, to bring in with import_file (path). Searches a folder (default: the home folder) and its subfolders, newest first; query keeps files whose name or folder holds every word; kind keeps one kind. Each result has its absolute path, size in bytes, when it changed, and for videos and sounds their length in seconds, for videos and pictures their width and height.",
    input: {
      type: "object",
      properties: {
        dir: {
          type: "string",
          description:
            "Absolute path of the folder to search (default: the home folder)",
        },
        query: {
          type: "string",
          description:
            'Words the file name or its folders must contain, e.g. "beach drone"',
        },
        kind: { type: "string", enum: ["video", "image", "audio", "subtitle"] },
        limit: { type: "integer", minimum: 1, maximum: 500, default: 50 },
      },
    },
    positional: ["query"],
    run: (_ctx, i) =>
      findMedia(i.dir || os.homedir(), {
        query: i.query,
        kind: i.kind,
        limit: i.limit,
      }),
  },
  {
    name: "import_file",
    fr: "FR1",
    description:
      'Bring a file into the project, by what it is: a folder of code is linked as a codebase (link_codebase); a video given by path is linked where it is, never copied (copy=true copies it; it lists with search kind reference); a video given as data, an image, sound or subtitle file goes under media/ (search kind media lists it); an asset definition (.json: { description, type, props, anim }) becomes an asset of that name, checked as put_asset checks it; a skill (.md with a name and description in its front matter, or a SKILL.md) goes to skills/<name>/SKILL.md, for "/name"; a composition or an asset exported as one file (<name>.moga.zip, export_item zip) is imported as import_item imports it; a component package (.mogapkg, pack_component) as import_package imports it. data is the file\'s bytes in base64, or path an absolute path to copy from. An existing file of that name is kept unless replace=true (the same bytes again import as the file already there). Returns { kind, name, path, id, src } for a media file: an element names it by src ("media:<id>"), which still holds after the file is renamed or moved (move_media, or by hand on disk).',
    mutates: true,
    input: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description:
            "The file name, with its extension (default: the name in path)",
        },
        data: { type: "string", description: "The bytes, base64" },
        path: {
          type: "string",
          description:
            "Or an absolute path on this computer (a file dropped on the Studio): a video is linked where it is, anything else copied",
        },
        copy: {
          type: "boolean",
          default: false,
          description:
            "Copy a video given by path into media/ instead of linking it",
        },
        replace: { type: "boolean", default: false },
      },
    },
    run: async (ctx, i) => {
      if (!i.data && !i.path)
        throw new Error("give the bytes (data) or where the file is (path)");
      if (i.path && !path.isAbsolute(i.path))
        throw new Error("path must be absolute");
      // a folder dropped on the library is a codebase: linked where it is, never copied
      if (
        i.path &&
        !i.data &&
        fs.statSync(i.path, { throwIfNoEntry: false })?.isDirectory()
      ) {
        const c = (await registry.run(
          "link_codebase",
          { path: i.path },
          ctx,
        )) as { name: string; path: string };
        return { kind: "codebase", name: c.name, path: c.path };
      }
      const base = path.basename(i.name ?? i.path);
      if (!/^[^/\\\0]{1,128}$/.test(base) || base.startsWith("."))
        throw new Error(`not a file name: ${i.name}`);
      const stem = base.replace(/\.[^.]+$/, "");
      const ext = path.extname(base).toLowerCase();
      const media = mediaKind(base);
      // a file is named by its id from now on: a layer's src is "media:<id>", which holds wherever the file goes
      // a picture or clip just brought in also says when nothing describes it yet: whoever first looks at it says
      // what it shows (describe), for every later search and every moment picked on it
      const named = (p: string) => {
        const id = idOf(ctx.project.dir, p)!;
        const r = { kind: media, name: base, path: p, id, src: `media:${id}` };
        const fresh =
          (media === "image" || media === "video") &&
          !descriptionOf(ctx.project, r.src);
        return fresh
          ? {
              ...r,
              describe: `not described yet: when you first look at it, say what it shows with describe ${r.src}`,
            }
          : r;
      };
      // a video on this computer is used where it is, as an editor references its footage: nothing is copied (an
      // hour of video is several GB), it plays at once, and an element names it by its id. If it moves,
      // search kind reference with filter {missing: true} says so and relink_reference points the project at it again.
      if (media === "video" && i.path && !i.data && !i.copy) {
        const r = (await registry.run(
          "link_reference",
          { path: path.resolve(i.path) },
          ctx,
        )) as { path: string };
        return named(r.path);
      }
      // anything else on disk (or a video asked to be copied) is copied as it is, never read whole into memory (a
      // Buffer holds at most 2 GiB); on a disk that clones files (APFS, Btrfs, ReFS) the copy is instant and takes no space
      if (media && i.path && !i.data) {
        const f = path.join(ctx.project.dir, "media", base);
        const rel = relPath(ctx.project.dir, f);
        if (fs.existsSync(f) && !i.replace) {
          if (sameBytes(f, i.path)) return named(rel);
          throw new Error(`${rel} exists already (replace=true to replace it)`);
        }
        fs.mkdirSync(path.dirname(f), { recursive: true });
        const tmp = `${f}.part-${process.pid}`;
        // beside the server, which keeps answering while a disk without clones copies gigabytes
        await fs.promises.copyFile(i.path, tmp, fs.constants.COPYFILE_FICLONE);
        fs.renameSync(tmp, f);
        return named(rel);
      }
      const bytes = i.data
        ? Buffer.from(i.data, "base64")
        : fs.readFileSync(i.path);
      const write = (f: string) => {
        // the same file again is the one already there (dropped twice, or onto the composer to talk about it)
        if (fs.existsSync(f) && !i.replace && fs.readFileSync(f).equals(bytes))
          return relPath(ctx.project.dir, f);
        if (fs.existsSync(f) && !i.replace)
          throw new Error(
            `${relPath(ctx.project.dir, f)} exists already (replace=true to replace it)`,
          );
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, bytes);
        return relPath(ctx.project.dir, f);
      };
      if (media) return named(write(path.join(ctx.project.dir, "media", base)));
      if (ext === ".json") {
        const name = stem.replace(/[^A-Za-z0-9_-]/g, "");
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name))
          throw new Error(
            `an asset is named by its file: letters, digits, - and _ (${base})`,
          );
        if (ctx.project.list("assets").includes(name) && !i.replace)
          throw new Error(
            `asset ${name} exists already (replace=true to replace it)`,
          );
        const asset = JSON.parse(bytes.toString("utf8"));
        MG.compile(
          {
            meta: { duration: 1 },
            elements: [{ id: "a", use: name }],
            assets: { [name]: asset },
          } as Doc,
          ctx.project.tokens(),
        );
        ctx.project.put("assets", name, asset);
        return { kind: "asset", name, path: `assets/${name}.json` };
      }
      if (ext === ".md") {
        const text = bytes.toString("utf8");
        const head = /^---\n([\s\S]*?)\n---/.exec(text);
        const named =
          head &&
          /^name:\s*(.+)$/m
            .exec(head[1])?.[1]
            ?.trim()
            .replace(/^['"]|['"]$/g, "");
        const name = (
          named || (stem.toUpperCase() === "SKILL" ? "" : stem)
        ).replace(/^\//, "");
        if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
          throw new Error(
            'a skill needs a name (front matter "name: my-skill", or the file named my-skill.md): lowercase letters, digits and -',
          );
        return {
          kind: "skill",
          name,
          path: write(path.join(ctx.project.dir, "skills", name, "SKILL.md")),
        };
      }
      // a component package (pack_component) comes in as import_package brings it, under its own tag
      if (ext === ".mogapkg") {
        const r = packages.importPackage(ctx.project, bytes, {
          replace: i.replace,
        });
        return { kind: "component", name: r.tag, path: `components/${r.tag}` };
      }
      // a composition or an asset exported as one file (export_item zip) comes in as import_item brings a bundle
      if (base.toLowerCase().endsWith(".moga.zip")) {
        let file = i.path as string | undefined;
        let tmp: string | null = null;
        if (i.data) {
          fs.mkdirSync(os.tmpdir(), { recursive: true });
          tmp = fs.mkdtempSync(path.join(os.tmpdir(), "moga-import-"));
          file = path.join(tmp, base);
          fs.writeFileSync(file, bytes);
        }
        try {
          const r = (await registry.run(
            "import_item",
            { bundle: file },
            ctx,
          )) as { kind: string; name: string };
          const kind = r.kind === "compositions" ? "composition" : "asset";
          return { kind, name: r.name, path: `${r.kind}/${r.name}.json` };
        } finally {
          if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
        }
      }
      throw new Error(
        `MOGA does not know ${ext || "this kind of file"}: a video, image, sound, subtitle, asset (.json), skill (.md), an exported composition or asset (.moga.zip) or a component package (.mogapkg)`,
      );
    },
  },
  {
    name: "remove",
    destructive: true,
    fr: "FR1",
    description:
      "Delete or unlink one thing from the project by kind: a composition, asset, reference video, linked codebase, site, library folder, judged example or code rule (lint/<id>.ts). examples: keep (default) or delete the examples judged on a composition, asset or reference. The same as delete_composition, delete_asset, delete_reference, unlink_codebase, delete_site, remove_folder, remove_example, delete_lint_rule.",
    mutates: true,
    input: {
      type: "object",
      required: ["kind", "id"],
      properties: {
        kind: { enum: Object.keys(REMOVE) },
        id: {
          type: "string",
          description:
            "Its name; a reference by its path, a folder by its path, an example or rule by its id",
        },
        examples: { enum: ["keep", "delete"], default: "keep" },
      },
    },
    positional: ["kind", "id"],
    run: (ctx, i) => {
      const [op, key] = REMOVE[i.kind as keyof typeof REMOVE];
      const withExamples = ["composition", "asset", "reference"].includes(
        i.kind,
      );
      return OPS[op].run(ctx, {
        [key]: i.id,
        ...(withExamples ? { examples: i.examples ?? "keep" } : {}),
      });
    },
  },
  {
    name: "rename",
    fr: "FR1",
    description:
      "Rename a composition, an asset or a project component, as an editor renames a comp: everything that uses it follows (the compositions and assets that nest it, show it or draw it, its library folder, the feedback judged on it, a component package record), so nothing breaks. Returns { kind, from, to, updated: what was rewritten }.",
    mutates: true,
    input: {
      type: "object",
      required: ["kind", "from", "to"],
      properties: {
        kind: { enum: ["composition", "asset", "component"] },
        from: {
          type: "string",
          minLength: 1,
          description: "Its name now (a component by its tag)",
        },
        to: { type: "string", minLength: 1, description: "Its new name" },
      },
    },
    positional: ["kind", "from", "to"],
    run: (ctx, i) => {
      const { kind, from, to } = i as {
        kind: "composition" | "asset" | "component";
        from: string;
        to: string;
      };
      if (from === to) return { kind, from, to, updated: [] };
      const p = ctx.project;
      if (kind === "component") {
        checkTag(to);
        const dir = path.join(componentsDir(p.dir), from);
        if (!fs.existsSync(dir))
          throw new Error(
            `component "${from}" not found (list_components lists them)`,
          );
        if (fs.existsSync(path.join(componentsDir(p.dir), to)))
          throw new Error(`there is already a component "${to}"`);
        fs.renameSync(dir, path.join(componentsDir(p.dir), to));
        const f = path.join(p.dir, "moga.json");
        const cfg = JSON.parse(fs.readFileSync(f, "utf8"));
        if (cfg.packages?.[from]) {
          cfg.packages = Object.fromEntries(
            Object.entries(cfg.packages).map(([k, v]) => [
              k === from ? to : k,
              v,
            ]),
          );
          fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
          (p.config as Record<string, unknown>).packages = cfg.packages;
        }
      } else {
        const plural = kind === "composition" ? "compositions" : "assets";
        p.get(plural as "assets", from); // throws, naming what there is, when there is none
        if (p.list(plural).includes(to))
          throw new Error(
            `there is already ${kind === "asset" ? "an" : "a"} ${kind} "${to}"`,
          );
        p.put(plural, to, p.get(plural as "assets", from));
        p.remove(plural, from);
      }
      // every use of it, at any depth: a composition layer's props.composition, an element's use (and a document's own
      // copy of the asset, by the same name), a component layer's props.tag
      const rewrite = (x: unknown): boolean => {
        if (Array.isArray(x)) return x.map(rewrite).some(Boolean);
        if (!x || typeof x !== "object") return false;
        const o = x as Record<string, any>;
        let hit = false;
        if (kind === "composition" && o.props?.composition === from) {
          o.props.composition = to;
          hit = true;
        }
        if (kind === "asset" && o.use === from) {
          o.use = to;
          hit = true;
        }
        if (
          kind === "asset" &&
          o.assets &&
          typeof o.assets === "object" &&
          !Array.isArray(o.assets) &&
          from in o.assets
        ) {
          o.assets = Object.fromEntries(
            Object.entries(o.assets).map(([k, v]) => [k === from ? to : k, v]),
          );
          hit = true;
        }
        if (
          kind === "component" &&
          o.props?.tag === from &&
          (o.type === "component" || o.use !== undefined)
        ) {
          o.props.tag = to;
          hit = true;
        }
        for (const v of Object.values(o)) if (rewrite(v)) hit = true;
        return hit;
      };
      const updated: string[] = [];
      for (const plural of ["compositions", "assets"] as const)
        for (const n of p.list(plural)) {
          const v = structuredClone(p.get(plural as "assets", n));
          if (!rewrite(v)) continue;
          p.put(plural, n, v);
          updated.push(`${plural.slice(0, -1)}:${n}`);
        }
      renamed(p, { kind, name: from }, { kind, name: to });
      // feedback judged on it stays on it
      if (kind !== "component") {
        const lib = new Library(p);
        for (const e of lib.examples({ all: true }))
          if (e[kind] === from) {
            const {
              address: _a,
              gone: _g,
              ...own
            } = e as Example & { address?: string; gone?: boolean };
            lib.save({ ...own, [kind]: to });
            updated.push(`example:${e.id}`);
          }
      }
      return { kind, from, to, updated };
    },
  },
  {
    name: "delete_composition",
    destructive: true,
    fr: "FR1",
    description:
      'Delete a composition and what was made from it: its renders, previews, sheets and stills under out/. Marks judged on it keep their clip and snapshot and list as gone, unless examples="delete" removes them too.',
    mutates: true,
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: S.composition,
        examples: {
          enum: ["keep", "delete"],
          default: "keep",
          description: "keep: marks judged on it stay; delete: they go too",
        },
      },
    },
    positional: ["name"],
    run: (ctx, i) => {
      ctx.project.get("compositions", i.name); // throws when there is none
      ctx.project.remove("compositions", i.name);
      forget(ctx.project, { kind: "composition", name: i.name });
      return {
        deleted: i.name,
        ...dropMade(ctx, i.name),
        ...dropMarks(ctx, (e) => e.composition === i.name, i.examples),
      };
    },
  },
  {
    name: "delete_asset",
    destructive: true,
    fr: "FR1",
    description:
      'Delete a reusable asset and its previews. Refused while a composition still shows it (the error names them). Marks judged on it keep their clip and snapshot and list as gone, unless examples="delete" removes them too.',
    mutates: true,
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: S.asset,
        examples: { enum: ["keep", "delete"], default: "keep" },
      },
    },
    positional: ["name"],
    run: (ctx, i) => {
      ctx.project.get("assets", i.name);
      const users = ctx.project
        .list("compositions")
        .filter((c) =>
          MG.docLayers(ctx.project.get("compositions", c)).some(
            ({ layer: l }) => l.use === i.name,
          ),
        );
      if (users.length)
        throw new Error(
          `asset "${i.name}" is still shown in ${users.join(", ")}: remove those elements first`,
        );
      ctx.project.remove("assets", i.name);
      forget(ctx.project, { kind: "asset", name: i.name });
      return {
        deleted: i.name,
        ...dropMade(ctx, i.name),
        ...dropMarks(
          ctx,
          (e) => e.asset === i.name && !e.composition,
          i.examples,
        ),
      };
    },
  },
  {
    name: "delete_reference",
    destructive: true,
    fr: "FR1",
    description:
      'Stop using a reference video: a linked one is unlinked (the file on disk is left alone; a link whose file is gone is dropped too), one under media/ is deleted. Marks on it keep their clip and list as gone, unless examples="delete" removes them too.',
    mutates: true,
    input: {
      type: "object",
      required: ["path"],
      properties: {
        path: {
          type: "string",
          description:
            "The reference, e.g. media/ref.mov (search kind reference)",
        },
        examples: {
          enum: ["keep", "delete"],
          default: "keep",
          description:
            "keep: marks on it stay and list as gone; delete: they go too",
        },
      },
    },
    positional: ["path"],
    run: (ctx, i) => {
      const f = path.join(ctx.project.dir, "moga.json");
      const cfg = JSON.parse(fs.readFileSync(f, "utf8"));
      const abs = path.resolve(ctx.project.dir, i.path);
      const linked = (cfg.references ?? []) as string[];
      let how: "unlinked" | "deleted";
      if (linked.some((l) => path.resolve(ctx.project.dir, l) === abs)) {
        cfg.references = linked.filter(
          (l) => path.resolve(ctx.project.dir, l) !== abs,
        );
        fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
        ctx.project.config.references = cfg.references;
        how = "unlinked";
      } else if (
        abs.startsWith(path.join(ctx.project.dir, "media") + path.sep) &&
        fs.existsSync(abs)
      ) {
        fs.rmSync(abs);
        how = "deleted";
      } else
        throw new Error(
          `"${i.path}" is neither a linked reference nor a video under media/`,
        );
      forget(ctx.project, { kind: "reference", name: i.path });
      const same = (r?: string) =>
        !!r && path.resolve(ctx.project.dir, r) === abs;
      return {
        [how]: i.path,
        ...dropMarks(ctx, (e) => same(e.reference), i.examples),
      };
    },
  },
  {
    name: "link_codebase",
    openWorld: true,
    fr: "FR1",
    description:
      'Add the product\'s own source to the library, so videos are built from its real components and design tokens: path links a folder where it is on disk (never copied); url clones a Git repository (shallow, into the MOGA home), and linking the same url again pulls its latest. Kept in moga.json "codebases". Then @ reaches its files and folders, and the agent reads them with its own file tools. Returns what it holds: how many source files, the token files, how many components and styles.',
    mutates: true,
    input: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute path of the folder" },
        url: {
          type: "string",
          description: "Or a Git remote: https://…, ssh://… or git@host:path",
        },
        name: {
          type: "string",
          description:
            "What @ calls it (default: the folder or repository name)",
        },
      },
    },
    positional: ["path"],
    // a clone or a pull comes in before the project's lock is taken; under it the codebase is only listed
    prepare: async (ctx, i) => {
      const url: string | undefined =
        i.url ?? (i.path && isGitUrl(i.path) ? i.path : undefined);
      if (!url) return undefined;
      const all: Codebase[] = ctx.project.config.codebases ?? [];
      const same = all.find((c) => c.url === url);
      const name =
        same?.name ??
        i.name ??
        nameFor(
          repoName(url),
          all.map((c) => c.name),
        );
      checkCodebaseName(name);
      const dir = same?.path ?? cloneDir(name);
      await cloneRepo(url, dir);
      return { name, dir };
    },
    run: (ctx, i, cloned?: { name: string; dir: string }) => {
      // a remote given where a path goes (moga link_codebase https://…) is a remote
      const url: string | undefined =
        i.url ?? (i.path && isGitUrl(i.path) ? i.path : undefined);
      if (!url && !i.path)
        throw new Error("give the folder (path) or a Git remote (url)");
      const f = path.join(ctx.project.dir, "moga.json");
      const cfg = JSON.parse(fs.readFileSync(f, "utf8"));
      const all: Codebase[] = cfg.codebases ?? [];
      let dir: string;
      let name: string | undefined = i.name;
      if (url && cloned) {
        const same = all.find((c) => c.url === url);
        if (same) return summarize(same);
        ({ name, dir } = cloned);
      } else {
        if (!path.isAbsolute(i.path))
          throw new Error("link a codebase by its absolute path");
        dir = path.resolve(i.path);
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory())
          throw new Error(`"${i.path}" is not a folder`);
        const same = all.find((c) => path.resolve(c.path) === dir);
        if (same) return summarize(same);
        name ??= nameFor(
          dir,
          all.map((c) => c.name),
        );
        checkCodebaseName(name);
      }
      if (all.some((c) => c.name === name))
        throw new Error(
          `a codebase is called "${name}" already: pick another name`,
        );
      const cb: Codebase = { name, path: dir, ...(url ? { url } : {}) };
      cfg.codebases = [...all, cb];
      fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
      ctx.project.config.codebases = cfg.codebases;
      return summarize(cb);
    },
  },
  {
    name: "list_codebases",
    fr: "FR1",
    description:
      "The product codebases linked to this project: name, folder, git branch, how many source files, the files that hold its design tokens, and how many components and styles it has. A codebase whose folder is gone says missing.",
    input: { type: "object", properties: {} },
    run: (ctx) => codebases(ctx.project.config).map(summarize),
  },
  {
    name: "unlink_codebase",
    destructive: true,
    fr: "FR1",
    description:
      "Stop using a linked codebase. Its folder on disk is left alone (a clone stays in the MOGA home).",
    mutates: true,
    input: {
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" } },
    },
    positional: ["name"],
    run: (ctx, i) => {
      const f = path.join(ctx.project.dir, "moga.json");
      const cfg = JSON.parse(fs.readFileSync(f, "utf8"));
      const all: Codebase[] = cfg.codebases ?? [];
      if (!all.some((c) => c.name === i.name))
        throw new Error(`no codebase "${i.name}" (list_codebases)`);
      cfg.codebases = all.filter((c) => c.name !== i.name);
      if (!cfg.codebases.length) delete cfg.codebases;
      fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
      ctx.project.config.codebases = cfg.codebases;
      forget(ctx.project, { kind: "codebase", name: i.name });
      return { unlinked: i.name };
    },
  },
  {
    name: "add_site",
    openWorld: true,
    fr: "FR1",
    description:
      "Take a website as a reference for a promo's look, lighter than a codebase: open url, keep its first screen in light and dark and the whole page (sites/<name>/light.png, dark.png, full.png), and the design values it really uses: colours by how much of the screen they cover, the CSS custom properties on :root, fonts, corner radii, and the words of its headings and buttons. Adding the same name again captures it afresh. Then @ reaches it, and the agent builds in that style.",
    mutates: true,
    input: {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string", description: "http or https address" },
        name: {
          type: "string",
          description: "What @ calls it (default: its host)",
        },
      },
    },
    positional: ["url"],
    // the page is opened and kept into a folder of its own beside the sites, then moved into place under the lock
    prepare: async (ctx, i) => {
      const url = checkSiteUrl(i.url);
      const kept = listSites(ctx.project.dir);
      const name =
        i.name ??
        kept.find((x) => x.url === url)?.name ??
        siteName(
          url,
          kept.map((x) => x.name),
        );
      // under its own name (the parts it keeps point at /sites/<name>/…), in a folder listSites does not read
      const box = path.join(
        sitesDir(ctx.project.dir),
        `.capturing-${process.pid}-${Date.now()}`,
      );
      try {
        return {
          name,
          box,
          capture: await ctx.renderer.site(url, path.join(box, name)),
        };
      } catch (e) {
        fs.rmSync(box, { recursive: true, force: true });
        throw e;
      }
    },
    run: (
      ctx,
      _i,
      {
        name,
        box,
        capture,
      }: { name: string; box: string; capture: SiteCapture },
    ) => {
      const from = path.join(box, name);
      const dest = path.join(sitesDir(ctx.project.dir), name);
      fs.rmSync(dest, { recursive: true, force: true });
      fs.renameSync(from, dest);
      fs.rmSync(box, { recursive: true, force: true });
      // the pictures it names by path, where they are now
      const moved = JSON.parse(
        JSON.stringify(capture)
          .split(JSON.stringify(from).slice(1, -1))
          .join(JSON.stringify(dest).slice(1, -1)),
      );
      return saveSite(ctx.project.dir, name, moved);
    },
  },
  {
    name: "list_sites",
    fr: "FR1",
    description:
      "Websites kept as references (add_site): name, address, title, when captured, the pictures and the design values read from them.",
    input: { type: "object", properties: {} },
    run: (ctx) => listSites(ctx.project.dir),
  },
  {
    name: "delete_site",
    destructive: true,
    fr: "FR1",
    description:
      "Stop using a website as a reference: its pictures and values under sites/<name>/ are removed.",
    mutates: true,
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string", description: "Site name (search kind site)" },
      },
    },
    positional: ["name"],
    run: (ctx, i) => {
      removeSite(ctx.project.dir, i.name);
      forget(ctx.project, { kind: "site", name: i.name });
      return { deleted: i.name };
    },
  },
  {
    name: "browse",
    fr: "FR1",
    description:
      "The project as a library you browse, like After Effects' Project panel: the folders inside folder (\"\" is the top) with how much each holds, then compositions, assets, reference videos, linked codebases (the product's source; with kind code and q, the files and folders in them whose path matches), templates, skills (what /name asks the agent to do), rules (the rules lint applies: taste rules from TASTE.md and its style, with how many good and bad cases back each, and code rules from lint/<id>.ts) and judged examples filed there. kind narrows to some kinds; q (every word must match the name, title, note, tags or address) and tag search every folder below; deep=true lists everything below too. Each item says its folder, so one call can show a filtered view.",
    input: {
      type: "object",
      properties: {
        folder: { type: "string", default: "" },
        kind: { type: "array", items: { enum: [...KINDS] } },
        q: { type: "string" },
        tag: { type: "string" },
        deep: { type: "boolean", default: false },
        scope: {
          enum: ["here", "all", "shared"],
          default: "here",
          description:
            "here: this project; all: also the compositions and assets of every other project (to import); shared: what of this project other projects use",
        },
      },
    },
    run: async (ctx, i) => {
      const at = folderPath(i.folder ?? "");
      const where = filed(ctx.project);
      const mediaOf = (type: string) =>
        type === "image"
          ? ("image" as const)
          : type === "video"
            ? ("video" as const)
            : type === "audio"
              ? ("audio" as const)
              : /subtitle|caption/.test(type)
                ? ("subtitle" as const)
                : ("motion" as const);
      const folderOf = (kind: string, name: string) =>
        where[`${kind}:${name}`] ?? "";
      type Row = {
        kind: (typeof KINDS)[number];
        name: string;
        title: string;
        detail: string;
        folder: string;
        tags: string[];
        good?: number;
        bad?: number;
        verdict?: "good" | "bad";
        /** A composition's or a video's length in seconds (its thumbnail is a frame from it). */
        duration?: number;
        /** What kind of 素材 it is: code that moves (motion), or imported media. */
        media?:
          | "motion"
          | "video"
          | "image"
          | "audio"
          | "subtitle"
          | "code"
          | "web";
        /** A file or folder in a codebase (kind code): what it is for, and whether it is a folder. */
        role?: string;
        isFolder?: boolean;
        still?: string;
        clip?: string;
        gone?: boolean;
        /** In another project (scope all): import_item copies it here. */
        project?: { id: string; name: string };
        /** A copy taken from another project. */
        from?: {
          project: string;
          projectName?: string;
          name: string;
          version?: string;
        };
        /** Other projects that copied it. */
        usedBy?: { project: string; projectName: string; as: string }[];
        /** A colour token's light and dark. */
        swatches?: string[];
        /** A token's type and its value as written. */
        type?: string;
        value?: string;
      };
      const rows: Row[] = [];
      const lib = new Library(ctx.project);
      const ex = lib.examples();
      const count = (on: (e: Example) => boolean) => ({
        good: ex.filter((e) => on(e) && e.verdict === "good").length,
        bad: ex.filter((e) => on(e) && e.verdict === "bad").length,
      });
      for (const c of (await registry.run("list_compositions", {}, ctx)) as {
        name: string;
        title?: string;
        duration: number;
        elements: number;
      }[])
        rows.push({
          kind: "composition",
          name: c.name,
          title: c.title || c.name,
          detail: `合成 · ${c.duration.toFixed(1)} s · ${c.elements} 个元素`,
          duration: c.duration,
          folder: folderOf("composition", c.name),
          tags: [],
          ...count((e) => e.composition === c.name),
        });
      for (const a of (await registry.run("list_assets", {}, ctx)) as {
        name: string;
        type: string;
        description: string;
        good: string[];
        bad: string[];
      }[])
        rows.push({
          kind: "asset",
          name: a.name,
          title: a.name,
          detail: `素材 · ${a.type}${a.description ? " · " + a.description : ""}`,
          media: mediaOf(a.type),
          folder: folderOf("asset", a.name),
          tags: [],
          good: a.good.length,
          bad: a.bad.length,
        });
      // the project's own components (components/<tag>/): 素材 that move, which can be published to MOGA Hub
      const pkgs = packages.records(ctx.project);
      for (const [tag, c] of Object.entries(ctx.project.components()))
        if (c["x-moga-source"] === "project")
          rows.push({
            kind: "component",
            name: tag,
            title: c.title || tag,
            detail: `素材 · 组件${c.description ? " · " + c.description : ""}`,
            media: "motion",
            folder: folderOf("component", tag),
            tags: [],
            ...(pkgs[tag]
              ? {
                  from: {
                    project: "hub",
                    name: pkgs[tag].name,
                    version: pkgs[tag].version,
                  },
                }
              : {}),
          });
      for (const r of (await registry.run("list_references", {}, ctx)) as {
        path: string;
        name: string;
        duration: number;
        good: string[];
        bad: string[];
      }[])
        rows.push({
          kind: "reference",
          name: r.path,
          title: r.name,
          // a video brought in to learn from is a video 素材 like any other: @ it to ask the agent to follow it
          detail: `素材 · 视频 · ${r.duration.toFixed(1)} s`,
          duration: r.duration,
          media: "video",
          folder: folderOf("reference", r.path),
          tags: [],
          good: r.good.length,
          bad: r.bad.length,
        });
      for (const m of listMedia(ctx.project.dir))
        rows.push({
          kind: "media",
          name: m.path,
          title: m.name,
          detail: `素材 · ${{ image: "图片", audio: "音频", subtitle: "字幕" }[m.kind]} · ${m.bytes < 1e6 ? Math.ceil(m.bytes / 1e3) + " KB" : (m.bytes / 1e6).toFixed(1) + " MB"}`,
          media: m.kind,
          folder: folderOf("media", m.path),
          tags: [],
        });
      // the product's own source, linked where it is: @ reaches its files, the agent builds from its components and tokens
      for (const c of codebases(ctx.project.config).map(summarize))
        rows.push({
          kind: "codebase",
          name: c.name,
          title: c.name,
          detail: c.missing
            ? `代码库 · 文件夹不在了 · ${c.path}`
            : `代码库 · ${c.files} 个文件${c.components ? ` · ${c.components} 个组件` : ""}${c.tokens.length ? ` · ${c.tokens.length} 个设计令牌文件` : ""} · ${c.path}`,
          media: "code",
          folder: folderOf("codebase", c.name),
          tags: [],
          ...(c.missing ? { gone: true } : {}),
        });
      for (const t of (await registry.run("list_templates", {}, ctx)) as {
        name: string;
        kind: string;
        duration: number;
        description: string;
      }[])
        rows.push({
          kind: "template",
          name: t.name,
          title: t.name,
          detail: `模板 · ${t.duration.toFixed(1)} s · ${t.description}`,
          folder: folderOf("template", t.name),
          tags: [],
        });
      // skills are part of the library too: what "/name" asks the agent to do, MOGA's own and the project's
      for (const k of ctx.chats.skills())
        rows.push({
          kind: "skill",
          name: k.name,
          title: "/" + k.name,
          detail: `技能 · ${k.source === "project" ? "这个工程的" : "MOGA 自带"}${k.description ? " · " + k.description : ""}`,
          folder: folderOf("skill", k.name),
          tags: [],
        });
      // the project's lint rules are 素材 too: code logic lint runs (TASTE.md rules:), each with the cases it came from
      const taste = ctx.project.taste();
      for (const r of taste.rules) {
        const cs = r.cases ?? [];
        rows.push({
          kind: "rule",
          name: r.id,
          title: r.id,
          detail: `规则 · ${taste.ruleFrom[r.id] === "style" ? `风格 ${taste.style.name}` : "这个工程的"} · ${boundOf(r)}${r.because ? " · " + r.because : ""}`,
          folder: folderOf("rule", r.id),
          tags: [r.severity, r.feature.split(".")[0]],
          good: cs.filter((k) => k.verdict === "good").length,
          bad: cs.filter((k) => k.verdict === "bad").length,
        });
      }
      for (const r of describeRules(ctx.project))
        rows.push({
          kind: "rule",
          name: r.id,
          title: r.id,
          detail: `规则 · 代码 · lint/${r.id}.ts${r.description ? " · " + r.description : ""}`,
          folder: folderOf("rule", r.id),
          tags: ["code"],
        });
      for (const e of ex)
        rows.push({
          kind: "example",
          name: e.id,
          title: e.note,
          detail: e.address ?? "",
          folder: folderOf("example", e.id),
          tags: e.tags,
          verdict: e.verdict,
          ...(e.still ? { still: e.still } : {}),
          ...(e.clip ? { clip: e.clip } : {}),
          ...((e as { gone?: boolean }).gone ? { gone: true } : {}),
        });
      // websites taken as references for a look
      for (const w of listSites(ctx.project.dir))
        rows.push({
          kind: "site",
          name: w.name,
          title: w.title || w.name,
          detail: `网站 · ${w.url}`,
          media: "web",
          ...(w.shots.light ? { still: w.shots.light } : {}),
          folder: folderOf("site", w.name),
          tags: [],
        });
      // the project's own design tokens, each a 素材 to file in folders, @ and copy into another project
      const tokenRows = (tree: ReturnType<typeof tokens.readOwn>) =>
        tokens.leaves(tree).map(([k, n]) => {
          const { dark, name: label } = (n.$extensions ?? {}) as {
            dark?: unknown;
            name?: unknown;
          };
          const v =
            typeof n.$value === "string" || typeof n.$value === "number"
              ? String(n.$value)
              : JSON.stringify(n.$value);
          return {
            kind: "token" as const,
            name: k,
            // its name as people call it, if it has one; the id (what layers use) is said beside it
            title: typeof label === "string" ? label : k,
            detail: `Token · ${String(n.$type ?? "")} · ${v}${typeof label === "string" ? ` · ${k}` : ""}`,
            type: String(n.$type ?? ""),
            value: v,
            ...(n.$type === "color" && typeof n.$value === "string"
              ? {
                  swatches: [
                    n.$value,
                    ...(typeof dark === "string" && dark !== n.$value
                      ? [dark]
                      : []),
                  ],
                }
              : {}),
            tags: [],
          };
        });
      for (const t of tokenRows(tokens.readOwn(ctx.project)))
        rows.push({ ...t, folder: folderOf("token", t.name) });
      // files and folders of the codebases, only when asked for by kind and searched for: what @ lists as it narrows
      if (i.kind?.includes("code") && (i.q ?? "").trim())
        for (const f of findCode(codebases(ctx.project.config), {
          q: i.q,
          limit: 12,
        }))
          rows.push({
            kind: "code",
            name: `${f.codebase}/${f.path}`,
            title: path.basename(f.path) + (f.folder ? "/" : ""),
            detail: f.folder
              ? `文件夹 · ${f.files} 个文件`
              : {
                  tokens: "设计令牌",
                  component: "组件",
                  style: "样式",
                  code: "代码",
                  doc: "文档",
                }[f.role],
            media: "code",
            role: f.role,
            ...(f.folder ? { isFolder: true } : {}),
            folder: "",
            tags: [],
          });
      // where each composition and asset came from, and who else uses it
      const scope = i.scope ?? "here";
      const others =
        scope === "here" ? [] : exchange.otherProjects(ctx.project);
      const shared = new Map(
        exchange
          .usedElsewhere(
            ctx.project,
            scope === "here" ? exchange.otherProjects(ctx.project) : others,
          )
          .map((x) => [`${x.kind}:${x.name}`, x.usedBy]),
      );
      for (const r of rows) {
        if (r.kind !== "composition" && r.kind !== "asset") continue;
        const x =
          r.kind === "composition"
            ? ctx.project.get("compositions", r.name).meta?.from
            : ctx.project.get("assets", r.name).from;
        if (x) r.from = x;
        const u = shared.get(`${r.kind}:${r.name}`);
        if (u) r.usedBy = u;
      }
      if (scope === "all")
        for (const o of others) {
          const project = { id: projects.idOf(o.dir), name: o.name };
          for (const n of o.list("compositions")) {
            const doc = o.get("compositions", n);
            rows.push({
              kind: "composition",
              name: n,
              title: doc.meta?.title || n,
              detail: `合成 · ${o.name}`,
              folder: "",
              tags: [],
              project,
            });
          }
          for (const n of o.list("assets")) {
            const a = o.get("assets", n);
            rows.push({
              kind: "asset",
              name: n,
              title: n,
              detail: `素材 · ${a.type} · ${o.name}`,
              folder: "",
              tags: [],
              project,
            });
          }
          for (const t of tokenRows(tokens.readOwn(o)))
            rows.push({
              ...t,
              detail: `${t.detail} · ${o.name}`,
              folder: "",
              project,
            });
        }
      if (scope === "shared")
        for (let k = rows.length - 1; k >= 0; k--)
          if (!rows[k].usedBy) rows.splice(k, 1);
      const words = (i.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const searching = words.length > 0 || !!i.tag || i.deep;
      const under = (f: string) =>
        f === at || (searching && (at === "" || f.startsWith(at + "/")));
      const items = rows.filter(
        (r) =>
          under(r.folder) &&
          (!i.kind?.length || i.kind.includes(r.kind)) &&
          (!i.tag || r.tags.includes(i.tag)) &&
          // code rows were matched already (fuzzy letters too)
          (r.kind === "code" ||
            words.every((w: string) =>
              `${r.name} ${r.title} ${r.detail} ${r.tags.join(" ")}`
                .toLowerCase()
                .includes(w),
            )),
      );
      // the folders right inside this one, each with everything filed below it
      const all = folders(ctx.project);
      const sub = all.filter((f) =>
        at
          ? f.startsWith(at + "/") && !f.slice(at.length + 1).includes("/")
          : !f.includes("/"),
      );
      return {
        folder: at,
        folders: searching
          ? []
          : sub.map((f) => ({
              path: f,
              name: f.split("/").pop()!,
              items: rows.filter(
                (r) => r.folder === f || r.folder.startsWith(f + "/"),
              ).length,
            })),
        items,
        counts: Object.fromEntries(
          KINDS.map((k) => [
            k,
            rows.filter((r) => r.kind === k && under(r.folder)).length,
          ]),
        ),
      };
    },
  },
  {
    name: "folder",
    fr: "FR1",
    description:
      'File the project library in folders, as an editor files a project panel. folder is a path, levels split by / ("片头/卡片"). With items ({ kind, name }: kind composition, asset, reference by its path, template or example by its id), file them there ("" takes them back to the top; a new folder is made). With to, rename or move the folder with everything under it. With neither, make it. search with folder shows what is in one.',
    mutates: true,
    idempotent: true,
    input: {
      type: "object",
      required: ["folder"],
      properties: {
        folder: {
          type: "string",
          description: "Folder path, levels split by /",
        },
        items: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["kind", "name"],
            properties: {
              kind: { enum: [...KINDS] },
              name: { type: "string" },
            },
          },
        },
        to: { type: "string", description: "Its new path" },
      },
    },
    run: (ctx, i) => {
      if (i.items) return moveTo(ctx.project, i.items as Item[], i.folder);
      if (i.to !== undefined)
        return { folder: renameFolder(ctx.project, i.folder, i.to) };
      return { folder: makeFolder(ctx.project, i.folder) };
    },
  },
  {
    name: "make_folder",
    fr: "FR1",
    description:
      'Make a folder in the project library (a path: "片头/卡片" makes both levels). move_to_folder puts items in it; search with folder shows it.',
    mutates: true,
    input: {
      type: "object",
      required: ["folder"],
      properties: {
        folder: {
          type: "string",
          description: "Folder path, levels split by /",
        },
      },
    },
    positional: ["folder"],
    run: (ctx, i) => ({ folder: makeFolder(ctx.project, i.folder) }),
  },
  {
    name: "move_to_folder",
    idempotent: true,
    fr: "FR1",
    description:
      'File items in a folder ("" takes them back to the top; a new folder is made). Items are {kind, name}: kind composition, asset, reference (its path), template or example (its id).',
    mutates: true,
    input: {
      type: "object",
      required: ["items", "folder"],
      properties: {
        folder: { type: "string" },
        items: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["kind", "name"],
            properties: {
              kind: { enum: [...KINDS] },
              name: { type: "string" },
            },
          },
        },
      },
    },
    run: (ctx, i) => moveTo(ctx.project, i.items as Item[], i.folder),
  },
  {
    name: "rename_folder",
    fr: "FR1",
    description:
      'Rename or move a folder, with everything filed under it ("片头" to "开场", or "卡片" to "片头/卡片").',
    mutates: true,
    input: {
      type: "object",
      required: ["folder", "to"],
      properties: { folder: { type: "string" }, to: { type: "string" } },
    },
    run: (ctx, i) => ({ folder: renameFolder(ctx.project, i.folder, i.to) }),
  },
  {
    name: "remove_folder",
    destructive: true,
    fr: "FR1",
    description:
      "Remove a folder and the folders inside it. Nothing is deleted: what was filed there moves up to its parent.",
    mutates: true,
    input: {
      type: "object",
      required: ["folder"],
      properties: { folder: { type: "string" } },
    },
    positional: ["folder"],
    run: (ctx, i) => removeFolder(ctx.project, i.folder),
  },
  {
    name: "clean",
    destructive: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Free disk space the project does not need: the frame cache, temporary renders, previews, and library files no example points at. Reports what it removed (or would, with dry_run), how many bytes, and broken links: linked reference videos whose file is gone. Examples, their clips and finished renders are kept.",
    mutates: true,
    input: {
      type: "object",
      properties: { dry_run: { type: "boolean", default: false } },
    },
    run: (ctx, i) => {
      const lib = new Library(ctx.project);
      const targets = [
        path.join(ctx.outDir, "cache"),
        path.join(ctx.outDir, "tmp"),
        path.join(ctx.outDir, "preview"),
        ...lib.orphans().map((f) => path.join(ctx.project.dir, f)),
      ].filter((f) => fs.existsSync(f));
      const bytes = targets.reduce((n, f) => n + sizeOf(f), 0);
      if (!i.dry_run)
        for (const f of targets) fs.rmSync(f, { recursive: true, force: true });
      const broken = ((ctx.project.config.references ?? []) as string[]).filter(
        (l) => !fs.existsSync(path.resolve(ctx.project.dir, l)),
      );
      return {
        [i.dry_run ? "would_remove" : "removed"]: targets.map((f) =>
          rel(ctx, f),
        ),
        bytes,
        broken_links: broken,
      };
    },
  },
  {
    name: "reference_frame",
    fr: "FR1",
    description:
      "One frame of a reference video as an image, at t seconds, or at a mark (example id: its time and region). region boxes a part of the frame (its own pixels); crop=true returns only that part. To measure a stretch against a composition, use compare.",
    input: {
      type: "object",
      properties: {
        reference: S.reference,
        example: {
          type: "string",
          description: "A mark on a reference: use its time and region",
        },
        t: S.t,
        region: {
          type: "object",
          description: "A box on the frame, in its own pixels",
          required: ["x", "y", "w", "h"],
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            w: { type: "number", exclusiveMinimum: 0 },
            h: { type: "number", exclusiveMinimum: 0 },
          },
        },
        crop: {
          type: "boolean",
          default: false,
          description: "Return only the region",
        },
      },
    },
    positional: ["reference", "t"],
    image: true,
    run: (ctx, i) => {
      const e = i.example
        ? new Library(ctx.project).example(i.example)
        : undefined;
      if (e && !e.reference)
        throw new Error(`example ${e.id} is not a mark on a reference`);
      const ref = e?.reference ?? i.reference;
      if (!ref) throw new Error("give reference (and t) or example");
      const t =
        i.t ??
        e?.t ??
        (e?.from !== undefined ? (e.from + (e.to ?? e.from)) / 2 : 0);
      const region = i.region ?? e?.region;
      const out = path.join(
        ctx.outDir,
        "tmp",
        "references",
        `${path.basename(ref)}-${t.toFixed(3)}${region ? "-" + [region.x, region.y, region.w, region.h].map(Math.round).join("_") : ""}${i.crop ? "-crop" : ""}.png`,
      );
      referenceFrame(ctx.project.dir, ref, t, out, { region, crop: i.crop });
      return {
        reference: ref,
        t: +t.toFixed(3),
        ...(region ? { region } : {}),
        file: rel(ctx, out),
      };
    },
  },
  {
    name: "get_example",
    fr: "FR1",
    description:
      "One judged example in full: its verdict, note, scores, address, snapshot (exactly what was judged) and its frame as an image. search kind example lists the ids.",
    input: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Example id (search kind example)" },
      },
    },
    positional: ["id"],
    image: true,
    run: (ctx, i) => {
      const e = new Library(ctx.project).example(i.id);
      return { ...e, file: e.still };
    },
  },
  {
    name: "remove_example",
    destructive: true,
    fr: "FR1",
    description:
      "Delete a judged example (a good or bad mark) whose judgement no longer holds: it leaves search kind example and the cases distill and check_examples read. The deletion is a commit: restore brings it back.",
    mutates: true,
    input: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Example id (search kind example)" },
      },
    },
    positional: ["id"],
    run: (ctx, i) => {
      new Library(ctx.project).remove(i.id);
      forget(ctx.project, { kind: "example", name: i.id });
      return { removed: i.id };
    },
  },
  {
    name: "guard_example",
    fr: "FR5",
    description:
      "Close a bad example: name the rule that catches it. The example is run as its own document (render rules too) and the guard is saved only if that rule fires on it, like a regression test that must fail on the bad case.",
    mutates: true,
    input: {
      type: "object",
      required: ["id", "rule"],
      properties: {
        id: { type: "string" },
        rule: {
          type: "string",
          description:
            "Rule id: built-in (layout/collision), taste/<id> or project/<id> (a code rule)",
        },
        how: { type: "string" },
      },
    },
    positional: ["id", "rule"],
    // the proof (the example run as its own document, render rules too) reads only: it runs before the lock is taken
    prepare: async (ctx, i) => {
      const lib = new Library(ctx.project);
      const e = lib.example(i.id);
      if (e.verdict !== "bad")
        throw new Error(
          `example ${e.id} is good; only bad examples are guarded`,
        );
      // a built-in rule, the project's taste rule (taste/<id>) or code rule (project/<id>); a bare id names the project's
      const bare = String(i.rule).replace(/^(taste|project)\//, "");
      const tasteRule = ctx.project.taste().rules.some((r) => r.id === bare);
      const codeRule =
        CODE_RULE_ID.test(bare) && fs.existsSync(ruleFile(ctx.project, bare));
      if (!RULES[i.rule]) {
        if (!i.rule.startsWith("project/") && tasteRule)
          i.rule = `taste/${bare}`;
        else if (!i.rule.startsWith("taste/") && codeRule)
          i.rule = `project/${bare}`;
        else
          throw new Error(
            `unknown rule "${i.rule}". A lesson needs a rule first: add it (accept_rule for a taste rule, lint/<id>.ts and check_lint_rule for a code rule), then guard the example with it.`,
          );
      }
      return {
        rule: i.rule as string,
        proof: await proveGuard(ctx, e, i.rule),
      };
    },
    run: (
      ctx,
      i,
      {
        rule,
        proof,
      }: { rule: string; proof: Awaited<ReturnType<typeof proveGuard>> },
    ) => {
      const lib = new Library(ctx.project);
      if (proof.caught)
        lib.save({
          ...lib.example(i.id),
          guard: { rule, ...(i.how ? { how: i.how } : {}) },
        });
      return proof;
    },
  },
  {
    name: "check_examples",
    fr: "FR5",
    description:
      "Run every bad example as a regression test: each guarded one must still be caught by its rule; unguarded ones are listed as open lessons. Also reports where a bad element is back, unchanged, in a composition (lint reports the same as example/repeat).",
    input: { type: "object", properties: { composition: S.composition } },
    run: async (ctx, i) => {
      const bad = new Library(ctx.project).examples({ verdict: "bad" });
      const guarded = [];
      for (const e of bad.filter((x) => x.guard)) {
        const p = await proveGuard(ctx, e, e.guard!.rule);
        guarded.push({
          id: e.id,
          note: e.note,
          rule: e.guard!.rule,
          caught: p.caught,
        });
      }
      const names = i.composition
        ? [i.composition]
        : ctx.project.list("compositions");
      const repeated = [];
      for (const n of names) {
        const l = await lint(ctx, { composition: n, render: false });
        repeated.push(
          ...l.issues
            .filter((x) => x.rule === "example/repeat")
            .map((x) => ({
              composition: n,
              example: x.example,
              layer: x.layer,
            })),
        );
      }
      return {
        verdict:
          guarded.every((g) => g.caught) && !repeated.length ? "pass" : "fail",
        guarded,
        open: bad
          .filter((x) => !x.guard)
          .map((e) => ({
            id: e.id,
            scope: e.scope,
            note: e.note,
            tags: e.tags,
          })),
        repeated,
      };
    },
  },
  {
    name: "promote_example",
    fr: "FR1",
    description:
      "Make a good example reusable under a name: an element becomes an asset (component level), or a clip template when it is a nested composition; a range or frame becomes a clip template; a track a track template; a whole composition a composition template. Use templates with use_template.",
    mutates: true,
    input: {
      type: "object",
      required: ["id", "name"],
      properties: {
        id: { type: "string" },
        name: S.name,
        description: { type: "string" },
      },
    },
    positional: ["id", "name"],
    run: (ctx, i) => {
      const lib = new Library(ctx.project);
      const e = lib.example(i.id);
      const r = lib.promote(e, i.name, i.description);
      lib.save({
        ...e,
        promoted: {
          ...(r.asset ? { asset: r.asset } : {}),
          ...(r.template ? { template: r.template } : {}),
        },
      });
      return r;
    },
  },
  {
    name: "list_templates",
    fr: "FR1",
    description:
      "Reusable clips, tracks and compositions promoted from good examples: name, kind, length and description. get_template reads one; use_template puts one in a composition.",
    input: { type: "object", properties: {} },
    run: (ctx) =>
      new Library(ctx.project)
        .templates()
        .map((t) => ({
          name: t.name,
          kind: t.kind,
          duration: t.duration,
          description: t.description,
          from: t.from,
        })),
  },
  {
    name: "get_template",
    fr: "FR1",
    description:
      "Read one template in full (its nested compositions or track, the assets it brings, where it was promoted from) before putting it in a composition with use_template. search kind template lists the names.",
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: {
          ...S.name,
          description: "Template name (search kind template)",
        },
      },
    },
    positional: ["name"],
    run: (ctx, i) => new Library(ctx.project).template(i.name),
  },
  {
    name: "use_template",
    fr: "FR1",
    description:
      "Put a template into a composition at a time (seconds). A clip or composition template inserts its nested compositions there and moves later ones back; a track template lays its elements onto the nested compositions already there. Assets the template needs and the project lacks are added.",
    mutates: true,
    input: {
      type: "object",
      required: ["template", "composition"],
      properties: {
        template: S.name,
        composition: S.composition,
        at: { ...S.t, default: 0 },
      },
    },
    positional: ["template", "composition"],
    run: (ctx, i) => {
      const t = new Library(ctx.project).template(i.template);
      const have = ctx.project.list("assets");
      for (const [n, a] of Object.entries(t.assets))
        if (!have.includes(n)) ctx.project.put("assets", n, a);
      const fps = ctx.project.compiled({ composition: i.composition }).meta.fps;
      const doc = mutateComposition(ctx, i.composition, (d) =>
        applyTemplate(d, t, i.at ?? 0, fps),
      );
      return {
        composition: i.composition,
        elements: (doc.elements || []).map((l) => ({
          id: l.id,
          type: l.type,
          start: l.start ?? 0,
          ...(l.end !== undefined ? { end: l.end } : {}),
        })),
      };
    },
  },
  // ------------------------------------------------------------------ conversations with an agent
  {
    name: "list_plugins",
    fr: "FR7",
    description:
      'Panels a project adds to the Studio: plugins/<id>/plugin.json { title, icon?, place: "side" | "sub", entry? (default index.html) }. The Studio shows each page in a panel; the page calls operations at /api/ops/<name> like any client, and gets what is open and the playhead over postMessage. A plugin with a built-in panel\'s id (chat, library, settings, timeline) replaces it. Returns each plugin\'s id, title, icon, place and entry; to add one, write plugins/<id>/ with your file tools.',
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const root = path.join(ctx.project.dir, "plugins");
      if (!fs.existsSync(root)) return [];
      return fs
        .readdirSync(root, { withFileTypes: true })
        .filter(
          (d) =>
            d.isDirectory() &&
            fs.existsSync(path.join(root, d.name, "plugin.json")),
        )
        .map((d) => {
          const m = JSON.parse(
            fs.readFileSync(path.join(root, d.name, "plugin.json"), "utf8"),
          );
          return {
            id: d.name,
            title: m.title ?? d.name,
            icon: m.icon ?? "puzzle",
            place: m.place === "sub" ? "sub" : "side",
            order: m.order ?? 50,
            url: `/plugins/${d.name}/${m.entry ?? "index.html"}`,
          };
        });
    },
  },
  {
    name: "list_engines",
    fr: "FR8",
    description:
      "Agents a conversation can run on, and whether each is ready here: api (the model service set up with set_provider), claude (Claude Code on your Claude subscription), codex (Codex on your ChatGPT subscription), deepseek (the newest DeepSeek on OpenCode Go).",
    input: { type: "object", properties: {} },
    run: () =>
      Object.values(ENGINES).map((e) => ({
        id: e.id,
        label: e.label,
        ...e.available(),
      })),
  },
  {
    name: "list_agent_models",
    fr: "FR8",
    description:
      "Every model a conversation can answer with, grouped by who serves it, as the composer's model menu lists them: Claude Code's and Codex's models as their logins list them, each group saying whether a subscription (its plan) or an API key pays for it; then each model service you have a key for (saved, or in its environment variable) with every model it offers, always on a key. A group that cannot answer here says why. Pick one with chat_send or new_chat: engine, model and (for a service) provider.",
    input: {
      type: "object",
      properties: {
        q: {
          type: "string",
          description: "Only models whose id or name contains these words",
        },
        engine: {
          enum: ["api", "claude", "codex"],
          description: "Only this engine",
        },
      },
    },
    positional: ["q"],
    run: async (_ctx, i) => {
      const words = String(i.q ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const only = (ms: { id: string; name?: string }[]) =>
        words.length
          ? ms.filter((m) =>
              words.every((w) =>
                `${m.id} ${m.name ?? ""}`.toLowerCase().includes(w),
              ),
            )
          : ms;
      const agents = (["claude", "codex"] as const)
        .filter((id) => !i.engine || i.engine === id)
        .map(async (id) => {
          const e = ENGINES[id];
          const ok = e.available();
          const base = { engine: id, label: e.label };
          if (!ok.ok)
            return { ...base, ok: false, detail: ok.detail, models: [] };
          try {
            const c = await e.catalog!();
            return {
              ...base,
              ok: true,
              detail: ok.detail,
              ...(c.billing ? { billing: c.billing } : {}),
              ...(c.plan ? { plan: c.plan } : {}),
              models: only(c.models),
            };
          } catch (err) {
            return {
              ...base,
              ok: false,
              detail: (err as Error).message,
              models: [],
            };
          }
        });
      const s = readProviders();
      const services = PROVIDERS.filter(
        (p) =>
          (!i.engine || i.engine === "api") &&
          hasKey(p, s) &&
          (p.id !== "custom" || s.url),
      ).map(async (p) => {
        const r = await listModelInfo(p, keyOf(p, s) ?? p.id, s).catch(
          (err: Error) => ({ models: [], live: false, error: err.message }),
        );
        // a server on this computer that is not running has no models to offer
        if (p.local && !r.live) return null;
        const model = s.models[p.id] ?? p.models[0] ?? null;
        const models = r.models.length
          ? r.models
          : model
            ? [{ id: model }]
            : [];
        return {
          engine: "api" as const,
          provider: p.id,
          label: p.label,
          ok: !("error" in r),
          detail: "error" in r ? r.error : p.label,
          billing: "key" as const,
          // the service the api engine answers with when a conversation names none
          ...(s.active === p.id ? { active: true } : {}),
          live: r.live,
          model,
          models: only(models),
        };
      });
      return {
        groups: (await Promise.all([...agents, ...services])).filter(Boolean),
      };
    },
  },
  {
    name: "list_providers",
    fr: "FR8",
    description:
      "Model services the api engine can run on with your own key (DeepSeek, OpenCode Go, OpenRouter, Claude, OpenAI, Gemini, xAI, Groq, Mistral, Kimi, GLM, Qwen, SiliconFlow, Volcengine Ark, Together, Fireworks, Ollama and LM Studio on this computer, any OpenAI-compatible URL): each with whether a key is set (saved, or in its environment variable; never the key), its model, its suggested models and where to get a key; and the active one. list_models gives every model a service offers.",
    input: { type: "object", properties: {} },
    run: () => {
      const s = readProviders();
      return {
        active: s.active ?? null,
        providers: PROVIDERS.map((p) => ({
          id: p.id,
          label: p.label,
          keyUrl: p.keyUrl ?? null,
          hasKey: hasKey(p, s),
          keyFrom: s.keys[p.id] ? "saved" : keyOf(p, s) ? "env" : null,
          ...(p.local ? { local: true } : {}),
          ...(p.env ? { env: p.env } : {}),
          model: s.models[p.id] ?? p.models[0] ?? null,
          models: p.models,
          ...(p.id === "custom" ? { url: s.url ?? "" } : {}),
        })),
      };
    },
  },
  {
    name: "set_provider",
    writes: true,
    idempotent: true,
    fr: "FR8",
    description:
      "Make a model service the one the api engine runs on, with your key, a model and (for custom) its OpenAI-compatible URL; kept in the MOGA home, not the project. With a key it first asks the service for its models, so a key it refuses is an error and nothing is saved. Answers the models the key can use.",
    input: {
      type: "object",
      required: ["provider"],
      properties: {
        provider: { enum: PROVIDERS.map((p) => p.id) },
        key: {
          type: "string",
          description: "The API key; leave out to keep the one saved",
        },
        model: { type: "string" },
        url: { type: "string", description: "For custom: the base URL, …/v1" },
      },
    },
    run: async (_ctx, i) => {
      const s = readProviders();
      const p = providerOf(i.provider)!;
      if (i.url !== undefined && p.id === "custom") s.url = i.url;
      const key = i.key?.trim() || keyOf(p, s);
      const models =
        key || p.local
          ? (await listModelInfo(p, key, s)).models.map((m) => m.id)
          : p.models;
      if (i.key?.trim()) s.keys[p.id] = i.key.trim();
      if (i.model) s.models[p.id] = i.model;
      else if (!s.models[p.id] || !models.includes(s.models[p.id]!))
        s.models[p.id] = p.models.find((m) => models.includes(m)) ?? models[0];
      s.active = p.id;
      writeProviders(s);
      return {
        provider: p.id,
        model: s.models[p.id] ?? null,
        models,
        ready: ENGINES.api.available().ok,
      };
    },
  },
  {
    name: "list_models",
    fr: "FR8",
    description:
      "Every model a model service offers, read from the service itself (OpenRouter's whole catalogue, OpenCode Go's, your OpenAI or Anthropic account's …), with its display name where the service gives one; models that do not chat (embeddings, speech, images) are left out. Uses the key given, else the saved one or its environment variable; a key the service refuses is an error. Without a key (or when the service has no list) it answers the suggested models with live: false.",
    input: {
      type: "object",
      required: ["provider"],
      properties: {
        provider: { enum: PROVIDERS.map((p) => p.id) },
        key: {
          type: "string",
          description: "A key to try instead of the saved one; it is not saved",
        },
        url: {
          type: "string",
          description:
            "For custom: the base URL, …/v1, instead of the saved one",
        },
        q: {
          type: "string",
          description: "Only models whose id or name contains these words",
        },
      },
    },
    positional: ["provider", "q"],
    run: async (_ctx, i) => {
      const s = readProviders();
      const p = providerOf(i.provider)!;
      const r = await listModelInfo(
        p,
        i.key?.trim() || keyOf(p, s),
        i.url !== undefined && p.id === "custom" ? { ...s, url: i.url } : s,
      );
      const words = (i.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const models = words.length
        ? r.models.filter((m) =>
            words.every((w: string) =>
              `${m.id} ${m.name ?? ""}`.toLowerCase().includes(w),
            ),
          )
        : r.models;
      return {
        provider: p.id,
        live: r.live,
        model: s.models[p.id] ?? p.models[0] ?? null,
        models,
      };
    },
  },
  {
    name: "usage",
    fr: "FR10",
    description:
      "What the agents' model calls used and cost over a period (today by hour, 7d and 4w by day, 12w by week, in local time): totals; one bar per hour, day or week split by model (or by service with by: provider); each service and model with its calls, input, cache read, cache write and output tokens, its price and its cost in US dollars; and the latest calls. Covers conversations on every engine, in every project. Each call's cost is what its service reported (OpenRouter, OpenCode Go at list price, Claude Code), else its model's official price from list_prices, else nothing (unpriced); costs are split by kind (spend: input, cacheRead, cacheWrite, output) in the price's proportions, with cacheSaved, what the cache saved against full input price. A plan (Claude Code, Codex, OpenCode Go) shows what the same tokens cost at list price.",
    input: {
      type: "object",
      properties: {
        period: { enum: PERIODS, default: "7d" },
        by: { enum: ["model", "provider"], default: "model" },
        recent: {
          type: "integer",
          minimum: 0,
          maximum: 200,
          default: 20,
          description: "How many of the latest calls to list",
        },
      },
    },
    positional: ["period"],
    run: (_ctx, i) =>
      usageReport({ period: i.period, by: i.by, recent: i.recent }),
  },
  {
    name: "logs",
    fr: "FR11",
    description:
      "What MOGA did, step by step: every change an operation made, each agent turn and tool call, and every error with its reference (E-7F3A, the one shown beside an error message). Entries come from every MOGA process on this computer (the app's server, the command line, each agent's tool server), newest last, with the call and turn they belong to and how long they took. ref finds an error and every entry of the same call or agent turn; level keeps that level and above (debug adds every read). Kept 7 days in the MOGA home.",
    input: {
      type: "object",
      properties: {
        ref: {
          type: "string",
          pattern: "^[Ee]-[0-9A-Fa-f]{4}$",
          description:
            "An error reference: that error and the steps of its call or turn",
        },
        level: { enum: ["debug", "info", "warn", "error"], default: "info" },
        hours: { type: "number", minimum: 0, maximum: 168, default: 24 },
        limit: { type: "integer", minimum: 1, maximum: 2000, default: 100 },
      },
    },
    positional: ["ref"],
    run: (_ctx, i) =>
      queryLog({ hours: i.hours, level: i.level, ref: i.ref, limit: i.limit }),
  },
  {
    name: "export_logs",
    writes: true,
    fr: "FR11",
    description:
      "Pack the log into one file to attach to a bug report: the steps of the last hours (or of one error's call or turn, with ref), the system and MOGA's version, with secrets and the home folder taken out. entries adds the app's own steps (the Studio and the stage send theirs). Returns the file's path and, in a project, its URL under /files/.",
    input: {
      type: "object",
      properties: {
        ref: { type: "string", pattern: "^[Ee]-[0-9A-Fa-f]{4}$" },
        level: { enum: ["debug", "info", "warn", "error"], default: "debug" },
        hours: { type: "number", minimum: 0, maximum: 168, default: 24 },
        version: {
          type: "string",
          description: "The app's version, as the app knows it",
        },
        entries: {
          type: "array",
          items: { type: "object" },
          maxItems: 5000,
          description: "The app's own log entries",
        },
      },
    },
    positional: ["ref"],
    run: (ctx, i) => {
      const bundle = logBundle({
        hours: i.hours,
        level: i.level,
        ref: i.ref,
        version: i.version,
        extra: i.entries as Entry[] | undefined,
      });
      const name = `moga-log-${bundle.exportedAt.replace(/[:.]/g, "-")}${i.ref ? "-" + String(i.ref).toUpperCase() : ""}.json`;
      const dir = ctx.outDir
        ? path.join(ctx.outDir, "logs")
        : path.join(projects.home(), "logs", "exports");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, name);
      fs.writeFileSync(file, JSON.stringify(bundle, null, 2));
      return {
        path: file,
        ...(ctx.outDir ? { url: `/files/logs/${name}` } : {}),
        counts: bundle.counts,
      };
    },
  },
  {
    name: "analytics",
    fr: "FR12",
    description:
      "Whether anonymous usage analytics is on: available (false in tests, CI, with MOGA_ANALYTICS=0 or a build without a key), enabled (true, false, or null when the person was not asked yet) and the events that can be sent. Nothing is sent unless enabled is true. Events carry names and numbers only (an operation, a tool, how long it took), never text, file or project names.",
    input: { type: "object", properties: {} },
    run: () => analyticsStatus(),
  },
  {
    name: "set_analytics",
    writes: true,
    idempotent: true,
    fr: "FR12",
    description:
      "Turn anonymous usage analytics on or off for this computer (kept in the MOGA home; the app, the command line and agents follow it). Only a person's own answer sets it: an agent never turns it on.",
    input: {
      type: "object",
      required: ["enabled"],
      properties: { enabled: { type: "boolean" } },
    },
    positional: ["enabled"],
    run: (_ctx, i) => setAnalytics(i.enabled),
  },
  {
    name: "track",
    writes: true,
    fr: "FR12",
    description:
      "Record one usage event from the app (app_opened, settings_opened, logs_exported, …), when the person turned analytics on. Properties outside the event's list, and any value that is not a short name, a number or a boolean, are dropped. Returns whether it was taken.",
    input: {
      type: "object",
      required: ["event"],
      properties: {
        event: { enum: Object.keys(EVENTS) },
        props: { type: "object" },
      },
    },
    run: (_ctx, i) => ({ taken: track(i.event, i.props ?? {}) }),
  },
  {
    name: "beta",
    fr: "FR13",
    description:
      "Whether this computer may use the MOGA beta: unlocked, the member (email, name) and, when locked, why (none). Unlocking is once: the pass is kept in the MOGA home, checked on this computer only (never with the network) and never runs out; only signing out forgets it. The released app and app.trymoga.app ask for a code while this is locked; a build from source does not.",
    input: { type: "object", properties: {} },
    run: () => betaStatus(),
  },
  {
    name: "beta_redeem",
    writes: true,
    fr: "FR13",
    description:
      "Unlock the beta with an invite code (MOGA-XXXX-XXXX; case, dashes and look-alike letters do not matter) and the person's email. The same email and code sign in again on any computer. A new member who did not join the waitlist with that email is refused with need_profile until name, about and useCase are given. Other refusals: invalid_code, used_code (someone else's), expired_code, revoked, offline.",
    input: {
      type: "object",
      required: ["code", "email"],
      properties: {
        code: { type: "string" },
        email: { type: "string" },
        name: { type: "string" },
        about: { type: "string", description: "Who they are." },
        useCase: {
          type: "string",
          description: "What they want to make with MOGA.",
        },
        appVersion: { type: "string" },
      },
    },
    positional: ["code", "email"],
    run: (_ctx, i) => betaRedeem({ ...i, code: i.code, email: i.email }),
  },
  {
    name: "beta_apply",
    writes: true,
    fr: "FR13",
    description:
      "Join the MOGA beta waitlist for someone without an invite code: who they are (tags), where they publish, how to reach them and what they want to make. MOGA solves the website's robot check on this computer, then sends it; the code arrives by email once the application is approved. Refusals: invalid_email (or another invalid_<field>), captcha, slow_down, offline.",
    input: {
      type: "object",
      required: ["email", "name", "useCase"],
      properties: {
        email: { type: "string" },
        name: { type: "string" },
        tags: {
          type: "array",
          items: { type: "string" },
          description:
            "Who they are: tag ids from beta_tags (vtuber, editor, …) or new labels, at most 8.",
        },
        platforms: {
          type: "array",
          items: {
            type: "string",
            enum: [
              "youtube",
              "bilibili",
              "douyin",
              "tiktok",
              "xiaohongshu",
              "kuaishou",
              "weibo",
              "x",
              "instagram",
              "twitch",
              "niconico",
              "other",
            ],
          },
          description: "Where they publish.",
        },
        contactType: {
          type: "string",
          enum: [
            "x",
            "discord",
            "wechat",
            "telegram",
            "xiaohongshu",
            "line",
            "qq",
            "other",
          ],
          description: "Where contact is.",
        },
        contact: {
          type: "string",
          description: "Their handle there (an @handle, a WeChat ID, …).",
        },
        about: {
          type: "string",
          description: "Anything else: videos they made, their channel.",
        },
        useCase: {
          type: "string",
          description: "What they want to make with MOGA.",
        },
        links: {
          type: "string",
          description: "Their work: a site, GitHub, videos.",
        },
        lang: {
          type: "string",
          description:
            "The language the invite email is written in (zh, en, …).",
        },
      },
    },
    run: (_ctx, i) =>
      betaApply({ ...i, email: i.email, name: i.name, useCase: i.useCase }),
  },
  {
    name: "beta_tags",
    fr: "FR13",
    description:
      "The tags people chose for who they are on the beta waitlist, most chosen first, each with how many chose it (count). A seeded tag (seed: true) is named by its id (vtuber, editor, …); a new tag shows once three people chose it.",
    input: { type: "object", properties: {} },
    run: () => betaTags(),
  },
  {
    name: "beta_related_tags",
    fr: "FR13",
    description:
      "The tags people most often chose together with one tag on the beta waitlist (in the same application), most first, each with how many applications carry both (together) and its own count: what the waitlist form suggests once that tag is chosen. Only tags that show.",
    input: {
      type: "object",
      required: ["id"],
      properties: {
        id: {
          type: "string",
          description: "The tag: its id from beta_tags (vtuber) or its words.",
        },
        limit: { type: "number", description: "How many, 1 to 20 (6)." },
      },
    },
    positional: ["id"],
    run: (_ctx, i) => betaRelatedTags({ id: i.id, limit: i.limit }),
  },
  {
    name: "beta_invites",
    writes: true,
    fr: "FR13",
    description:
      "The member's own invite codes to give to friends (made up to their quota the first time they look), each with its link, whether it was used and by whom. Needs the beta unlocked on this computer.",
    input: { type: "object", properties: {} },
    run: () => betaInvites(),
  },
  {
    name: "beta_sign_out",
    writes: true,
    idempotent: true,
    fr: "FR13",
    description:
      "Forget this computer's beta pass: the released app asks for the invite code and email again.",
    input: { type: "object", properties: {} },
    run: () => betaSignOut(),
  },
  {
    name: "list_prices",
    fr: "FR10",
    description: `What each model costs, in US dollars per million tokens: input (not from the cache), cacheRead, cacheWrite and output. Built-in prices are as the makers listed them in ${PRICES_AS_OF}; source "mine" is one set with set_price. A model id matches its entry without a provider prefix ("deepseek/deepseek-v4.1-flash" is "deepseek-v4.1-flash") or by the longest entry it starts with.`,
    input: { type: "object", properties: {} },
    run: () => ({ asOf: PRICES_AS_OF, prices: prices() }),
  },
  {
    name: "set_price",
    writes: true,
    idempotent: true,
    fr: "FR10",
    description:
      "Override a model's official price, in US dollars per million tokens (a negotiated rate, a model MOGA has no price for), kept in the MOGA home, not the project. Prices cost calls whose service reports no cost, and split every cost by kind. Cache prices left out cost as input. With remove, go back to the built-in price (or none). Past calls are costed again at the new price.",
    input: {
      type: "object",
      required: ["model"],
      properties: {
        model: { type: "string" },
        input: { type: "number", minimum: 0 },
        output: { type: "number", minimum: 0 },
        cacheRead: { type: "number", minimum: 0 },
        cacheWrite: { type: "number", minimum: 0 },
        remove: { type: "boolean" },
      },
    },
    positional: ["model"],
    run: (_ctx, i) => {
      if (i.remove) return { price: setPrice(i.model, null) };
      if (i.input === undefined || i.output === undefined)
        throw new Error(
          "give input and output prices (US dollars per million tokens), or remove",
        );
      return {
        price: setPrice(i.model, {
          input: i.input,
          output: i.output,
          cacheRead: i.cacheRead,
          cacheWrite: i.cacheWrite,
        }),
      };
    },
  },
  {
    name: "list_skills",
    fr: "FR8",
    description:
      "What \"/name\" in a chat message asks the agent to do: MOGA's skills (skills/) and the project's own (<project>/skills/), each with its name and description. A message names one as /name at its start.",
    input: { type: "object", properties: {} },
    run: (ctx) => ctx.chats.skills().map(({ body: _b, ...s }) => s),
  },
  {
    name: "list_chats",
    fr: "FR8",
    description:
      "Conversations in this project, most recently active first, each with its message count, last activity, status (running while the agent answers) and the start of its last message.",
    input: { type: "object", properties: {} },
    run: (ctx) => ctx.chats.list(),
  },
  {
    name: "get_chat",
    fr: "FR8",
    description:
      "One conversation with its messages: quotes, mentions, the skill used, and the tools the agent called.",
    input: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    },
    positional: ["id"],
    run: (ctx, i) => ctx.chats.get(i.id),
  },
  {
    name: "new_chat",
    fr: "FR8",
    description:
      "Start a conversation with an agent, optionally about one composition.",
    mutates: true,
    input: {
      type: "object",
      properties: {
        engine: ENGINE,
        model: MODEL,
        provider: PROVIDER,
        composition: S.composition,
        title: { type: "string" },
        mode: {
          enum: ["lite", "cut"],
          description:
            "Experiment, for a small model (DeepSeek or a provider key): only get_composition, patch_composition and a cut edit_elements, with a short system prompt. lite lists the motion components (place them, key what they expose, time them); cut lists the media (a rough cut: shots, trims, cutaways, music, subtitles)",
        },
      },
    },
    run: (ctx, i) =>
      ctx.chats.create(
        {
          engine:
            i.engine ||
            (i.provider
              ? "api"
              : ENGINES.api.available().ok
                ? "api"
                : "deepseek"),
          model: i.model,
          provider: i.provider,
          ...(i.mode ? { mode: i.mode } : {}),
        },
        i.composition,
        i.title,
      ),
  },
  {
    name: "chat_send",
    fr: "FR8",
    unlocked: true,
    description:
      'Send a message in a conversation and let the agent answer. quotes point at an earlier message, a moment of a composition (t, optionally a circled region in composition pixels and the layers in it) or an example; refs are @-mentions (composition, asset, scene, track, layer, example, note, template, reference, media; a linked codebase by name, or a file in one as code "<codebase>/<path>"), and a ref with focus is the tab the person has open; skill invokes a /skill. With background the reply is returned at once and fills in as the agent works (follow it with get_chat).',
    mutates: true,
    input: {
      type: "object",
      required: ["chat", "text"],
      properties: {
        chat: { type: "string" },
        text: { type: "string" },
        skill: { type: "string", pattern: "^[a-z0-9-]{1,64}$" },
        engine: ENGINE,
        model: MODEL,
        provider: PROVIDER,
        refs: {
          type: "array",
          items: {
            type: "object",
            required: ["kind", "id"],
            properties: {
              kind: {
                enum: [
                  "composition",
                  "scene",
                  "track",
                  "layer",
                  "asset",
                  "example",
                  "template",
                  "note",
                  "reference",
                  "media",
                  "codebase",
                  "code",
                  "site",
                  "token",
                  "rule",
                ],
              },
              id: { type: "string" },
              scene: { type: "string" },
              composition: {
                type: "string",
                description: "For a note: the composition it is on",
              },
              label: { type: "string" },
              focus: {
                type: "boolean",
                description: "The tab the person had open when writing",
              },
            },
          },
        },
        quotes: {
          type: "array",
          items: {
            type: "object",
            required: ["kind"],
            properties: {
              kind: { enum: ["message", "moment", "example", "note"] },
              message: { type: "string" },
              excerpt: { type: "string" },
              composition: { type: "string" },
              t: S.t,
              to: S.t,
              region: {
                type: "object",
                properties: {
                  x: { type: "number" },
                  y: { type: "number" },
                  w: { type: "number" },
                  h: { type: "number" },
                },
              },
              layers: { type: "array", items: { type: "string" } },
              id: { type: "string" },
            },
          },
        },
        background: S.background,
        stream: {
          type: "boolean",
          description:
            "Over HTTP: answer with the reply as it is made, as an AI SDK UI message stream (server-sent events: text parts, and a tool part per MOGA operation the agent runs). Elsewhere it is ignored.",
        },
      },
    },
    run: async (ctx, i) => {
      const streaming = i.stream && ctx.surface === "http";
      const r = await ctx.chats.send({
        ...i,
        background: streaming || background(ctx, i),
      } as Parameters<Context["chats"]["send"]>[0]);
      if (streaming) return new UIStream(ctx.chats.stream(r.chat.id));
      return { chat: r.chat.id, reply: r.reply };
    },
  },
  {
    name: "stop_chat",
    writes: true,
    fr: "FR8",
    description: "Stop the agent's answer in a conversation.",
    input: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    },
    positional: ["id"],
    run: (ctx, i) => ctx.chats.stop(i.id),
  },
  {
    name: "answer_agent",
    writes: true,
    fr: "FR8",
    description:
      "Answer what the agent asked in a conversation: before doing something your Claude Code or Codex settings do not allow by themselves (a command, an edit), allow or not; or, when it asked questions (the ask has questions), answers. The turn goes on once answered.",
    input: {
      type: "object",
      required: ["chat", "ask", "allow"],
      properties: {
        chat: { type: "string" },
        ask: {
          type: "string",
          description: "The id of the question (an ask event of chat_send).",
        },
        allow: {
          type: "boolean",
          description:
            "For questions: true when answered, false to skip them all (the agent then decides for itself).",
        },
        answers: {
          type: "object",
          additionalProperties: { type: "string" },
          description:
            "For questions: each question's text → the labels picked (several comma-separated) or the person's own words. A question left out was skipped.",
        },
      },
    },
    run: (ctx, i) =>
      ctx.chats.answer(i.chat, i.ask, i.allow, i.allow ? i.answers : undefined),
  },
  {
    name: "rename_chat",
    fr: "FR8",
    description: "Give a conversation a new title.",
    mutates: true,
    input: {
      type: "object",
      required: ["id", "title"],
      properties: {
        id: { type: "string" },
        title: { type: "string", minLength: 1 },
      },
    },
    positional: ["id", "title"],
    run: (ctx, i) => ctx.chats.rename(i.id, i.title),
  },
  {
    name: "delete_chat",
    destructive: true,
    fr: "FR8",
    description: "Delete a conversation.",
    mutates: true,
    input: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    },
    positional: ["id"],
    run: (ctx, i) => {
      ctx.chats.remove(i.id);
      return { removed: i.id };
    },
  },
  // ------------------------------------------------------------------ languages
  {
    name: "list_strings",
    fr: "FR1",
    description:
      "Every readable string (text elements, component labels and titles) with where it appears and its translation in lang. missing=true lists only untranslated ones: translate those and save them with put_strings.",
    input: {
      type: "object",
      required: ["lang"],
      properties: {
        lang: S.lang,
        composition: S.composition,
        missing: { type: "boolean", default: false },
      },
    },
    positional: ["lang"],
    run: (ctx, i) => {
      const docs = i.composition
        ? [ctx.project.stageDoc(i.composition)]
        : [
            ...ctx.project
              .list("compositions")
              .map((n) => ctx.project.stageDoc(n)),
            { assets: ctx.project.assets(), elements: [] },
          ];
      const found = new Map<string, Where[]>();
      for (const d of docs)
        for (const [s, w] of collectText(d, ctx.project.components())) {
          const all = [...(found.get(s) || []), ...w];
          found.set(s, [
            ...new Map(all.map((x) => [JSON.stringify(x), x])).values(),
          ]);
        }
      const m =
        i.lang === ctx.project.sourceLang ? null : ctx.project.messages(i.lang);
      return [...found]
        .map(([source, where]) => ({
          source,
          translation: m ? (m[source] ?? null) : source,
          where,
        }))
        .filter((x) => !i.missing || x.translation === null);
    },
  },
  {
    name: "put_strings",
    idempotent: true,
    fr: "FR1",
    description:
      'Save translations for a language into locales/<lang>.json: { "source string": "translation" }, merged with what is there; null removes one. Keep "icon:" prefixes in labels as they are.',
    mutates: true,
    input: {
      type: "object",
      required: ["lang", "strings"],
      properties: {
        lang: S.lang,
        strings: {
          type: "object",
          additionalProperties: { type: ["string", "null"] },
        },
      },
    },
    positional: ["lang"],
    run: (ctx, i) => {
      if (i.lang === ctx.project.sourceLang)
        throw new Error(
          `${i.lang} is the source language; edit the documents instead`,
        );
      const m: Record<string, string> = { ...ctx.project.messages(i.lang) };
      for (const [k, v] of Object.entries(
        i.strings as Record<string, string | null>,
      )) {
        if (v === null) delete m[k];
        else m[k] = v;
      }
      ctx.project.putMessages(i.lang, m);
      return { lang: i.lang, strings: Object.keys(m).length };
    },
  },
  // ------------------------------------------------------------------ check & render
  {
    name: "lint",
    fr: "FR3",
    description:
      "Lint a composition or an asset: data rules (tokens, timeline, beat grid, springs settling, dead holds, reading time) and, unless render=false, render rules in light and dark (safe area, overflow, overlap, contrast). Every issue carries a fix hint.",
    input: {
      type: "object",
      properties: {
        composition: S.composition,
        asset: S.asset,
        lang: S.lang,
        render: { type: "boolean", default: true },
      },
    },
    positional: ["composition"],
    run: async (ctx, i) => {
      needTarget(i);
      const r = await lint(ctx, i);
      return { ...r, issues: r.issues.map(byElement) };
    },
  },
  {
    name: "motion",
    fr: "FR3",
    description:
      "Motion table of a composition or an asset: every keyframed move with its element, time, preset and role (none = hand-keyed), from → to, spring (stiffness, damping, and by feel: bounce and perceived duration), overshoot, settle seconds and peak edge speed in px/s at 1080p. The numbers the motion rules audit. search kind preset lists the presets to move with; features measures one element.",
    input: {
      type: "object",
      properties: {
        composition: S.composition,
        asset: S.asset,
        element: S.element,
      },
    },
    positional: ["composition"],
    run: (ctx, i) => {
      needTarget(i);
      const c = ctx.project.compiled(target(i));
      const only = i.element ? MG.groupOf(c, i.element) : undefined;
      return c.groups
        .filter((g) => !only || g === only)
        .flatMap((g) =>
          [
            ...g.layers.filter((l) => only || !i.element || l.id === i.element),
            ...(g.camera && (only || !i.element) ? [g.camera] : []),
          ].flatMap((l) =>
            layerMoves(c, l, l.id === "@camera" ? g.start : l.start).map(
              ({ curve, ...m }) => ({
                ...(g.id ? { in: g.id } : {}),
                element: l.id,
                ...m,
                ...(curve
                  ? {
                      ...(curve.bezier
                        ? { bezier: curve.bezier }
                        : curve.curve
                          ? { curve: curve.curve, dur: curve.dur }
                          : {
                              stiffness: curve.stiffness,
                              damping: curve.damping,
                              bounce: curve.bounce,
                              dur: curve.dur,
                            }),
                      overshoot: curve.overshoot,
                      settle: curve.settle,
                    }
                  : { unresolved: true }),
              }),
            ),
          ),
        );
    },
  },
  {
    name: "show_in_studio",
    writes: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Points the person's Studio at something, so they look at what you mean: opens the composition (or asset) in a tab, goes to second t, and picks the element; or, with guide, plays the onboarding (a pointer shows each task on the real Studio, then the person does it) or a panel's own guide (how a panel is used, by mouse, touchpad and touch). Nothing in the project changes; an open Studio follows at once.",
    input: {
      type: "object",
      properties: {
        composition: S.composition,
        asset: {
          type: "string",
          description: "Asset name, instead of composition",
        },
        t: { type: "number", minimum: 0, description: "Second to go to" },
        element: {
          type: "string",
          description:
            "An element to pick (an element id is the same in every composition nested in it)",
        },
        guide: {
          type: "string",
          enum: [
            "onboarding",
            "studio",
            "library",
            "timeline",
            "preview",
            "chat",
            "comments",
            "history",
            "exports",
            "projects",
          ],
          description:
            "Plays a guide instead. onboarding (studio is the same one): six tasks (new composition, Claude Code as the agent, a stretch on the timeline, feedback, a message and its reply, an @-mentioned picture put to use); in each a pointer does it on the real Studio, then the person does it. library, timeline, preview, chat, comments (feedback), history, exports, projects: that panel's own guide, as its tab's ⓘ plays it (the pointer shows each use and says the mouse, touchpad and touch ways; rows the library demo needs are shown for the guide only, never saved).",
        },
        task: {
          type: "string",
          enum: [
            "composition",
            "agent",
            "range",
            "feedback",
            "chat",
            "mention",
            "find",
            "filter",
            "pick",
            "bring",
            "scrub",
            "zoom",
            "brush",
            "circle",
            "write",
            "model",
            "say",
            "narrow",
            "go",
            "read",
            "back",
            "snapshot",
            "start",
            "queue",
            "switch",
            "new",
            "move",
          ],
          description:
            "With guide: start at this task. onboarding: composition … mention; library: find, filter, pick, bring; timeline: scrub, zoom, brush; preview: scrub, pick, circle; chat: write, mention, model; comments: say, narrow, go; history: read, back, snapshot; exports: start, queue; projects: switch, new, move.",
        },
        auto: {
          type: "boolean",
          description:
            "With guide: it goes on by itself and skips the person's turns, for a recording.",
        },
      },
    },
    run: (ctx, i) => {
      if (!i.composition && !i.asset && !i.guide)
        throw new Error("say what to show: composition, asset or guide");
      if (
        i.composition &&
        !ctx.project.list("compositions").includes(i.composition)
      )
        throw new Error(`no composition "${i.composition}"`);
      if (i.asset && !ctx.project.list("assets").includes(i.asset))
        throw new Error(`no asset "${i.asset}"`);
      // the Studio hears this file change on its event stream; out/ is never versioned
      const show = { ...i, at: new Date().toISOString() };
      fs.mkdirSync(path.join(ctx.project.dir, "out"), { recursive: true });
      fs.writeFileSync(
        path.join(ctx.project.dir, "out", "show.json"),
        JSON.stringify(show),
      );
      return show;
    },
  },
  {
    name: "elements_at",
    fr: "FR4",
    description:
      'What is on screen (headless): the nested compositions showing (in a transition, both), and every visible element (its id, the id edit_elements takes) with its box in composition pixels, the nested composition it is in (in), the asset it shows and the good/bad examples judged on it. t is one time, or a list of times (one answer each). With to, the stretch from t to to: every element seen in it once, with when it is first and last on screen and its box then (boxTo when it moved), e.g. what shows during a transition. With region, only the elements overlapping it. Use it to find which element a person means by "that, there", and to check a change landed where it should.',
    input: {
      type: "object",
      required: ["t"],
      properties: {
        composition: S.composition,
        asset: S.asset,
        t: {
          anyOf: [
            S.time,
            { type: "array", items: S.time, minItems: 1, maxItems: 20 },
          ],
        },
        to: {
          ...S.time,
          description:
            'End of a stretch from t (seconds, "80f" or "4b"): what is on screen at any time in it',
        },
        region: {
          type: "object",
          required: ["x", "y", "w", "h"],
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            w: { type: "number" },
            h: { type: "number" },
          },
          description:
            "Only elements overlapping this rectangle, in composition pixels",
        },
      },
    },
    positional: ["composition", "t"],
    run: async (ctx, i) => {
      needTarget(i);
      const c = ctx.project.compiled(target(i));
      const examples = new Library(ctx.project).examples(
        i.composition ? { composition: i.composition } : { asset: i.asset },
      );
      // the renderer says layer and group; the answer says element and the composition it is in
      const judged = <L extends { layer: string; group?: string }>({
        layer: element,
        group,
        ...l
      }: L) => {
        const asset = MG.layerOf(c, element)?.use ?? null;
        const name = MG.layerOf(c, element)?.name;
        const on = examples.filter(
          (e) =>
            e.layers?.includes(element) ||
            e.layer === element ||
            (asset && e.track === asset),
        );
        return {
          element,
          ...(name !== undefined ? { name } : {}),
          ...(group ? { in: group } : {}),
          ...l,
          asset,
          good: on.filter((e) => e.verdict === "good").map((e) => e.id),
          bad: on.filter((e) => e.verdict === "bad").map((e) => e.id),
        };
      };
      const last = Math.max(0, c.frames - 1);
      const clamp = (f: number) => Math.min(last, Math.max(0, f));
      if (i.to !== undefined) {
        if (Array.isArray(i.t))
          throw new Error("with to, t is one time: the start of the stretch");
        const [a, b] = [
          clamp(toFrame(ctx, i, i.t)),
          clamp(toFrame(ctx, i, i.to)),
        ].sort((x, y) => x - y);
        // every frame of a short stretch, at most 48 through a long one
        const step = Math.max(1, Math.ceil((b - a) / 48));
        const frames: number[] = [];
        for (let f = a; f <= b; f += step) frames.push(f);
        if (frames.at(-1) !== b) frames.push(b);
        const seen = await layersAt(
          ctx.renderer,
          target(i),
          frames.map((f) => f / c.meta.fps),
          i.region,
        );
        return {
          from: +(a / c.meta.fps).toFixed(3),
          to: +(b / c.meta.fps).toFixed(3),
          compositions: [...new Set(seen.flatMap((s) => s.groups))],
          elements: overStretch(frames, c.meta.fps, seen).map(judged),
        };
      }
      const frames = (Array.isArray(i.t) ? i.t : [i.t]).map(
        (t: number | string) => clamp(toFrame(ctx, i, t)),
      );
      const seen = await layersAt(
        ctx.renderer,
        target(i),
        frames.map((f) => f / c.meta.fps),
        i.region,
      );
      const one = (f: number, r: (typeof seen)[number]) => ({
        t: +(f / c.meta.fps).toFixed(3),
        frame: f,
        compositions: r.groups,
        elements: r.layers.map(judged),
      });
      return Array.isArray(i.t)
        ? frames.map((f, k) => one(f, seen[k]))
        : one(frames[0], seen[0]);
    },
  },
  {
    name: "still",
    fr: "FR4",
    description:
      'Render PNG frames of a composition or asset at the given times (headless). Times snap to whole frames; t: [2.5, "80f", "4b"].',
    input: {
      type: "object",
      required: ["t"],
      properties: {
        composition: S.composition,
        asset: S.asset,
        t: { type: "array", items: S.time, minItems: 1 },
        theme: S.theme,
        lang: S.lang,
      },
    },
    positional: ["composition", "t"],
    image: true,
    run: async (ctx, i) => {
      needTarget(i);
      const dir = path.join(
        ctx.outDir,
        "stills",
        (i.asset || i.composition) + langSuffix(i),
      );
      const files = await ctx.renderer.stills(
        target(i),
        i.t.map((t: number | string) => toFrame(ctx, i, t)),
        { theme: i.theme, outDir: dir },
      );
      return files.map((f) => ({
        frame: f.frame,
        t: +f.t.toFixed(3),
        file: rel(ctx, f.file),
      }));
    },
  },
  {
    name: "look",
    idempotent: true,
    fr: "FR4",
    description:
      "See a composition, asset, reference video, picture or video under media/, component or judged example as one image: at t one frame; over a stretch (from/to, an element, or neither: the whole) a grid of frames, each with its time under it. The finished video: render.",
    input: {
      type: "object",
      properties: {
        composition: S.composition,
        asset: S.asset,
        reference: S.reference,
        media: {
          type: "string",
          description:
            "A picture or video under media/, e.g. media/photo.webp (search kind media)",
        },
        component: { type: "string", description: "Component tag" },
        example: { type: "string", description: "Judged example id" },
        t: S.time,
        from: S.time,
        to: S.time,
        element: S.element,
        grid: { enum: GRIDS, default: "2x2", description: "Columns x rows" },
        max_edge: {
          type: "integer",
          minimum: 256,
          maximum: 2048,
          default: 1280,
          description: "Longer side of the image, px",
        },
        theme: S.theme,
        lang: S.lang,
      },
    },
    positional: ["composition", "t"],
    image: true,
    run: async (ctx, i) => {
      const seen = await look(ctx, i);
      // what was written about it before, or a reminder to write it now: the next turn then reads instead of looking
      const media = i.media ?? i.reference;
      let ref = media
        ? `media:${filePath(ctx.project.dir, String(media))}`
        : i.component
          ? `component:${i.component}`
          : i.asset
            ? `asset:${i.asset}`
            : i.composition
              ? `composition:${i.composition}`
              : undefined;
      if (!ref) return seen;
      // a file by its id, as describe keeps it
      if (ref.startsWith("media:"))
        ref = describedRef(ref, ctx.project.dir).ref;
      const d = descriptionOf(ctx.project, ref);
      if (d)
        return {
          ...seen,
          described: {
            text: d.text,
            ...(d.spans ? { spans: d.spans } : {}),
            ...(d.stale ? { stale: true } : {}),
          },
        };
      // a composition changes as it is edited: only the files and parts it is made from are worth describing on sight
      return ref.startsWith("composition:")
        ? seen
        : {
            ...seen,
            describe: `nothing describes ${ref} yet: say what it shows with describe (spans for a video)`,
          };
    },
  },
  {
    name: "sheet",
    fr: "FR4",
    description:
      "Contact sheet (PNG grid) of a composition: several frames per shot (each composition nested in it, or the whole when it nests none), labelled with their time. For exact times use still; to see motion, preview.",
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        theme: S.theme,
        lang: S.lang,
        per: {
          type: "integer",
          minimum: 1,
          maximum: 6,
          default: 3,
          description: "Frames per shot",
        },
      },
    },
    positional: ["composition"],
    image: true,
    run: async (ctx, i) => {
      const c = ctx.project.compiled(target(i));
      const files = await ctx.renderer.stills(
        target(i),
        keyFrames(c, i.per || i.perScene || 3),
        {
          theme: i.theme,
          outDir: path.join(ctx.outDir, "tmp", i.composition + langSuffix(i)),
        },
      );
      const out = contactSheet(
        files,
        path.join(
          ctx.outDir,
          `${i.composition}${langSuffix(i)}-sheet${i.theme ? "-" + i.theme : ""}.png`,
        ),
      );
      return { file: rel(ctx, out) };
    },
  },
  {
    name: "pin",
    writes: true,
    fr: "FR4",
    description:
      "Freeze a composition as it is now, for a render later: returns a name (<composition>@<n>) that render takes as its composition and that keeps showing this version, whatever is edited after (its assets, translations and tokens too). A render of a pin releases it when it finishes; release=true drops one unused. Pins last while the server runs.",
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        lang: S.lang,
        release: { type: "boolean", default: false },
      },
    },
    positional: ["composition"],
    run: (ctx, i) => {
      if (i.release) return { released: ctx.project.unpin(i.composition) };
      ctx.project.get("compositions", i.composition); // fails when there is no such composition
      return { pin: ctx.project.pin(i.composition, i.lang) };
    },
  },
  {
    name: "render",
    writes: true,
    idempotent: true,
    fr: "FR4",
    description:
      'Render a composition, or one part of it (the time of an element, or from/to), to MP4: H.264, frame-exact, parallel workers. lang picks the language; lang="all" writes one video per language (<name>-<lang>.mp4). quality "draft" encodes fast at a lower quality; scale renders fewer pixels (0.5: 960×540 for 1080p). What is rendered is the composition as it was when render was called: edits made while it runs do not change it (a pin from `pin` freezes it earlier). For a quick look use preview.',
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        element: S.element,
        from: S.time,
        to: S.time,
        theme: S.theme,
        lang: {
          ...S.lang,
          pattern: "^(all|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$",
          description:
            S.lang.description + '. "all" renders one video per language',
        },
        quality: {
          enum: ["final", "draft"],
          default: "final",
          description:
            "final: x264 medium, CRF 18; draft: x264 ultrafast, CRF 26, for a quick check",
        },
        encode: {
          type: "object",
          description:
            "Advanced encoding, over quality: codec (h264, or h265 for smaller files), crf (0-51, lower is better; h264 18 looks lossless, 23 is the usual default) or bitrate (kbps, a target instead of a constant quality), preset (encoder speed: slower makes smaller files of the same quality), keyframe (seconds between keyframes), audio (the sound in kbps). The web version encodes by bitrate: a crf there becomes a bitrate and preset does not apply.",
          additionalProperties: false,
          properties: {
            codec: { enum: ["h264", "h265"] },
            crf: { type: "number", minimum: 0, maximum: 51 },
            bitrate: { type: "number", minimum: 100, maximum: 200000 },
            preset: { enum: [...PRESETS] },
            keyframe: { type: "number", minimum: 0.1, maximum: 60 },
            audio: { type: "number", minimum: 32, maximum: 512 },
          },
        },
        scale: {
          type: "number",
          minimum: 0.25,
          maximum: 1,
          default: 1,
          description: "Pixel scale of the video",
        },
        workers: { type: "integer", minimum: 1, maximum: 8, default: 3 },
        out: { type: "string" },
        background: S.background,
      },
    },
    positional: ["composition"],
    run: async (ctx, i) => {
      const all = i.lang === "all";
      if (all && i.out)
        throw new Error(
          'out names one file; with lang "all" the videos go to out/<name>-<lang>.mp4',
        );
      const pinned = ctx.project.isPinned(i.composition);
      if (all && pinned)
        throw new Error(
          "a pin is in one language: pin each language and render each pin",
        );
      const name = Project.unpinned(i.composition);
      const langs: (string | undefined)[] = all
        ? ctx.project.langs()
        : [i.lang];
      // the composition as it is now: edits made while it renders do not change it
      const pins: string[] = [];
      const items = langs.map((lang) => {
        const composition = pinned
          ? i.composition
          : ctx.project.pin(i.composition, lang);
        pins.push(composition);
        // a pin is already in its language
        const one = { ...i, composition, lang: undefined };
        const rg = range(ctx, one);
        const part =
          i.element || i.from !== undefined || i.to !== undefined
            ? `-f${rg.fromFrame}-${rg.toFrame}`
            : "";
        const pinLang = Project.pinLang(composition);
        const suffix = pinLang ? "-" + pinLang : "";
        const out = path.resolve(
          ctx.project.dir,
          i.out ||
            path.join(
              ctx.outDir,
              `${name}${suffix}${part}${i.theme ? "-" + i.theme : ""}.mp4`,
            ),
        );
        return {
          rg,
          target: target(one),
          options: {
            out,
            workers: i.workers || 3,
            theme: i.theme,
            range: rg,
            scale: i.scale ?? 1,
            fast: i.quality === "draft",
            encode: i.encode,
          },
        };
      });
      const release = () => pins.forEach((p) => ctx.project.unpin(p));
      const program = (onFrame?: Progress) =>
        ctx.renderer.videosE(items, onFrame);
      if (background(ctx, i)) {
        const job = ctx.renderer.start("render", i, program);
        const done = (j: { id: string; status: string }) => {
          if (j.id !== job.id || j.status === "running") return;
          ctx.renderer.off("job", done);
          release();
        };
        ctx.renderer.on("job", done);
        return job;
      }
      let rs;
      try {
        rs = await ctx.renderer.run(program());
      } finally {
        release();
      }
      const out = rs.map((r, k) => ({
        ...r,
        ...(all ? { lang: langs[k] } : {}),
        out: rel(ctx, r.out),
        from: +items[k].rg.from.toFixed(3),
        to: +items[k].rg.to.toFixed(3),
      }));
      return all ? out : out[0];
    },
  },
  {
    name: "preview",
    fr: "FR4",
    description:
      'Quick headless look at part of a composition or an asset: a small, fast-encoded MP4 of the range plus a strip of frames across it (returned as an image). Pick the part with element (an element or nested composition), or from/to (seconds, "80f", "4b").',
    input: {
      type: "object",
      properties: {
        composition: S.composition,
        asset: S.asset,
        element: S.element,
        from: S.time,
        to: S.time,
        theme: S.theme,
        lang: S.lang,
        scale: {
          type: "number",
          minimum: 0.1,
          maximum: 1,
          default: 0.5,
          description:
            "Pixel scale: 0.5 renders 960×540 for a 1080p composition",
        },
        strip: {
          type: "integer",
          minimum: 0,
          maximum: 12,
          default: 6,
          description: "Frames in the strip image (0 = none)",
        },
        video: { type: "boolean", default: true },
        background: S.background,
      },
    },
    positional: ["composition"],
    image: true,
    run: async (ctx, i) => {
      needTarget(i);
      const rg = range(ctx, i);
      const name = `${i.asset || i.composition}${langSuffix(i)}-f${rg.fromFrame}-${rg.toFrame}${i.theme ? "-" + i.theme : ""}`;
      const program = (onFrame?: Progress) =>
        ctx.renderer.previewE(target(i), {
          range: rg,
          theme: i.theme,
          scale: i.scale,
          strip: i.strip,
          video: i.video !== false,
          outDir: path.join(ctx.outDir, "preview"),
          name,
          onFrame,
        });
      if (background(ctx, i)) return ctx.renderer.start("preview", i, program);
      const r = await ctx.renderer.run(program());
      return {
        ...r,
        from: +rg.from.toFixed(3),
        to: +rg.to.toFixed(3),
        video: r.video && rel(ctx, r.video),
        file: r.strip && rel(ctx, r.strip),
        strip: undefined,
      };
    },
  },
  {
    name: "jobs",
    writes: true,
    fr: "FR4",
    description:
      "Background render jobs (render with background: true) with status and progress (done/total frames). With job, that one job; wait=true waits for it to finish; cancel=true stops it (frames already rendered stay cached, so rendering again reuses them).",
    input: {
      type: "object",
      properties: {
        job: { type: "string" },
        wait: { type: "boolean", default: false },
        cancel: { type: "boolean", description: "With job: stop it" },
      },
    },
    run: async (ctx, i) =>
      i.job
        ? i.cancel
          ? ctx.renderer.cancel(i.job)
          : i.wait
            ? ctx.renderer.wait(i.job)
            : ctx.renderer.describe(i.job)
        : ctx.renderer.list(),
  },
  {
    name: "cancel",
    writes: true,
    idempotent: true,
    fr: "FR4",
    description:
      "Stop a background render job (render with background: true). Its pages close and its encoder is killed; frames already rendered stay in the frame cache, so rendering again reuses them. A job that has ended stays as it was. Returns the job; jobs lists them.",
    input: {
      type: "object",
      required: ["job"],
      properties: {
        job: {
          type: "string",
          description: "The job id render or jobs returned",
        },
      },
    },
    positional: ["job"],
    run: (ctx, i) => ctx.renderer.cancel(i.job),
  },
  {
    name: "ci",
    writes: true,
    fr: "FR5",
    description:
      "Project CI: lint every composition and asset (render rules, light + dark), render key frames and compare them with the golden frames, and write contact sheets and out/ci/report.json. It renders, so it is slow: while working use lint on one composition, and run ci before you finish. update=true rewrites the goldens with what renders now; do that only once the person agreed to the new look.",
    input: {
      type: "object",
      properties: {
        update: {
          type: "boolean",
          default: false,
          description: "Replace the golden frames with the ones rendered now",
        },
        composition: S.composition,
      },
    },
    run: (ctx, i) => ci(ctx, i),
  },
  {
    name: "compare",
    fr: "FR5",
    description:
      'Compare a stretch of a composition with the same stretch of a reference video, frame by frame: how much is on screen (ink), where it sits, how sharp it is. Returns the lag that lines them up (positive: the composition is late), when each arrives and lands, and plain findings ("arrives sharp where the reference arrives blurred"), plus referenceEase: the reference move as a { curve: "linear(…)", dur } ease to put on the step that copies it. Name a mark on a reference (example: its id) to compare exactly the marked seconds and the circled part of the frame; or give reference, ref_t, dur and region ([x, y, w, h] fractions) by hand. t is where the copy starts in the composition (default: the same second as in the reference).',
    input: {
      type: "object",
      required: ["composition"],
      properties: {
        composition: S.composition,
        example: {
          type: "string",
          description:
            "A mark on a reference video (search kind example { reference }): its stretch and region are compared",
        },
        reference: {
          type: "string",
          description:
            "Reference video: a path in the project (media/ref.mov) or an absolute path",
        },
        t: {
          ...S.time,
          description: "Start in the composition (default: ref_t)",
        },
        ref_t: {
          type: "number",
          minimum: 0,
          description: "Start in the reference, seconds",
        },
        dur: {
          type: "number",
          exclusiveMinimum: 0,
          maximum: 10,
          description: "Seconds to compare",
        },
        region: {
          type: "array",
          items: { type: "number", minimum: 0, maximum: 1 },
          minItems: 4,
          maxItems: 4,
        },
        theme: S.theme,
        rows: {
          type: "boolean",
          default: false,
          description: "Include the per-frame measurements",
        },
      },
    },
    positional: ["composition", "reference"],
    run: async (ctx, i) => {
      if (i.example) {
        const e = new Library(ctx.project)
          .examples()
          .find((x) => x.id === i.example);
        if (!e) throw new Error(`no example "${i.example}"`);
        if (!e.reference)
          throw new Error(`example ${e.id} is not a mark on a reference video`);
        const ref = probeReference(ctx.project.dir, e.reference);
        const from = e.from ?? e.t ?? 0;
        i.reference ??= e.reference;
        i.ref_t ??= from;
        i.dur ??= Math.min(
          10,
          Math.max(1 / ref.fps, (e.to ?? from + 1) - from),
        );
        if (e.region && !i.region)
          i.region = [
            e.region.x / ref.width,
            e.region.y / ref.height,
            e.region.w / ref.width,
            e.region.h / ref.height,
          ];
      }
      if (!i.reference || i.ref_t === undefined || !i.dur)
        throw new Error("give example, or reference, ref_t and dur");
      i.t ??= i.ref_t;
      const c = ctx.project.compiled(target(i));
      const fps = c.meta.fps;
      const first = toFrame(ctx, i, i.t);
      const n = Math.min(Math.round(i.dur * fps), c.frames - first);
      const ref = referenceFile(ctx.project.dir, i.reference);
      const region = i.region as Region | undefined;
      const stills = await ctx.renderer.stills(
        target(i),
        Array.from({ length: n }, (_, k) => first + k),
        {
          theme: i.theme,
          outDir: path.join(ctx.outDir, "tmp", "compare-" + i.composition),
        },
      );
      const r = compareSeries(
        videoFrames(ref, i.ref_t, n, fps, region).map(measure),
        imageFrames(
          stills.map((s) => s.file),
          region,
        ).map(measure),
        fps,
      );
      return {
        ...(i.example
          ? {
              example: i.example,
              reference: i.reference,
              ref_t: i.ref_t,
              dur: i.dur,
              region: i.region,
            }
          : {}),
        ...(i.rows ? r : { ...r, rows: undefined }),
      };
    },
  },
  {
    name: "list_projects",
    fr: "FR1",
    description:
      "Every project this person works on (kept in the MOGA home, MOGA_HOME or ~/.moga), the one opened last first: id, folder, name; a project whose folder is gone is marked missing, and one the AI is still answering in (on this server, after its window went back to the start screen) is marked working. The Studio opens each in its own window, and the HTTP API serves one at /p/<id>/.",
    input: { type: "object", properties: {} },
    run: () =>
      projects
        .listProjects()
        .map((p) => (workingIn(p.dir) ? { ...p, working: true } : p)),
  },
  {
    name: "open_project",
    writes: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Remember a project folder (one with moga.json) and mark it opened now; returns its id.",
    input: {
      type: "object",
      required: ["dir"],
      properties: { dir: { type: "string" } },
    },
    positional: ["dir"],
    run: (_ctx, i) => projects.openProject(i.dir),
  },
  {
    name: "indexed_folders",
    fr: "FR1",
    description:
      "The folders this person keeps projects in (a synced drive, a shared disk): every project in one lists with search kind project (found: that folder) without being opened first, so work continues on another computer from the files alone.",
    input: { type: "object", properties: {} },
    run: () => projects.indexedFolders(),
  },
  {
    name: "index_folder",
    writes: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Index a folder this person keeps projects in (a synced drive, a shared disk), so search kind project lists every project in it without opening each; remove=true stops indexing it (its files stay). Kept in the MOGA home, not in a project; indexing a folder twice changes nothing. Returns the indexed folders.",
    input: {
      type: "object",
      required: ["dir"],
      properties: {
        dir: { type: "string", description: "Absolute path of the folder" },
        remove: {
          type: "boolean",
          default: false,
          description: "Stop indexing dir instead",
        },
      },
    },
    positional: ["dir"],
    run: (_ctx, i) => projects.indexFolder(i.dir, i.remove),
  },
  {
    name: "export_project",
    writes: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Copy this project (its folder, all but out/) to <to>/<its name>: by default into the first indexed folder, where search kind project finds it on any computer that indexes that folder. Returns where it went.",
    input: {
      type: "object",
      properties: {
        to: {
          type: "string",
          description:
            "The folder to put it in (default: the first indexed folder)",
        },
      },
    },
    run: (ctx, i) => projects.exportProject(ctx.project.dir, i.to),
  },
  {
    name: "pack_project",
    writes: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Write this project as one .moga file (its folder zipped, all but out/) to out/<name>.moga, to send or to open in MOGA elsewhere: the desktop app or trymoga.app open it with open_pack. Returns the file and its size.",
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const bytes = projects.packProject(ctx.project.dir);
      const file = path.join(
        ctx.outDir,
        `${ctx.project.name.replace(/[\\/:*?"<>|]/g, "-")}.moga`,
      );
      fs.mkdirSync(ctx.outDir, { recursive: true });
      fs.writeFileSync(file, bytes);
      return { file, bytes: bytes.length };
    },
  },
  {
    name: "reveal",
    writes: true,
    fr: "FR4",
    description:
      "Show a file in the system's file manager on the computer MOGA runs on, selected where the system can (Finder: open -R; Explorer: /select; elsewhere its folder opens): an exported video, a .moga file. path is absolute or relative to the project. Returns the path.",
    input: {
      type: "object",
      required: ["path"],
      properties: { path: { type: "string", minLength: 1 } },
    },
    run: (ctx, i) => {
      const f = path.resolve(ctx.project.dir, i.path);
      if (!fs.existsSync(f)) throw new Error(`no such file: ${f}`);
      const [cmd, args] =
        process.platform === "darwin"
          ? ["open", ["-R", f]]
          : process.platform === "win32"
            ? ["explorer.exe", [`/select,${f}`]]
            : ["xdg-open", [path.dirname(f)]];
      spawn(cmd, args, { detached: true, stdio: "ignore" })
        .on("error", () => {})
        .unref();
      return { path: f };
    },
  },
  {
    name: "open_pack",
    writes: true,
    fr: "FR1",
    description:
      "Open a .moga project file (pack_project, from the desktop app or trymoga.app) as a new project in the MOGA home: data is its bytes in base64, or path where it is. name names the copy (default: the name it was packed with; a taken name gets -2). Returns the project; open it in the Studio by its id.",
    input: {
      type: "object",
      properties: {
        data: { type: "string", description: "The file, base64" },
        path: { type: "string" },
        name: { type: "string", maxLength: 80 },
      },
    },
    run: (_ctx, i) => {
      if (!i.data && !i.path)
        throw new Error("give the bytes (data) or where the file is (path)");
      return projects.openPack(
        i.data ? Buffer.from(i.data, "base64") : fs.readFileSync(i.path),
        i.name,
      );
    },
  },
  {
    name: "new_project",
    writes: true,
    fr: "FR1",
    description:
      "Make a project: empty (moga.json, compositions/, assets/, media/), or with sample: a copy of MOGA's sample project (a short film with footage, pictures and music to try things on; the copy is the person's own). In dir, or a folder named after it in the MOGA home; a sample already copied there is opened again. Returns its id.",
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "Project name",
        },
        dir: {
          type: "string",
          description:
            "Folder to make it in (default: one named after it in the MOGA home)",
        },
        sample: {
          type: "boolean",
          description: "Start from MOGA's sample project.",
        },
        lang: {
          type: "string",
          description:
            "The sample's language: zh (and zh-Hant) for the Chinese one, anything else for the English one. Default en.",
        },
      },
    },
    positional: ["name"],
    run: (_ctx, i) => projects.newProject(i.name, i.dir, !!i.sample, i.lang),
  },
  {
    name: "import_item",
    fr: "FR1",
    description:
      "Copy a composition or an asset into this project from another project (project: its id, from search kind project, with kind and name) or from an exported bundle (bundle: a .moga folder, or a .moga.zip file, from export_item; kind and name default to what it holds): with the assets its elements use, its media files, the translations of its strings and the project tokens it names (added only where this project lacks them; ones already here win). The copy is this project's own: editing it never changes the original. It remembers where it came from (meta.from / from: project, name, version). An asset already here and the same is shared; one that differs is copied as <name>-2 and the copy points at it. as names the copy (a free name is found otherwise). kind taste brings another project's taste (its TASTE.md: motion presets and limits, rules learned from feedback with their cases, tokens, its prose, its own style package, and the rule files in rules/*.md, added where missing): with no TASTE.md here it is taken whole, otherwise only what is missing is added and what this taste already says is kept. Read warnings: what may not read the same here.",
    mutates: true,
    input: {
      type: "object",
      properties: {
        project: { type: "string", pattern: "^p[0-9a-f]{10}$" },
        bundle: {
          type: "string",
          description: "A .moga folder, or a .moga.zip file, from export_item",
        },
        kind: { enum: ["composition", "asset", "taste"] },
        name: { type: "string" },
        as: { type: "string" },
      },
    },
    positional: ["bundle"],
    run: (ctx, i) => {
      if (!i.project === !i.bundle)
        throw new Error(
          "give project (an id from search kind project) or bundle (a .moga folder), one of them",
        );
      if (i.bundle) {
        // a zipped bundle (export_item zip) is unpacked into a temp folder first, removed once it is copied
        const zipped = fs
          .statSync(i.bundle, { throwIfNoEntry: false })
          ?.isFile()
          ? exchange.unzipBundle(i.bundle)
          : null;
        const dir = zipped?.dir ?? i.bundle;
        try {
          const b = exchange.readBundle(dir);
          if ((i.kind ?? (b.kind === "taste" ? "taste" : "")) === "taste")
            return exchange.importTaste(
              dir,
              ctx.project,
              b.from.projectName ?? b.name,
            );
          const kind = i.kind
            ? i.kind === "composition"
              ? "compositions"
              : "assets"
            : (b.kind as exchange.Kind);
          const name = i.name ?? b.name;
          return exchange.copyInto(
            new ProjectDir(dir),
            ctx.project,
            kind,
            name,
            { as: i.as, from: b.name === name ? b.from : undefined },
          );
        } finally {
          if (zipped) fs.rmSync(zipped.root, { recursive: true, force: true });
        }
      }
      const other = new ProjectDir(projects.projectById(i.project).dir);
      if (i.kind === "taste")
        return exchange.importTaste(other.dir, ctx.project, other.name);
      if (!i.kind || !i.name)
        throw new Error("give kind and name: what to copy from that project");
      const kind = i.kind === "composition" ? "compositions" : "assets";
      return exchange.copyInto(other, ctx.project, kind, i.name, { as: i.as });
    },
  },
  {
    name: "update_original",
    fr: "FR1",
    description:
      "Write this copy (of a composition or asset taken from another project with import_item) back over its original, in that project: the original project records it as a version of its own, which can be restored there. Use it only when the person asks to change the original too; by default a copy is changed on its own.",
    mutates: true,
    input: {
      type: "object",
      required: ["kind", "name"],
      properties: {
        kind: { enum: ["composition", "asset"] },
        name: { type: "string" },
        message: { type: "string" },
      },
    },
    run: async (ctx, i) => {
      const kind = i.kind === "composition" ? "compositions" : "assets";
      const x = ctx.project.get(kind as "compositions", i.name) as {
        meta?: { from?: { project: string } };
        from?: { project: string };
      };
      const from = kind === "compositions" ? x.meta?.from : x.from;
      if (!from)
        throw new Error(
          `"${i.name}" was not copied from another project: there is no original to change`,
        );
      const origin = new ProjectDir(projects.projectById(from.project).dir);
      const who = commitOf(ctx, "update_original", i);
      const r = await history.around(
        origin,
        {
          ...who,
          message: i.message || `从「${ctx.project.name}」改了原件 ${i.name}`,
        },
        () => exchange.pushBack(ctx.project, origin, kind, i.name),
      );
      // the copy now follows the version it wrote
      const v = history.head(origin)?.id;
      const now = ctx.project.get(kind as "compositions", i.name) as any;
      if (kind === "compositions")
        now.meta.from = { ...now.meta.from, version: v };
      else now.from = { ...now.from, version: v };
      ctx.project.put(kind, i.name, now);
      return { ...r, version: v };
    },
  },
  {
    name: "export_item",
    writes: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Write a composition or an asset to <to>/<name>.moga (to defaults to out/exports), a folder anyone can send to another person or computer and import with import_item { bundle }: with the assets its elements use, the media files they point at, the translations of its strings (locales/), the project tokens it names that MOGA does not define (tokens.json) and the motion presets its taste defines. Returns what went in; missing lists media it points at that are not on disk. kind taste writes the project's taste instead (TASTE.md with its rules and their cases, the rule files in rules/*.md, and its own style package) to <to>/<name or taste>.moga; on the CLI `moga export-item taste <to>` works too.",
    input: {
      type: "object",
      required: ["kind"],
      properties: {
        kind: { enum: ["composition", "asset", "taste"] },
        name: {
          type: "string",
          description:
            "The composition or asset (for taste: the bundle's name, default taste)",
        },
        to: {
          type: "string",
          description:
            "The folder to write the bundle in (default out/exports, where an earlier bundle of the same name is replaced)",
        },
        zip: {
          type: "boolean",
          default: false,
          description:
            "Write it as one file, <name>.moga.zip, instead of a folder (for a browser download or an email)",
        },
      },
    },
    positional: ["kind", "name", "to"],
    run: (ctx, i) => {
      // `export-item taste <to>`: a taste needs no name, so the second word is where it goes
      if (i.kind === "taste")
        return i.to
          ? exchange.exportTaste(ctx.project, i.to, i.name)
          : (() => {
              if (!i.name)
                throw new Error("give to: the folder to write the bundle in");
              return exchange.exportTaste(ctx.project, i.name);
            })();
      if (!i.name)
        throw new Error("give name: the composition or asset to export");
      // out/exports is MOGA's own: exporting again replaces the bundle there (a folder given is never overwritten)
      const to = i.to ?? path.join(ctx.outDir, "exports");
      const kind = i.kind === "composition" ? "compositions" : "assets";
      if (!i.zip) {
        if (!i.to)
          fs.rmSync(path.join(to, `${i.name}.moga`), {
            recursive: true,
            force: true,
          });
        return exchange.exportBundle(ctx.project, kind, i.name, to);
      }
      // the folder is made in a temp folder of its own and zipped: only the .zip lands in `to`
      const file = path.resolve(to, `${i.name}.moga.zip`);
      if (i.to && fs.existsSync(file))
        throw new Error(`${file} exists already`);
      // the temp folder may not exist yet in the web version's in-memory file system
      fs.mkdirSync(os.tmpdir(), { recursive: true });
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "moga-export-"));
      try {
        const r = exchange.exportBundle(ctx.project, kind, i.name, tmp);
        const bytes = exchange.zipBundle(r.bundle);
        fs.mkdirSync(to, { recursive: true });
        fs.writeFileSync(file, bytes);
        return { ...r, bundle: file, bytes: bytes.length };
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
  {
    name: "history",
    fr: "FR1",
    description:
      "The version history, read-only. Alone: every commit, newest first (a change to a composition, asset, template, TASTE.md or moga.json, with its author: the person, or an agent with its conversation turn; the operation, a message and the files it changed); path= only those that changed that file, snapshots=true only named versions. commit (or from..to, to defaulting to now): what that change did, element by element, with each field before and after, where it is on the timeline and what the person decided. commit with path: that file as it was then. pending=true: what agents changed that no one has looked at yet, one batch per agent run (all=true: decided ones too). restore goes back to a version, undo takes back the last change.",
    input: {
      type: "object",
      properties: {
        commit: {
          type: "string",
          description:
            "A commit id: what it changed, or with path that file as it was then",
        },
        from: {
          type: "string",
          description: "With to: what changed over that stretch of commits",
        },
        to: { type: "string", description: "Default: now" },
        path: {
          type: "string",
          description:
            "A file, e.g. compositions/teaser.json or assets/botCard.json",
        },
        snapshots: { type: "boolean", default: false },
        pending: {
          type: "boolean",
          description: "What agents changed that no one has looked at yet",
        },
        all: {
          type: "boolean",
          description: "With pending: batches already decided too",
        },
        limit: { type: "integer", minimum: 1, default: 50 },
      },
    },
    run: (ctx, i) => {
      if (i.pending)
        return OPS.pending_changes!.run(ctx, {
          limit: i.limit ?? 20,
          all: i.all,
        });
      if (i.commit && i.path)
        return OPS.show!.run(ctx, { commit: i.commit, path: i.path });
      if (i.commit || i.from)
        return OPS.changes!.run(ctx, {
          commit: i.commit,
          from: i.from,
          to: i.to,
        });
      return history
        .commits(ctx.project)
        .reverse()
        .filter(
          (c) =>
            (!i.path || c.changes.some((x) => x.path === i.path)) &&
            (!i.snapshots || c.snapshot),
        )
        .slice(0, i.limit ?? 50)
        .map(({ tree: _t, ...c }) => c);
    },
  },
  {
    name: "diff",
    fr: "FR1",
    description:
      "What changed between two commits (to defaults to the files as they are now): each file added, removed or changed, and for JSON every field that changed with its value before and after (elements and other items with ids are matched by id, so a path reads /elements/intro/elements/headline/props/y).",
    input: {
      type: "object",
      required: ["from"],
      properties: {
        from: { type: "string" },
        to: { type: "string" },
        path: { type: "string" },
      },
    },
    positional: ["from", "to"],
    run: (ctx, i) => history.diff(ctx.project, i.from, i.to, i.path),
  },
  {
    name: "changes",
    fr: "FR1",
    description:
      "What a change did, element by element, for a person to keep or take back each one (as a code review keeps or takes back each hunk): from..to (to defaults to now; commit= alone is that one commit) grouped into units, one per element, nested composition, composition settings, asset or file, each with its field changes, where it is on the timeline (start, end, at: a moment to look at it), what the files hold now (after, before = taken back, moved = changed since) and what the person decided (accepted, rolled_back, with the note their feedback became). An agent turn is from the version the reply started at to its last commit. history and pending_changes give the commits; diff shows the raw file changes.",
    input: {
      type: "object",
      properties: {
        from: { type: "string", description: "Commit to start from" },
        to: { type: "string", description: "Commit to end at (default: now)" },
        commit: { type: "string", description: "One commit alone" },
      },
    },
    positional: ["from", "to"],
    run: (ctx, i) => {
      const r = stretch(ctx, i);
      const c = review.changes(ctx.project, r.from, r.to);
      // what the change was based on, in brief: a title and a line for each ref, and which elements it shaped
      if (!c.basis) return c;
      const said = refs.describeAll(
        ctx,
        c.basis.map((b) => b.ref),
      );
      return {
        ...c,
        basis: c.basis.map((b, k) => ({
          ...said[k]!,
          units: b.units,
          commits: b.commits,
        })),
      };
    },
  },
  {
    name: "lookup",
    fr: "FR1",
    description:
      "Open what a ref names, in full: a lint or taste rule (its doc, bound and cases), the taste, a piece of feedback (its note, thread and attempts), an earlier change (who, why, the feedback it answered, what it was based on and each field before and after), an asset, a composition's outline, a template, a phrase, a reference or media file, a skill. search finds refs in brief; open only the few that matter. Several refs at once: ref takes a list. Name the ones a change follows in basis on that change.",
    input: {
      type: "object",
      required: ["ref"],
      properties: {
        ref: {
          anyOf: [
            { type: "string" },
            {
              type: "array",
              items: { type: "string" },
              minItems: 1,
              maxItems: 10,
            },
          ],
          description:
            "rule:layout/collision, rule:taste/<id>, rule:project/<id>, taste, feedback:<id>, commit:<id>, asset:<name>, composition:<name>, template:<name>, phrase:<id>, reference:<path>, media:<id or path>, skill:<name>",
        },
      },
    },
    positional: ["ref"],
    run: (ctx, i) => {
      // a list sent as its JSON text is the list
      const ref =
        typeof i.ref === "string" && /^\s*\[/.test(i.ref)
          ? (unquoteJson({ ref: i.ref })?.ref ?? i.ref)
          : i.ref;
      return Array.isArray(ref)
        ? ref.map((r: string) => refs.open(ctx, r))
        : refs.open(ctx, ref);
    },
  },
  {
    name: "describe",
    writes: true,
    idempotent: true,
    fr: "FR1",
    description:
      "Say in words what a picture, video, sound, component, motion preset, asset or composition shows, so search finds it by those words and later turns read them instead of looking again. Write one right after you look at something with none (look says so): what is in it (subject, setting, colours, mood, any words on screen), and for a video or sound spans of what happens when. A file or component that changes after is flagged stale. Empty text removes it; lookup and search return it.",
    input: {
      type: "object",
      required: ["ref", "text"],
      properties: {
        ref: {
          type: "string",
          description:
            "media:<id> (or its path: a picture, video or sound under media/), component:<tag>, preset:<name>, asset:<name>, composition:<name>",
        },
        text: {
          type: "string",
          description:
            "What it shows, in a sentence or two, in the project's language",
        },
        spans: {
          type: "array",
          description:
            'For a video, sound or composition: what happens in each stretch, e.g. {from: 0, to: 3, text: "a hand pours coffee"}',
          items: {
            type: "object",
            required: ["from", "to", "text"],
            properties: {
              from: { type: "number", description: "Seconds" },
              to: { type: "number", description: "Seconds" },
              text: { type: "string" },
            },
          },
        },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Words to find it by beyond the text, e.g. shot type",
        },
      },
    },
    positional: ["ref", "text"],
    run: (ctx, i) =>
      writeDescription(ctx.project, i.ref, {
        text: i.text,
        spans: i.spans,
        tags: i.tags,
      }),
  },
  {
    name: "pending_changes",
    fr: "FR1",
    description:
      "What agents changed that no one has looked at yet, newest first: each batch is one agent's run of commits (a reply in a MOGA conversation, or an agent connected over MCP or the CLI, named by its program in client) up to anyone else's commit, with from..to for changes and review_change and the units still waiting for a decision. all=true lists decided batches too. Pass a batch's from and to to changes to see what it did field by field.",
    input: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          default: 20,
          description: "Most batches to return",
        },
        all: {
          type: "boolean",
          description: "Also list batches already decided",
        },
      },
    },
    run: (ctx, i) =>
      review.batches(ctx.project, { limit: i.limit ?? 20, pending: !i.all }),
  },
  {
    name: "edit_change",
    fr: "FR1",
    description:
      "Go on changing what an element of a change set, after it was kept: values (each a path inside a field the unit changed, /elements/logo/props/fontSize or a keyframe's /elements/intro/camera/anim/0/to, and its new value) are written into the files as they are now, as one commit of its own after the history, which stays as it was. A value set back to what it was before the change takes back just that detail. The element must still be there.",
    mutates: true,
    keepsHistory: true,
    input: {
      type: "object",
      required: ["values"],
      properties: {
        from: { type: "string" },
        to: { type: "string" },
        commit: { type: "string" },
        values: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["unit", "path", "value"],
            properties: {
              unit: { type: "string" },
              path: { type: "string" },
              value: {},
            },
          },
        },
        message: { type: "string" },
      },
    },
    run: async (ctx, i) => {
      const r = stretch(ctx, i);
      const all = review.changes(ctx.project, r.from, r.to);
      const values = i.values as {
        unit: string;
        path: string;
        value: unknown;
      }[];
      const names = all.units
        .filter((u) => values.some((v) => v.unit === u.id))
        .map(review.label);
      const changed = await history.around(
        ctx.project,
        {
          ...commitOf(ctx, "edit_change", i),
          message:
            i.message ||
            `接着改 ${names.join("、") || values.map((v) => v.unit).join("、")}`,
        },
        () => review.tune(ctx.project, all.from, all.to, values),
      );
      return { changed };
    },
  },
  {
    name: "review_change",
    fr: "FR1",
    description:
      "Keep or take back elements of a change (units from history with commit or from..to; default all of them). accept: kept as they are; the feedback a change answered (a unit's feedback) gets this change on its record once every element answering it is kept (attempts: the elements before and after, and a short clip), and stays open: a kept change can be only part of a fix, so the person marks the feedback resolved (review_note accepted), and the last kept change is then its fix. rollback: each goes back to what it was before the change, in the files as they are now, so everything else the change did stays; recorded as one commit, so undo puts it back; the feedback it answered opens again. feedback (with rollback): why, made before it is taken back so it is about what the agent did: added to the thread of the feedback the element answered, or else a bad note on the element; the agent reads it and tries again. Do not take back a person's accepted element on your own.",
    mutates: true,
    keepsHistory: true,
    input: {
      type: "object",
      required: ["decision"],
      properties: {
        from: { type: "string" },
        to: { type: "string" },
        commit: { type: "string" },
        units: {
          type: "array",
          items: { type: "string" },
          description:
            "Unit ids from history (c:teaser/endcard/logo); default every unit",
        },
        decision: { enum: ["accept", "rollback"] },
        feedback: {
          type: "string",
          description: "Why it is taken back, for the agent (rollback only)",
        },
        tune: {
          type: "array",
          description:
            "accept only: values the person tuned before keeping it, each a path inside a field the unit changed (/elements/logo/props/fontSize) and its value. Written as one commit; where it differs from the agent's value it is told to the agent: on the thread of the feedback the element answered, or else as a resolved note on the element",
          items: {
            type: "object",
            required: ["unit", "path", "value"],
            properties: {
              unit: { type: "string" },
              path: { type: "string" },
              value: {},
            },
          },
        },
        clip: {
          type: "boolean",
          default: true,
          description:
            "Keep a short clip of a kept change with the feedback it answers",
        },
      },
    },
    run: async (ctx, i) => {
      const r = stretch(ctx, i);
      const all = review.changes(ctx.project, r.from, r.to);
      const ids: string[] = i.units ?? all.units.map((u) => u.id);
      const units = ids.map((id) => {
        const u = all.units.find((x) => x.id === id);
        if (!u)
          throw new Error(
            `no change to "${id}" in ${all.from}..${all.to} (history { from, to } lists them)`,
          );
        return u;
      });
      if (i.decision === "accept") {
        // tuned first, as a commit of the person's own: what is kept is the agent's change with the person's values
        const tune = (i.tune ?? []) as {
          unit: string;
          path: string;
          value: unknown;
        }[];
        const tuned = tune.length
          ? await history.around(
              ctx.project,
              {
                ...commitOf(ctx, "review_change", i),
                message:
                  i.message ||
                  `微调 ${
                    all.units
                      .filter((u) => tune.some((t) => t.unit === u.id))
                      .map(review.label)
                      .join("、") || tune.map((t) => t.unit).join("、")
                  }`,
              },
              () => review.tune(ctx.project, all.from, all.to, tune),
            )
          : [];
        review.record(ctx.project, all.from, all.to, ids, "accepted");
        // the feedback these elements answer hears of it once every element that answers it is kept; the person marks it resolved
        const fb = review.settle(
          ctx.project,
          all.from,
          all.to,
          ids,
          "accepted",
          undefined,
          tuned,
        );
        // a tuned element that answers no feedback, or feedback still waiting on its other elements: the agent hears of it
        // in a note on the element, a case of the person's taste that needs no more work
        const told = new Set(fb.answered);
        for (const u of units) {
          const mine = tuned.filter((t) => t.unit === u.id);
          if (
            !mine.length ||
            !u.composition ||
            u.feedback?.some((f) => told.has(f.id))
          )
            continue;
          const note = (await OPS.add_note!.run(ctx, {
            composition: u.composition,
            t: u.start ?? u.at ?? 0,
            ...(u.end !== undefined && u.start !== undefined && u.end > u.start
              ? { to: u.end }
              : {}),
            ...((u.layer ?? u.scene) ? { element: u.layer ?? u.scene } : {}),
            text: `留下了，但微调了：${review.tunedText(all.units, mine)}`,
            author: "human",
            tags: ["tuned"],
          })) as Note | undefined;
          if (note)
            await OPS.set_note_status!.run(ctx, {
              composition: u.composition,
              id: note.id,
              status: "resolved",
            });
        }
        for (const id of fb.answered) {
          const a = new Library(ctx.project).example(id).attempts?.at(-1);
          const span =
            a &&
            review.spanOf(
              ctx.project,
              all.from,
              all.to,
              a.units.map((u) => u.id),
            );
          if (span && i.clip !== false) keepFixClip(ctx, id, span);
        }
        if (fb.answered.length || fb.reopened.length)
          ctx.onChange?.({
            op: "set_note_status",
            input: { ids: fb.answered },
          });
        return {
          decision: "accepted",
          units: ids,
          ...(tuned.length ? { tuned } : {}),
          ...feedbackOf(fb),
        };
      }
      if (i.feedback && !units.length)
        throw new Error("nothing to give feedback on");
      const who = commitOf(ctx, "review_change", i);
      const names = units.map(review.label).join("、");
      const message =
        i.message ||
        (i.feedback ? `回滚 ${names}：${i.feedback}` : `回滚 ${names}`);
      return history.around(ctx.project, { ...who, message }, async () => {
        // the note first, while the element is still what the agent made: it is a case of what the person did not want.
        // An element made for a piece of feedback takes the reason back to that feedback (it opens again) instead
        const notes: Record<string, string> = {};
        if (i.feedback)
          for (const u of units) {
            if (u.feedback?.length) {
              notes[u.id] = u.feedback[0]!.id;
              continue;
            }
            if (!u.composition) continue;
            const note = (await OPS.add_note!.run(ctx, {
              composition: u.composition,
              t: u.start ?? u.at ?? 0,
              ...(u.end !== undefined &&
              u.start !== undefined &&
              u.end > u.start
                ? { to: u.end }
                : {}),
              ...((u.layer ?? u.scene) ? { element: u.layer ?? u.scene } : {}),
              text: i.feedback,
              author: "human",
              verdict: "bad",
              tags: ["rollback"],
            })) as Note | undefined;
            if (note) notes[u.id] = note.id;
          }
        const done = review.rollback(ctx.project, all.from, all.to, ids);
        review.record(ctx.project, all.from, all.to, ids, "rolled_back", notes);
        const fb = review.settle(
          ctx.project,
          all.from,
          all.to,
          ids,
          "rolled_back",
          i.feedback,
        );
        return {
          decision: "rolled_back",
          units: ids,
          files: done.files,
          skipped: done.skipped,
          notes,
          ...feedbackOf(fb),
        };
      });
    },
  },
  {
    name: "show",
    fr: "FR1",
    description:
      "A file as it was in a commit: a composition or asset as JSON, TASTE.md as text. history finds the commit, diff shows what changed between two, restore brings a version back.",
    input: {
      type: "object",
      required: ["commit", "path"],
      properties: {
        commit: { type: "string", description: "A commit id from history" },
        path: {
          type: "string",
          description:
            "The file in the project, e.g. compositions/teaser.json or TASTE.md",
        },
      },
    },
    positional: ["commit", "path"],
    run: (ctx, i) => history.show(ctx.project, i.commit, i.path),
  },
  {
    name: "restore",
    fr: "FR1",
    description:
      "Go back to a version: the files become what they were in that commit (before=true: what they were just before it, undoing it and everything after, as going back to before a message). paths= only those files. Nothing is lost: the restore is a commit of its own, and restoring its parent undoes it.",
    mutates: true,
    input: {
      type: "object",
      required: ["commit"],
      properties: {
        commit: { type: "string" },
        before: { type: "boolean", default: false },
        paths: { type: "array", items: { type: "string" } },
      },
    },
    positional: ["commit"],
    run: (ctx, i) =>
      history.restore(ctx.project, i.commit, {
        before: i.before,
        paths: i.paths,
      }),
  },
  {
    name: "undo",
    fr: "FR1",
    description:
      "Take back the last change to the project, whoever made it (the person, an agent, an edit outside MOGA): its files go back to just before it. Recorded as a commit, so redo puts it back. Undo again takes back the one before.",
    mutates: true,
    keepsHistory: true,
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const c = history.undo(ctx.project, commitOf(ctx, "undo", {}).author);
      return { id: c.id, message: c.message, undoes: c.undoes };
    },
  },
  {
    name: "revert",
    fr: "FR1",
    description:
      "Take back one change from history, any one, keeping every change after it (as git revert): its inverse is applied to the project as it is now, field by field, with elements found by id, so later changes to other elements or other fields stay. If a field it touched has changed again since, nothing is written and each conflict is named. Recorded as a commit, so it can be reverted in turn. history lists the commits.",
    mutates: true,
    keepsHistory: true,
    input: {
      type: "object",
      required: ["commit"],
      properties: {
        commit: {
          type: "string",
          description: "The commit to take back (history lists them)",
        },
      },
    },
    positional: ["commit"],
    run: (ctx, i) => {
      const r = revertCommit(
        ctx.project,
        i.commit,
        commitOf(ctx, "revert", {}).author,
      );
      return {
        id: r.commit?.id ?? null,
        message:
          r.commit?.message ?? "nothing to take back: it is already undone",
        reverts: i.commit,
        files: r.files,
      };
    },
  },
  {
    name: "redo",
    fr: "FR1",
    description:
      "Put back the change the last undo took back. A new change after an undo means there is nothing to redo.",
    mutates: true,
    keepsHistory: true,
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const c = history.redo(ctx.project, commitOf(ctx, "redo", {}).author);
      return { id: c.id, message: c.message, redoes: c.redoes };
    },
  },
  {
    name: "undo_state",
    fr: "FR1",
    description:
      "What undo would take back and what redo would put back now (their messages), or null.",
    input: { type: "object", properties: {} },
    run: (ctx) => {
      const { done, undone } = history.stacks(ctx.project);
      const brief = (c?: history.Commit) =>
        c
          ? { id: c.id, message: c.message, op: c.op, author: c.author.kind }
          : null;
      return { undo: brief(done.at(-1)), redo: brief(undone.at(-1)) };
    },
  },
  {
    name: "snapshot",
    writes: true,
    fr: "FR1",
    description:
      'Name the current version (e.g. "给客户的第一版") with a commit in the history, so it is easy to find and go back to: history lists it, restore returns to it. The files do not change. Returns the commit.',
    keepsHistory: true,
    input: {
      type: "object",
      required: ["name"],
      properties: {
        name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "What to call this version",
        },
      },
    },
    positional: ["name"],
    run: (ctx, i) =>
      history.record(ctx.project, {
        author: commitOf(ctx, "snapshot", {}).author,
        op: "snapshot",
        message: i.name,
        snapshot: i.name,
      }),
  },
];

/** Operations about the person's projects rather than one of them: they run before any project is picked. */
export const ANY_PROJECT = new Set([
  "list_projects",
  "open_project",
  "new_project",
  "indexed_folders",
  "index_folder",
  "logs",
  "export_logs",
  "analytics",
  "set_analytics",
  "track",
  "beta",
  "beta_redeem",
  "beta_apply",
  "beta_tags",
  "beta_related_tags",
  "beta_invites",
  "beta_sign_out",
]);

/** An issue as a caller reads it: the rules say layer, the tools say element. */
function byElement<I extends { layer?: string }>({
  layer,
  ...x
}: I): Omit<I, "layer"> & { element?: string } {
  return layer === undefined ? x : { element: layer, ...x };
}

export const OPS: Record<string, Operation> = Object.fromEntries(
  OPERATIONS.map((o) => [o.name, o]),
);
/** Operations that were renamed when "layer" became "element" (docs/decisions/document-model.md#element-arguments):
 * the old name still runs the operation, for a caller or a saved script written before. */
export const OLD_NAMES: Record<string, string> = { layers_at: "elements_at" };
for (const [old, now] of Object.entries(OLD_NAMES)) OPS[old] = OPS[now];

// every change can say why in one line, kept in the history
for (const o of OPERATIONS)
  if (o.mutates && !o.keepsHistory) {
    o.input.properties.message = {
      type: "string",
      description: "One line saying why, kept with the change in the history",
    };
    // and which feedback it answers: the person keeps the change, then marks that feedback resolved with it as the fix
    o.input.properties.feedback = {
      type: "array",
      items: { type: "string" },
      description:
        "Ids of the feedback this change answers (notes and marks from search kind note, search kind example or the conversation). When the person keeps the change it joins the record of that feedback, and when they then mark the feedback resolved it is the fix; when they take it back, the feedback opens again.",
    };
    // and how sure the agent is of it: the person's threshold decides which changes stand by themselves
    o.input.properties.confidence = {
      enum: [...history.CONFIDENCE],
      description:
        "How sure you are this change is what the person wants. high: they asked for exactly this, or you measured it against a reference. medium: you inferred it from the taste, a rule or earlier feedback. low: you are guessing, or it changes something they did not ask about. The person's threshold decides which changes stand by themselves and which wait for them to keep; say it honestly on every change.",
    };
    // asked of every agent; the input check leaves it out (below), so a change without it counts as medium
    o.input.required = [...(o.input.required ?? []), "confidence"];
    // and what it is based on: the person sees the rules, feedback and earlier changes that made it this way
    o.input.properties.basis = {
      type: "array",
      items: { type: "string" },
      maxItems: 12,
      description:
        "What you read and followed to make this change, as refs from search or lookup: rule:<lint or taste rule>, taste, feedback:<id> (earlier feedback this follows; what it answers goes in feedback), commit:<id> (an earlier change it builds on), asset:, template:, skill:… The person sees them under the change, so they know why it is this way. Name only what shaped it, and leave it out when the person asked for exactly this change. A preset or a token is not a ref.",
    };
  }
/** Who made a change and what it was: the Studio is a person, an agent works through MCP or the command line. */
function commitOf(ctx: Context, op: string, i: In) {
  const what = i.name ?? i.composition ?? i.asset ?? i.template ?? "";
  // a restore says which version it went back to, in the words that version was recorded with
  const back = () => {
    const c = history.get(ctx.project, i.commit);
    const said = c.snapshot ?? c.message;
    return i.before ? `回到「${said}」之前` : `恢复到「${said}」`;
  };
  return {
    author: {
      kind:
        ctx.surface === "mcp" || ctx.surface === "cli"
          ? ("agent" as const)
          : ("person" as const),
      ...(ctx.surface ? { surface: ctx.surface } : {}),
      ...(ctx.by ? { by: ctx.by } : {}),
      ...(ctx.client ? { client: ctx.client } : {}),
      ...(ctx.session ? { session: ctx.session } : {}),
    },
    op,
    message:
      i.message ||
      (op === "restore" ? back() : [op, what].filter(Boolean).join(" ")),
    ...(Array.isArray(i.feedback) && i.feedback.length
      ? { feedback: [...new Set(i.feedback as string[])] }
      : {}),
    ...(Array.isArray(i.basis) && i.basis.length
      ? { basis: [...new Set(i.basis as string[])] }
      : {}),
    ...(history.CONFIDENCE.includes(i.confidence)
      ? { confidence: i.confidence as history.Confidence }
      : {}),
  };
}

const ajv = new Ajv({ allErrors: true, useDefaults: true, strict: false });
/** Ajv's errors in words a model fixes from: one line per field, an enum with its allowed values, and an anyOf
 * (one value or a list) said once rather than as each branch's failure. */
export function inputErrors(errors: ErrorObject[] | null | undefined): string {
  const by = new Map<string, string[]>();
  for (const e of errors ?? []) {
    const at = e.instancePath
      ? e.instancePath.slice(1).replace(/\//g, ".")
      : "input";
    const said =
      e.keyword === "enum"
        ? `must be one of ${(e.params as { allowedValues: unknown[] }).allowedValues.map((v) => JSON.stringify(v)).join(", ")}`
        : e.keyword === "anyOf"
          ? ""
          : (e.message ?? e.keyword);
    if (said && !(by.get(at) ?? []).includes(said))
      by.set(at, [...(by.get(at) ?? []), said]);
  }
  return (
    [...by].map(([at, said]) => `${at} ${said.join(", or ")}`).join("; ") ||
    ajv.errorsText(errors)
  );
}
/** The input with each field that is a JSON list or object written as a string parsed, and a lone string where the
 * schema wants a list made a list of one, or null when there is none. */
export function unquoteJson(
  i: In,
  schema?: {
    properties?: Record<
      string,
      { type?: unknown; enum?: unknown[]; items?: { enum?: unknown[] } }
    >;
  },
): In | null {
  let changed = false;
  const out: In = { ...i };
  // a word of an enum said as its plural (kind: "compositions" for "composition")
  const word = (x: string, e?: unknown[]) =>
    e && !e.includes(x) && e.includes(x.replace(/s$/, ""))
      ? x.replace(/s$/, "")
      : x;
  for (const [k, v] of Object.entries(i)) {
    const p = schema?.properties?.[k];
    if (typeof v === "string" && p?.enum && word(v, p.enum) !== v) {
      out[k] = word(v, p.enum);
      changed = true;
      continue;
    }
    // one item, or a few with commas, where a list is wanted (kind: "rule" for kind: ["rule"])
    if (typeof v === "string" && p?.type === "array" && !/^\s*\[/.test(v)) {
      out[k] = p.items?.enum
        ? v.split(/\s*,\s*/).map((x) => word(x, p.items!.enum))
        : [v];
      changed = true;
      continue;
    }
    if (
      Array.isArray(v) &&
      p?.items?.enum &&
      v.some((x) => typeof x === "string" && word(x, p.items!.enum) !== x)
    ) {
      out[k] = v.map((x) =>
        typeof x === "string" ? word(x, p.items!.enum) : x,
      );
      changed = true;
      continue;
    }
    if (typeof v !== "string" || !/^\s*[[{]/.test(v)) continue;
    try {
      const parsed = JSON.parse(v);
      if (parsed && typeof parsed === "object") {
        out[k] = parsed;
        changed = true;
      }
    } catch {
      // a string that only starts like JSON
    }
  }
  return changed ? out : null;
}
/**
 * The input in the names every operation takes now: an element is named `element` (several, `elements`), whatever it is
 * (a layer, a nested composition). The old names, `layer`, `layers` and `scene`, are still read, so a caller or a
 * model that learnt them goes on working. Null when nothing was renamed.
 */
export function renamedArgs(
  i: In,
  schema?: { properties?: Record<string, any> },
): In | null {
  const props = schema?.properties ?? {};
  const out: In = { ...i };
  let changed = false;
  // layer before scene: a layer was named with its scene, and the layer is what was meant
  for (const [old, now] of [
    ["layer", "element"],
    ["scene", "element"],
    ["layers", "elements"],
  ] as const) {
    if (out[old] === undefined || old in props || !(now in props)) continue;
    out[now] ??= out[old];
    delete out[old];
    changed = true;
  }
  // a list of { layer, … } (set_props, set_motion)
  if (props.elements?.items?.properties?.element && Array.isArray(out.elements))
    out.elements = out.elements.map((x: unknown) => {
      if (!x || typeof x !== "object" || !("layer" in x) || "element" in x)
        return x;
      changed = true;
      const { layer, ...rest } = x as { layer: unknown };
      return { element: layer, ...rest };
    });
  // a scope named after what it judged (mark_example, pick_variant), a kind of item (read_item)
  for (const key of ["scope", "kind"])
    if (
      (out[key] === "layer" || out[key] === "scene") &&
      props[key]?.enum?.includes("element") &&
      !props[key].enum.includes(out[key])
    ) {
      out[key] = "element";
      changed = true;
    }
  return changed ? out : null;
}
// confidence is required of agents (their schemas say so) but not checked here: a person's own edit, or an agent that
// leaves it out, counts as medium
/**
 * A nested composition named where a composition is asked for (composition "intro" for the intro inside "teaser"):
 * a model reads "the compositions nested in it" and takes one for a composition of its own. The call goes to the
 * composition that holds it, on that element when the operation takes one and was given none.
 */
function nestedTarget(
  ctx: Context,
  op: string,
  i: In,
  schema: { properties?: Record<string, any> },
): In {
  const key =
    typeof i.composition === "string"
      ? "composition"
      : NAMES_A_COMPOSITION.has(op) && typeof i.name === "string"
        ? "name"
        : undefined;
  if (!key) return i;
  const id = i[key] as string;
  const holder = ctx.project.holderOf(id);
  if (!holder) return i;
  const out: In = { ...i, [key]: holder };
  if (
    "element" in (schema.properties ?? {}) &&
    out.element === undefined &&
    out.elements === undefined
  )
    out.element = id;
  return out;
}
// An element may be named by its name instead of its id: the inputs that name elements are turned into ids here, so
// every operation sees ids. A word that is an id stays as it is.
const ELEMENT_KEYS = new Set([
  "element",
  "layer",
  "into",
  "to",
  "elements",
  "layers",
  "align",
  "distribute",
]);
function byName(ctx: Context, op: string, i: In): In {
  const key =
    typeof i.composition === "string"
      ? "composition"
      : NAMES_A_COMPOSITION.has(op) && typeof i.name === "string"
        ? "name"
        : undefined;
  if (!key || !ctx.project.list("compositions").includes(i[key] as string))
    return i;
  let doc: Doc;
  try {
    doc = MG.migrate(ctx.project.get("compositions", i[key] as string) as Doc);
  } catch {
    return i;
  }
  const names = MG.elementNames(doc);
  if (!names.size) return i;
  const ids = new Set(MG.elementIds(doc));
  const id = (v: unknown): unknown =>
    typeof v === "string" && !ids.has(v) && names.has(v) ? names.get(v) : v;
  const deep = (v: unknown, k?: string): unknown => {
    if (Array.isArray(v)) return v.map((x) => deep(x, k));
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v).map(([kk, x]) => [
          kk,
          ELEMENT_KEYS.has(kk) ? deep(x, kk) : x,
        ]),
      );
    return k ? id(v) : v;
  };
  return Object.fromEntries(
    Object.entries(i).map(([k, v]) => [
      k,
      ELEMENT_KEYS.has(k) ? deep(v, k) : v,
    ]),
  ) as In;
}
/** Operations that name the composition they read or change `name`. */
const NAMES_A_COMPOSITION = new Set(["get_composition"]);
for (const o of OPERATIONS)
  o.validate = ajv.compile({
    ...o.input,
    required: o.input.required?.filter((r) => r !== "confidence"),
  });

// the operations that edit an asset or a composition, after which the target is linted (data rules only)
const LINT_AFTER = new Set([
  "put_asset",
  "put_composition",
  "new_composition",
  "set_format",
  "nest_composition",
  "patch_composition",
  "move_track",
  "set_props",
  "set_keyframe",
  "set_motion",
  "stagger_layers",
  "edit_elements",
]);

/** A chosen cover's bytes, from a file or base64. */
/** png, jpeg or webp, from a picture's first bytes; '' for anything else. */
const pictureType = (b: Uint8Array) =>
  b[0] === 0x89 && b[1] === 0x50
    ? "png"
    : b[0] === 0xff && b[1] === 0xd8
      ? "jpeg"
      : String.fromCharCode(...b.subarray(8, 12)) === "WEBP"
        ? "webp"
        : "";
const coverBytes = (ctx: Context, i: { image?: string; image_data?: string }) =>
  new Uint8Array(
    i.image_data
      ? Buffer.from(i.image_data, "base64")
      : fs.readFileSync(path.resolve(ctx.project.dir, i.image!)),
  );

/** A component's light and dark covers: the last frame of preview_component, where its animation has settled, so it
 * shows the component whole. A failure is a warning: the package goes without a cover. */
async function coverOf(
  ctx: Context,
  tag: string,
  warnings: string[],
): Promise<Record<string, Uint8Array> | undefined> {
  try {
    const pv = (await registry.run(
      "preview_component",
      { tag, theme: "both", frames: 2 },
      ctx,
    )) as {
      frames: { file: string; theme: string }[];
      errors: string[];
    };
    if (pv.errors.length)
      throw new Error(`it threw while drawing: ${pv.errors[0]}`);
    const last = new Map(pv.frames.map((f) => [f.theme, f.file]));
    return Object.fromEntries(
      [...last].map(([theme, f]) => [
        `${theme}.png`,
        new Uint8Array(fs.readFileSync(path.resolve(ctx.project.dir, f))),
      ]),
    );
  } catch (e) {
    warnings.push(`packed without a preview: ${(e as Error).message}`);
    return undefined;
  }
}

export const registry = {
  operations: OPERATIONS,
  describe: () =>
    OPERATIONS.map((o) => ({
      name: o.name,
      fr: o.fr,
      description: o.description,
      mutates: !!o.mutates,
      input: o.input,
    })),
  /** Runs an operation as one step of the log (FR11): which surface it came through, the turn it works for, how long
   * it took, and on failure the error with a reference the person sees (error.ref). */
  run(name: string, input: unknown, ctx: Context): Promise<unknown> {
    const parent = currentScope().call;
    const scope = {
      call: newCallId(),
      ...(parent ? { parent } : {}),
      ...(ctx.surface ? { surface: ctx.surface } : {}),
      ...(ctx.by ? { chat: ctx.by.chat, turn: ctx.by.message } : {}),
      ...(ctx.client ? { client: ctx.client } : {}),
    };
    return withScope(scope, async () => {
      const t0 = performance.now();
      const mutates = !!OPS[name]?.mutates;
      try {
        const r = await registry.runOp(name, input, ctx);
        // a change is a step a person would look for; a read is kept only in memory, for an export
        log(mutates ? "info" : "debug", `op.${name}`, {
          ok: true,
          ms: Math.round(performance.now() - t0),
          ...(mutates ? { data: { input } } : {}),
        });
        return r;
      } catch (e) {
        logError(`op.${name}`, e, {
          ms: Math.round(performance.now() - t0),
          data: { input },
        });
        throw e;
      }
    });
  },
  async runOp(name: string, input: unknown, ctx: Context): Promise<unknown> {
    name = OLD_NAMES[name] ?? name;
    const op = OPS[name];
    if (!op)
      throw new Error(
        `unknown operation "${name}". Run "moga help" to list them.`,
      );
    let i = structuredClone((input || {}) as In);
    i = renamedArgs(i, op.input as { properties?: Record<string, any> }) ?? i;
    i = nestedTarget(
      ctx,
      name,
      i,
      op.input as { properties?: Record<string, any> },
    );
    i = byName(ctx, name, i);
    if (!op.validate!(i)) {
      const why = `invalid input for ${name}: ${inputErrors(op.validate!.errors)}`;
      // models often send a list or an object as its JSON text (kind: "[\"rule\"]"): take it as what it says
      const fixed = unquoteJson(
        i,
        op.input as Parameters<typeof unquoteJson>[1],
      );
      if (!fixed || !op.validate!(fixed)) throw new Error(why);
      i = fixed;
    }
    const who = commitOf(ctx, name, i);
    // the feedback a change says it answers must be there: an id made up would link the change to nothing
    if (who.feedback) {
      const lib = new Library(ctx.project);
      const missing = who.feedback.filter((id) => {
        try {
          lib.example(id);
          return false;
        } catch {
          return true;
        }
      });
      if (missing.length)
        throw new Error(
          `no feedback "${missing.join('", "')}" (search kind note and search kind example list it)`,
        );
    }
    // so are the refs it is based on, each kept as its full ref (a commit by its whole id)
    if (who.basis) {
      const missing = refs.missing(ctx, who.basis);
      if (missing.length) {
        const why = missing.map((r) => {
          try {
            refs.describe(ctx, r);
            return `"${r}"`;
          } catch (e) {
            return `"${r}" (${(e as Error).message})`;
          }
        });
        throw new Error(
          `nothing at ref ${why.join("; ")}. A basis names what the change followed, as search or lookup gave it (rule:layout/collision, rule:taste/<id>, feedback:<id>, commit:<id>, taste); leave out one you did not open. Nothing was changed`,
        );
      }
      // the feedback it answers already shows beside it: the basis is what else it followed
      const answers = new Set(
        (who.feedback ?? []).map((id) => `feedback:${id}`),
      );
      who.basis = [
        ...new Set(who.basis.map((r) => refs.describe(ctx, r).ref)),
      ].filter((r) => !answers.has(r));
      if (!who.basis.length) delete who.basis;
    }
    // an agent that sets back a value the person moved away from is reminded of that decision (not stopped)
    const comp =
      op.mutates && who.author.kind === "agent"
        ? (i.composition ??
          (name.endsWith("_composition") ? i.name : undefined))
        : undefined;
    const before =
      comp && ctx.project.list("compositions").includes(comp)
        ? ctx.project.get("compositions", comp)
        : null;
    // one change at a time across processes: each conversation's operations run in its own
    const prepared = op.prepare ? await op.prepare(ctx, i) : undefined;
    const change = () =>
      op.keepsHistory
        ? op.run(ctx, i, prepared)
        : history.around(ctx.project, who, () => op.run(ctx, i, prepared));
    let result =
      op.mutates && !op.unlocked
        ? await history.exclusive(ctx.project, change)
        : op.mutates
          ? await change()
          : await op.run(ctx, i, prepared);
    if (comp && ctx.project.list("compositions").includes(comp)) {
      const r = reminder(
        before,
        ctx.project.get("compositions", comp),
        notesOf(ctx.project, comp),
      );
      if (r && result && typeof result === "object" && !Array.isArray(result))
        result = { ...result, reminder: r };
    }
    // every edit of an asset or a composition is checked at once: the data rules, taste rules and code rules that
    // need no painting, so the one who changed it sees what it broke in the same answer (lint renders the rest)
    if (
      LINT_AFTER.has(name) &&
      !ctx.lintAtEnd &&
      result &&
      typeof result === "object" &&
      !Array.isArray(result)
    ) {
      const tg = i.asset
        ? { asset: i.asset }
        : name === "put_asset"
          ? { asset: i.name }
          : { composition: i.composition ?? i.name };
      const there =
        "asset" in tg
          ? ctx.project.list("assets").includes(tg.asset)
          : !!tg.composition &&
            ctx.project.list("compositions").includes(tg.composition);
      if (there)
        try {
          const r = await lint(ctx, { ...tg, render: false });
          const worst = r.issues
            .filter((x) => x.severity !== "review")
            .slice(0, 12)
            .map(byElement);
          result = {
            ...result,
            lint: {
              errors: r.errors,
              warnings: r.warnings,
              reviews: r.reviews,
              issues: worst,
            },
          };
        } catch {
          // a check that cannot run says nothing here; lint says why
        }
    }
    if (op.mutates && ctx.onChange) ctx.onChange({ op: name, input: i });
    return result;
  },
};
