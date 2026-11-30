#!/usr/bin/env node
// MOGA CLI, generated from the operation registry: `moga <operation> [args] [--flag value]`.
// Extra commands: `moga serve` (Studio + HTTP API) and `moga mcp` (MCP server over stdio).
import { registry, OPS } from '../ops/registry.mjs';
import { createContext } from '../ops/context.mjs';
import { createHandler, listen } from '../server/http.mjs';

const argv = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const [k, v] = a.slice(2).split('=');
    flags[k] = v !== undefined ? v : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  } else pos.push(a);
}
const cmd = (pos.shift() || 'help').replace(/-/g, '_');
const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function coerce(v, schema = {}) {
  if (typeof v !== 'string') return v;
  if (schema.type === 'array') return v.split(',').map((x) => coerce(x, schema.items));
  if (schema.type === 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

function help(name) {
  if (name && OPS[name]) {
    const o = OPS[name];
    console.log(`moga ${name.replace(/_/g, '-')} ${(o.positional || []).map((p) => `<${p}>`).join(' ')}\n\n${o.description}\n`);
    for (const [k, s] of Object.entries(o.input.properties || {}))
      console.log(
        `  --${k.padEnd(12)} ${(s.type || (s.enum ? s.enum.join('|') : 'json')).toString().padEnd(8)} ${(o.input.required || []).includes(k) ? 'required ' : ''}${s.description || ''}`,
      );
    return;
  }
  console.log('moga <operation> [args] [--flag value] [--input <json>] [--project <dir>] [--json]\n');
  for (const o of registry.operations) console.log(`  ${o.name.replace(/_/g, '-').padEnd(18)} ${o.description.split('. ')[0]}`);
  console.log(
    `  ${'serve'.padEnd(18)} Studio + HTTP API (POST /api/ops/<name>)\n  ${'mcp'.padEnd(18)} MCP server over stdio, one tool per operation\n\nmoga help <operation> for its flags.`,
  );
}

function printLint(r) {
  if (!r.issues.length) return console.log(`✓ ${r.target.asset ? 'asset ' + r.target.asset : r.target.composition}: no lint issues`);
  for (const i of r.issues)
    console.log(
      `${i.severity.padEnd(5)} ${i.rule.padEnd(20)} ${[i.scene, i.layer].filter(Boolean).join('/')}${i.t != null ? ' @' + i.t + 's' : ''}${i.theme ? ' [' + i.theme + ']' : ''}  ${i.message}\n      fix: ${i.fix}`,
    );
}

(async () => {
  if (cmd === 'help') return help(pos[0] && pos[0].replace(/-/g, '_'));
  if (cmd === 'mcp') return (await import('../mcp/server.mjs')).serveStdio(flags.project);
  const ctx = createContext(flags.project);
  if (cmd === 'serve') {
    const srv = await listen(createHandler(ctx.project, { registry, ctx }), +(flags.port || 8790));
    ctx.renderer.baseUrl = `http://127.0.0.1:${srv.address().port}`;
    console.log(`MOGA Studio → http://127.0.0.1:${srv.address().port}/  (${ctx.project.dir})`);
    return;
  }
  const op = OPS[cmd];
  if (!op) {
    help();
    process.exitCode = 2;
    return;
  }
  const input = flags.input ? JSON.parse(flags.input) : {};
  (op.positional || []).forEach((k, j) => pos[j] !== undefined && (input[k] = coerce(pos[j], op.input.properties[k])));
  for (const [k, v] of Object.entries(flags)) if (!['input', 'project', 'json'].includes(k)) input[camel(k)] = coerce(v, op.input.properties[camel(k)]);
  try {
    const r = await registry.run(cmd, input, ctx);
    if (cmd === 'lint' && !flags.json) printLint(r);
    else console.log(JSON.stringify(r, null, 2));
    if ((cmd === 'lint' && r.errors) || (cmd === 'ci' && r.verdict === 'fail')) process.exitCode = 1;
  } catch (e) {
    console.error('error: ' + e.message);
    process.exitCode = 2;
  } finally {
    await ctx.renderer.close();
  }
})();
