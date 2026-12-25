// `moga serve` at a plain address, for the Studio tests run by hand (studio/test, `nsh test`) and scripts that name one:
// http://127.0.0.1:8790 without the key a serve's own address has (docs/decisions/shared-serve.md#door). For a project
// made for a test only: while it runs, whoever uses this computer can reach that project.
//   node scripts/studio-bench.ts --project <dir> [--port 8790] [any other flag of moga serve]
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';

const args = process.argv.slice(2);
const i = args.indexOf('--port');
const port = i < 0 ? 8790 : Number(args.splice(i, 2)[1]);
// a port of the serve's own beside this one's, since its default is the one the tests name
const child = spawn(process.execPath, [path.join(import.meta.dirname, '../cli/moga.ts'), 'serve', ...args, '--port', String(port + 1000)], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
child.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));

readline.createInterface({ input: child.stdout }).on('line', (line) => {
  console.log(line);
  const at = /^MOGA → (http:\/\/\S+?)\/(?:\s|$)/.exec(line)?.[1];
  if (!at) return;
  const { hostname, port: to, pathname: key } = new URL(at);
  http
    .createServer((req, res) => {
      const headers = { ...req.headers, host: `${hostname}:${to}` };
      const on = http.request({ hostname, port: to, method: req.method, path: key + req.url, headers }, (r) => {
        res.writeHead(r.statusCode!, r.headers);
        r.pipe(res);
      });
      on.on('error', () => res.destroy());
      res.on('close', () => on.destroy());
      req.pipe(on);
    })
    .listen(port, '127.0.0.1', () => console.log(`without the key: http://127.0.0.1:${port}/`));
});
