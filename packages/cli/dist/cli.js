#!/usr/bin/env node

// packages/cli/cli.ts
import fs from "node:fs";
import path from "node:path";
var HELP = `moga-hub: motion components and design tokens from MOGA Hub, free, no account

  moga-hub search [words]          components matching the words (--json for the full list, --limit n)
  moga-hub show <name>             a component: what it is, its props, how to install it
  moga-hub add <name...>           copy components into this project, with the player and theme they need
      --dir <dir>                  where (default: components.json's components alias, or ./components)
      --react | --remotion         also the React <Motion> or Remotion <MotionClip> glue
      --overwrite                  replace files that are there (default: keep them and say so)
  moga-hub tokens [name]           design tokens: m3-expressive (default) or a package's
      --format css|tailwind|json   default css; -o <file> to write it

  <name> is what search prints (moga/motion/title-card, stat-tile), or an install URL.
  --hub <url> or MOGA_HUB_URL: another Hub (default https://hub.trymoga.app)
`;
var args = process.argv.slice(2);
var flag = (n) => {
  const i = args.indexOf(n);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
var option = (n, short) => {
  const i = args.findIndex((a) => a === n || a === short);
  if (i < 0) return void 0;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
var hub = (option("--hub") ?? process.env.MOGA_HUB_URL ?? "https://hub.trymoga.app").replace(/\/$/, "");
var json = flag("--json");
var pathOf = (name) => {
  const url = /\/[rm]\/(.+?)\.(json|js)$/.exec(name);
  return (url ? url[1] : name).replace(/^@/, "").replace(/\.json$/, "");
};
async function get(url) {
  const r = await fetch(url, { headers: { "user-agent": "moga-hub-cli" } });
  if (!r.ok) {
    let why = `${r.status}`;
    try {
      why = (await r.json()).error ?? why;
    } catch {
    }
    throw new Error(`${url}: ${why}`);
  }
  return r;
}
async function search() {
  const limit = Number(option("--limit")) || 20;
  const q = args.slice(1).join(" ");
  const { items } = await (await get(`${hub}/v1/items?kind=component&limit=${limit}&q=${encodeURIComponent(q)}`)).json();
  if (json)
    return console.log(
      JSON.stringify(
        items.map((i) => ({ name: pathOf(i.install ?? i.name), ...i })),
        null,
        2
      )
    );
  if (!items.length) return console.log(`nothing matches "${q}"`);
  const rows = items.map((i) => [pathOf(i.install ?? i.name), i.title ?? "", `${i.package.name}@${i.package.version}`, i.package.license ?? ""]);
  const w = Math.max(...rows.map((r) => r[0].length));
  for (const [i, r] of rows.entries()) {
    console.log(`${r[0].padEnd(w)}  ${r[1]}  (${r[2]}${r[3] ? `, ${r[3]}` : ""})`);
    const d = items[i].description ?? "";
    if (d) console.log(`${" ".repeat(w)}  ${d.length > 110 ? d.slice(0, 107) + "\u2026" : d}`);
  }
  console.log(`
moga-hub show <name> for its props; moga-hub add <name> to copy it in.`);
}
async function item(name) {
  return await (await get(/^https?:/.test(name) ? name : `${hub}/r/${pathOf(name)}.json`)).json();
}
async function show() {
  const name = args[1];
  if (!name) throw new Error("show <name>");
  const it = await item(name);
  if (json) return console.log(JSON.stringify(it, null, 2));
  const schemaFile = it.files.find((f) => f.path.endsWith("/schema.json"));
  const props = schemaFile?.content ? JSON.parse(schemaFile.content).properties ?? {} : {};
  const m = it.meta?.moga;
  console.log(`${it.title ?? it.name}${m ? `  ${m.package}@${m.version}${m.license ? `, ${m.license}` : ""}` : ""}`);
  if (it.description) console.log(`
${it.description}`);
  const keys = Object.keys(props);
  if (keys.length) {
    console.log("\nprops:");
    for (const k of keys) {
      const p2 = props[k];
      console.log(`  ${k}: ${p2.type ?? "any"}${p2.default !== void 0 ? ` = ${JSON.stringify(p2.default)}` : ""}${p2.description ? `  ${p2.description}` : ""}`);
    }
  }
  if (it.dependencies?.length) console.log(`
npm packages: ${it.dependencies.join(", ")}`);
  const p = pathOf(name);
  console.log(`
install:  moga-hub add ${p}     (or npx shadcn@latest add ${hub}/r/${p}.json)`);
  console.log(`no build: import X from '${hub}/m/${p}.js'; import preset from '${hub}/m/theme.js'`);
}
function componentsDir(at) {
  if (at) return path.resolve(at);
  try {
    const cj = JSON.parse(fs.readFileSync("components.json", "utf8"));
    const alias = cj.aliases?.components ?? "@/components";
    if (alias.startsWith("@/")) return path.resolve(fs.existsSync("src") ? "src" : ".", alias.slice(2));
    return path.resolve(alias);
  } catch {
    return path.resolve(fs.existsSync("src") ? "src/components" : "components");
  }
}
async function add() {
  const overwrite = flag("--overwrite");
  const dir = componentsDir(option("--dir"));
  const react = flag("--react"), remotion = flag("--remotion");
  const names = args.slice(1);
  if (react) names.push(`${hub}/r/player-react.json`);
  if (remotion) names.push(`${hub}/r/player-remotion.json`);
  if (!names.length) throw new Error("add <name...>");
  const seen = /* @__PURE__ */ new Map();
  const queue = names.map((n) => /^https?:/.test(n) ? n : `${hub}/r/${pathOf(n)}.json`);
  while (queue.length) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    const it = await item(url);
    seen.set(url, it);
    for (const d of it.registryDependencies ?? []) queue.push(/^https?:/.test(d) ? d : `${hub}/r/${d}.json`);
  }
  const deps = /* @__PURE__ */ new Set();
  let wrote = 0;
  const kept = [];
  for (const it of seen.values()) {
    for (const d of it.dependencies ?? []) deps.add(d);
    for (const f of it.files) {
      if (f.content === void 0) continue;
      const rel = (f.target ?? f.path).replace(/^@components\//, "").replace(/^~\//, "");
      const to = path.join(dir, rel);
      if (!to.startsWith(dir + path.sep)) throw new Error(`${f.path}: outside ${dir}`);
      if (fs.existsSync(to) && !overwrite) {
        if (fs.readFileSync(to, "utf8") !== f.content) kept.push(path.relative(process.cwd(), to));
        continue;
      }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, f.content);
      wrote++;
    }
  }
  console.log(`${wrote} files into ${path.relative(process.cwd(), dir) || "."}: ${[...seen.values()].map((i) => i.name).join(", ")}`);
  if (kept.length) console.log(`kept as they are (they differ; --overwrite replaces them): ${kept.join(", ")}`);
  if (deps.size) console.log(`npm packages they import: npm i ${[...deps].join(" ")}`);
  for (const it of seen.values()) if (it.docs && it.type === "registry:component") console.log(`
${it.docs}`);
}
async function tokens() {
  const fmt = option("--format") ?? "css";
  const out = option("--out", "-o");
  const name = pathOf(args[1] ?? "m3-expressive");
  if (!["css", "tailwind", "json"].includes(fmt)) throw new Error("--format css, tailwind or json");
  const body = await (await get(`${hub}/t/${name}.${fmt === "tailwind" ? "tailwind.css" : fmt}`)).text();
  if (out) {
    fs.writeFileSync(out, body);
    console.log(`wrote ${out}`);
  } else process.stdout.write(body);
}
var commands = { search, show, add, tokens };
var run = commands[args[0] ?? ""];
if (!run || flag("--help") || flag("-h")) {
  process.stdout.write(HELP);
  process.exit(run || !args[0] || args[0] === "help" ? 0 : 1);
}
run().catch((e) => {
  console.error(`moga-hub: ${e.message}`);
  process.exit(1);
});
