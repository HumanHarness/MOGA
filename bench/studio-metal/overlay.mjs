// Serve the fixture's top code layer using this checkout's stage handler.
import path from 'node:path';
import { Project } from '../../ops/project.ts';
import { createStageHandler, listen } from '../../ops/stage-server.ts';

const [directory, portArg] = process.argv.slice(2);
const port = Number(portArg);
if (!directory || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Usage: node serve.mjs <project> <port>');

const project = new Project(path.resolve(directory));
const original = createStageHandler(project);
const doc = project.stageDoc('quad-mmd');
const layer = doc.elements.find((el) => el.id === 'dancers' && el.type === 'code');
if (!layer?.props.html) throw new Error('Missing quad-mmd dancers code layer');
const { w, h, html } = layer.props;
const { width, height, fps } = doc.meta;
const config = { width: w, height: h, fps, t: 0, params: {} };
// The renderer uses logical pixels for its drawing buffer. Only its CSS box is
// scaled, by the same composition-to-view ratio as the Metal tiles.
const overlay = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{width:100%;height:100%;margin:0;overflow:hidden;background:transparent}
body{display:grid;place-items:center}
canvas{display:block;width:min(${(100 * w) / width}vw,${(100 * w) / height}vh);height:auto}
</style><script>window.MOGA_CODE=${JSON.stringify(config)}</script>
</head><body>${html}</body></html>`;

await listen(
  (req, res) => {
    if (new URL(req.url, 'http://localhost').pathname === '/metal-code.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(overlay);
    } else {
      original(req, res);
    }
  },
  port,
  '127.0.0.1',
);
console.log(`http://127.0.0.1:${port}`);
