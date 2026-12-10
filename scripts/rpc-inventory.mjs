// Lists production and fixture calls still using Studio's op<T>, including calls without a type argument.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseSync } from 'vite';

const files = execFileSync('git', ['ls-files', 'studio'], { encoding: 'utf8' }).trim().split('\n');
const counts = { product: 0, fixture: 0 };
for (const file of files.filter((name) => /\.tsx?$/.test(name))) {
  const source = readFileSync(file, 'utf8');
  const { program } = parseSync(file, source, { lang: file.endsWith('x') ? 'tsx' : 'ts' });
  const bindings = new Set(
    program.body
      .filter((n) => n.type === 'ImportDeclaration' && /\/api(?:\.ts)?$/.test(n.source.value))
      .flatMap((n) => n.specifiers.filter((s) => s.imported?.name === 'op').map((s) => s.local.name)),
  );
  if (!bindings.size) continue;
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && bindings.has(node.callee.name)) {
      const arg = node.arguments[0];
      console.log(`${file}:${source.slice(0, node.start).split('\n').length}\t${source.slice(arg.start, arg.end)}`);
      counts[file.startsWith('studio/test/') ? 'fixture' : 'product']++;
    }
    Object.values(node).forEach(visit);
  }
  visit(program);
}
console.log(`Remaining op calls: ${counts.product} product, ${counts.fixture} fixtures.`);
