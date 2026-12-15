// A code page the converter writes (engine/convert-pages.ts) is drawn from its file by the outside renderer (CEF,
// file://): its project files must resolve, against the page's <base>, to the project's own (#1496).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codePage } from '../engine/convert-pages.ts';

const cfg = { fps: 30, width: 1600, height: 800, seed: 1, drive: 'auto', theme: 'light', colors: {} };

test("a code page's /media/ files, a module import among them, resolve to the project's media folder", () => {
  const html = `<img src="/media/a.png"><script type="module">import * as THREE from '/media/three.module.min.js';</script>`;
  const page = codePage(html, cfg, '../../');
  const at = new URL('file:///p/pages/code-knot/index.html');
  const base = new URL(/<base href="([^"]*)">/.exec(page)![1]!, at);
  assert.equal(base.href, 'file:///p/');
  const specifier = /import \* as THREE from '([^']*)'/.exec(page)![1]!;
  // a module specifier is a URL only when it starts with /, ./ or ../ (else the import fails as a bare name)
  assert.match(specifier, /^(\/|\.\/|\.\.\/)/);
  assert.equal(new URL(specifier, base).href, 'file:///p/media/three.module.min.js');
  assert.equal(new URL(/<img src="([^"]*)"/.exec(page)![1]!, base).href, 'file:///p/media/a.png');
});
