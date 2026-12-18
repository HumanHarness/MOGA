"""Diagnostic build: SPAN lines (monotonic us = CLOCK_UPTIME_RAW, wall us). ahead.rs is never touched."""
import sys
from pathlib import Path
def edit(p,pairs):
 s=p.read_text()
 for a,b in pairs:
  assert s.count(a)==1,(p,s.count(a),a)
  s=s.replace(a,b)
 p.write_text(s)
for side in sys.argv[1:]:
 r=Path(side)
 (r/'engine/src/span.rs').write_text('''//! Diagnostic only, never merged.
unsafe extern "C" { fn clock_gettime_nsec_np(id: u32) -> u64; }
pub fn span(name: &str, detail: impl std::fmt::Display) {
    use std::io::Write;
    let mono = unsafe { clock_gettime_nsec_np(8) } / 1000;
    let wall = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_micros();
    let row = format!("SPAN {mono} {wall} native {name} {:?} {detail}\\n", std::thread::current().name().unwrap_or("-"));
    let _ = std::io::stderr().write_all(row.as_bytes());
}
''')
 p=r/'engine/src/lib.rs'
 edit(p,[('pub mod svg;','pub mod span;\npub mod svg;'),
 ('        let here = videos(&sample(self, t));','        crate::span::span("cue.begin", t);\n        let here = videos(&sample(self, t));'),
 ('            let _ = m.open_for(src, id);\n        }\n        // Pin the playhead first.','            let _ = m.open_for(src, id);\n            crate::span::span("cue.opened", src);\n        }\n        // Pin the playhead first.'),
 ('            all &= m.settle_for(src, id, until);\n        }\n        all','            all &= m.settle_for(src, id, until);\n            crate::span::span("cue.settled", format!("{src} all={all}"));\n        }\n        crate::span::span("cue.end", all);\n        all')])
 p=r/'engine/src/media/mod.rs'
 edit(p,[('            let reader =\n                ahead::Reader::open(backend, path, colour, project, overlap, arrivals.clone());','            let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();\n            crate::span::span("reader.open.begin", &name);\n            let reader =\n                ahead::Reader::open(backend, path, colour, project, overlap, arrivals.clone());\n            crate::span::span("reader.open.end", &name);')])
 p=r/'engine/src/media/apple.rs'
 edit(p,[
 ('    let url = NSURL::fileURLWithPath(','    let n = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();\n    crate::span::span("av.open.begin", &n);\n    let url = NSURL::fileURLWithPath('),
 ('    let timing = super::scanned("avfoundation", path, || times(&asset, &track, start))?;','    crate::span::span("av.tracks", &n);\n    let timing = super::scanned("avfoundation", path, || { crate::span::span("av.times.begin", &n); let t = times(&asset, &track, start); crate::span::span("av.times.end", &n); t })?;'),
 ('|| decoders_format(&asset, &track))?;','|| { crate::span::span("av.format.begin", &n); let f = decoders_format(&asset, &track); crate::span::span("av.format.end", &n); f })?;'),
 ('    Ok(Some(Box::new(Clip {\n        asset,','    crate::span::span("av.open.end", &n);\n    Ok(Some(Box::new(Clip {\n        asset,'),
 ('        let index = index.min(self.timing.times.len() - 1);\n        let reuse','        let index = index.min(self.timing.times.len() - 1);\n        crate::span::span("frame.begin", format!("{:p} {index}", self));\n        let reuse'),
 ('            self.reader = Some(self.reader_at(index)?);','            self.reader = Some(self.reader_at(index)?);\n            crate::span::span("frame.reader", format!("{:p} {index}", self));'),
 ('            return Ok(picture);\n        }\n    }\n}','            crate::span::span("frame.end", format!("{:p} {index}", self));\n            return Ok(picture);\n        }\n    }\n}'),
 ])
 p=r/'studio/ext/moga-native/src/stage.rs'
 S='moga_gpu::span::span'
 edit(p,[
 ('    fn prepare(&mut self, cx: &GpuContext<\'_>) {','    fn prepare(&mut self, cx: &GpuContext<\'_>) {\n        '+S+'("stage.prepare", "");'),
 ('                    let url = load.split_once(\' \')','                    '+S+'("stage.load", load);\n                    let url = load.split_once(\' \')'),
 ('                        answered.push(match fetch(&url) {\n                            Ok(body) => {','                        '+S+'("fetch.begin", "");\n                        answered.push(match fetch(&url) {\n                            Ok(body) => {\n                                '+S+'("fetch.end", body.len());'),
 ('                    for fetched in answered {\n','                    '+S+'("compile.end", "");\n                    for fetched in answered {\n'),
 ('                    match compiled.open(self.real_time) {','                    '+S+'("session.open", "");\n                    match compiled.open(self.real_time) {'),
 ('                            self.play_sounds(&sounds);\n','                            '+S+'("session.opened", "");\n                            self.play_sounds(&sounds);\n                            '+S+'("sounds.done", "");\n'),
 ('            self.gpu = Some((\n                format,\n                Renderer::with_output(device.clone(), queue.clone(), format),\n            ));','            '+S+'("renderer.begin", "");\n            self.gpu = Some((\n                format,\n                Renderer::with_output(device.clone(), queue.clone(), format),\n            ));\n            '+S+'("renderer.end", "");'),
 ('        let mut drawn = match session.frame_at(at) {','        '+S+'("draw.begin", film);\n        let mut drawn = match session.frame_at(at) {'),
 ('        let (prims, _) = session.painter.paint(&drawn);','        '+S+'("paint.begin", film);\n        let (prims, _) = session.painter.paint(&drawn);\n        '+S+'("paint.end", film);'),
 ('                if playing != self.playing {','                '+S+'("stage.playing", playing);\n                if playing != self.playing {'),
 ('        self.take_loaded(&mut events);\n        if std::mem','        let loaded_before = self.shown.is_some();\n        self.take_loaded(&mut events);\n        let _ = loaded_before;\n        if std::mem'),
 ('        let t = self.now(frame.time(), &mut events);','        let fresh = self.playing && self.started.is_none();\n        let t = self.now(frame.time(), &mut events);\n        if fresh { '+S+'("play.firstrender", t); }'),
 ('        gpu.draw(&prims, frame.target());\n','        '+S+'("gpu.begin", film);\n        gpu.draw(&prims, frame.target());\n        '+S+'("gpu.end", film);\n'),
 ])
 # JS
 J="(n: string, d = '') => console.log(`SPANJS ${performance.now()} ${Date.now()} ${n} ${d}`)"
 p=r/'studio/span.ts'; p.write_text('export const span = '+J+';\n')
 edit(r/'studio/api.ts',[("import { requestOperation } from './operation-client.ts';","import { requestOperation } from './operation-client.ts';\nimport { span } from './span';"),
  ("    const body = await (await request(at)).json();\n    if (!body.ok) throw failure(body);\n    // the export","    span('rpc.begin', name);\n    const body = await (await request(at)).json();\n    span('rpc.end', name);\n    if (!body.ok) throw failure(body);\n    // the export")])
 edit(r/'studio/features/home-data.ts',[("  const w = here();\n  const stay","  span('enter');\n  const w = here();\n  const stay"),
  ("  inside?.(w);\n  await w.run(askLayout);","  span('switched');\n  inside?.(w);\n  await w.run(askLayout);")])
 q=r/'studio/features/home-data.ts'; q.write_text("import { span } from '../span';\n"+q.read_text())
 q=r/'studio/features/native-stage.tsx'
 edit(q,[("        load.set(`${m.seq ?? 0} ${sourceUrl(m)}`);","        span('load', sourceUrl(m));\n        load.set(`${m.seq ?? 0} ${sourceUrl(m)}`);"),
  ("        meta = d;\n        say({","        meta = d;\n        span('loaded');\n        say({"),
  ("  props.attach(ref);\n","  span('attach');\n  props.attach(ref);\n"),
  ("        plays.set(untracked(plays) + 1);\n","        span('play', String(now));\n        plays.set(untracked(plays) + 1);\n")])
 q.write_text(q.read_text().replace("import { base } from '../api';","import { base } from '../api';\nimport { span } from '../span';",1))
 q=r/'studio/features/preview-stage.ts'
 edit(q,[("    ready.set(true);","    span('ready');\n    ready.set(true);")])
 q.write_text(q.read_text().replace("import { base, inAppStage","import { span } from '../span';\nimport { base, inAppStage",1))
 edit(r/'server/http.ts',[("  return (req, res) => {\n    const m = /^\\/p\\/","  return (req, res) => {\n    const say = (n: string) => console.log(`SPANNODE ${performance.now()} ${performance.timeOrigin} ${Date.now()} ${n} ${req.method} ${url}`);\n    const url = req.url;\n    say('http.begin');\n    res.on('finish', () => say('http.end'));\n    const m = /^\\/p\\/")])
