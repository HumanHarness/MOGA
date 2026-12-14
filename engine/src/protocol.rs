//! The engine protocol (docs/decisions/web.md, rule 1): the one set of messages a host speaks to the engine, on every
//! platform. In the browser they are posted to the engine worker (`runtime/engine-worker.ts` → [`crate::web`]);
//! natively `moga-gpu --serve` reads them from its standard input. Each request is JSON, tagged by `op`, with bytes
//! beside it where it carries a file (a face); each answer is JSON, with bytes beside it where it carries pixels.
//!
//!   { op: "font", family?, ranges: [[first, last], …], weight?, italic? } + the face's bytes   → {}
//!   { op: "faces", css }                       → [CssFace, …]: the faces a stylesheet declares (fonts::faces_in)
//!   { op: "load", entry, files: { path: text } } → the compile's output: { diagnostics, editable, params? }
//!   { op: "meta" }                             → { width, height, rate: { num, den }, frames, duration } or null
//!   { op: "shown", solo: [id], hidden: [id] }  → {}: what later frames draw, as the Studio's solo and hide ask
//!   { op: "draw", at }                         → { items, glyphs }: drawn and shown on the host's surface
//!   { op: "pixels", at }                       → { width, height } + RGBA bytes, premultiplied, row by row
//!   { op: "drawList", frame } / { op: "pixelsList", frame }: the same for a display list (engine/display-list.ts)
//!   { op: "boxes", at, ids: [id] }             → core/preview-boxes.ts `PreviewBox[]`
//!   { op: "hit", at, x, y }                    → [id, …], front to back
//!   { op: "values", at, wants: [{ id, attr }] } → [value or null, …], in the order asked
//!
//! A time is always a frame: `at` is `{ frame, rate: { num, den } }`, frame `frame` of a film at `rate` frames a
//! second, so a host never hands the engine seconds that have drifted (crate::time). An error answers
//! `{ error: "…" }`.

use std::collections::HashMap;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::format::{self, Comp};
use crate::gpu::Renderer;
use crate::scene::Frame;
use crate::time::Rate;
use crate::{FaceInfo, Painter, Tally};

/// Frame `frame` of a film at `rate`.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct At {
    pub frame: i64,
    pub rate: RateIn,
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct RateIn {
    pub num: u32,
    pub den: u32,
}

impl At {
    /// When the frame starts, in seconds: what the composition's values are still sampled at.
    pub fn seconds(self) -> Result<f64, String> {
        if self.rate.num == 0 || self.rate.den == 0 {
            return Err(format!("a rate of {}/{}", self.rate.num, self.rate.den));
        }
        Ok(Rate::new(self.rate.num, self.rate.den).seconds(self.frame))
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct Want {
    pub id: String,
    pub attr: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Request {
    Font {
        family: Option<String>,
        #[serde(default)]
        ranges: Vec<(u32, u32)>,
        weight: Option<f32>,
        #[serde(default)]
        italic: bool,
    },
    Faces {
        css: String,
    },
    Load {
        entry: String,
        files: HashMap<String, String>,
    },
    Meta,
    Shown {
        #[serde(default)]
        solo: Vec<String>,
        #[serde(default)]
        hidden: Vec<String>,
    },
    Draw {
        at: At,
    },
    Pixels {
        at: At,
    },
    DrawList {
        frame: Frame,
    },
    PixelsList {
        frame: Frame,
    },
    Boxes {
        at: At,
        ids: Vec<String>,
    },
    Hit {
        at: At,
        x: f64,
        y: f64,
    },
    Values {
        at: At,
        wants: Vec<Want>,
    },
    /// A page's frame drawn by the host for an `<Html>` element the engine wanted (a drawn frame's `pages`): RGBA,
    /// `width × height`, sRGB-encoded, straight alpha, in the bytes. The engine shows it until the next is handed in.
    Outside {
        key: String,
        frame: i64,
        width: u32,
        height: u32,
    },
}

/// What a request comes to: answered already, or a frame for the host to draw on its surface or read back.
pub enum Step {
    Done(Value),
    Show(Frame),
    Read(Frame),
}

/// Everything the engine keeps between requests that is not the GPU: the faces, the composition loaded, solo and hide.
pub struct Session {
    pub painter: Painter,
    /// pages handed in by the host, drawn by an engine with no outside renderer of its own ([`Session::attach`])
    pub handed: std::rc::Rc<std::cell::RefCell<crate::outside::handed::Handed>>,
    comp: Option<Comp>,
    solo: Vec<String>,
    hidden: Vec<String>,
}

impl Session {
    pub fn new(device_fonts: bool) -> Self {
        Self {
            painter: Painter::new(device_fonts),
            handed: Default::default(),
            comp: None,
            solo: vec![],
            hidden: vec![],
        }
    }

    /// Gives `gpu` the pages the host hands in as its outside renderer, unless it has one of its own.
    pub fn attach(&self, gpu: &mut Renderer) {
        if gpu.outside.is_none() {
            gpu.outside = Some(Box::new(crate::outside::handed::HandedRenderer(
                self.handed.clone(),
            )));
        }
    }

    /// What a drawn frame answers: its tally, and the pages it wanted from the host.
    pub fn shown(&self, t: Tally) -> Value {
        let mut v = tally(t);
        let pages = self.handed.borrow_mut().take_wanted();
        if !pages.is_empty() {
            v["pages"] = json!(pages);
        }
        v
    }

    fn comp(&self) -> Result<&Comp, String> {
        self.comp.as_ref().ok_or_else(|| "no source loaded".into())
    }

    /// Answers a request that needs no GPU, or hands back the frame one asks to draw.
    pub fn answer(&mut self, req: Request, bytes: Option<&[u8]>) -> Result<Step, String> {
        Ok(Step::Done(match req {
            Request::Font {
                family,
                ranges,
                weight,
                italic,
            } => {
                let bytes = bytes.ok_or("a font comes with its bytes")?;
                let face = FaceInfo {
                    family: family.as_deref(),
                    ranges: &ranges,
                    weight,
                    italic,
                };
                self.painter.add_font(bytes, face)?;
                json!({})
            }
            Request::Faces { css } => json!(crate::fonts::faces_in(&css)),
            Request::Load { entry, files } => {
                let mut out = format::compile_files(&entry, &|p| files.get(p).cloned());
                self.comp = out.comp.take();
                serde_json::to_value(&out).map_err(|e| e.to_string())?
            }
            Request::Meta => match &self.comp {
                Some(c) => json!({
                    "width": c.width,
                    "height": c.height,
                    "rate": { "num": c.rate.num, "den": c.rate.den },
                    "frames": c.frames(),
                    "duration": c.duration,
                }),
                None => Value::Null,
            },
            Request::Shown { solo, hidden } => {
                self.solo = solo;
                self.hidden = hidden;
                json!({})
            }
            Request::Draw { at } => return Ok(Step::Show(self.frame_at(at)?)),
            Request::Pixels { at } => return Ok(Step::Read(self.frame_at(at)?)),
            Request::DrawList { frame } => return Ok(Step::Show(frame)),
            Request::PixelsList { frame } => return Ok(Step::Read(frame)),
            Request::Boxes { at, ids } => {
                let t = at.seconds()?;
                let comp = self.comp.as_ref().ok_or("no source loaded")?;
                let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
                let painter = std::cell::RefCell::new(&mut self.painter);
                let measure =
                    |item: &crate::scene::Item, span| painter.borrow_mut().laid(item, span, None);
                json!(comp.boxes(t, &ids, Some(&measure)))
            }
            Request::Hit { at, x, y } => {
                let t = at.seconds()?;
                let comp = self.comp.as_ref().ok_or("no source loaded")?;
                let painter = std::cell::RefCell::new(&mut self.painter);
                let measure =
                    |item: &crate::scene::Item, span| painter.borrow_mut().laid(item, span, None);
                json!(comp.hit(t, x, y, Some(&measure)))
            }
            Request::Outside {
                key,
                frame,
                width,
                height,
            } => {
                let bytes = bytes.ok_or("a page's frame comes with its bytes")?;
                self.handed
                    .borrow_mut()
                    .hand(&key, frame, width, height, bytes.to_vec())?;
                json!({})
            }
            Request::Values { at, wants } => {
                let t = at.seconds()?;
                let comp = self.comp()?;
                Value::Array(
                    wants
                        .iter()
                        .map(|w| comp.value_at(&w.id, &w.attr, t).unwrap_or(Value::Null))
                        .collect(),
                )
            }
        }))
    }

    fn frame_at(&mut self, at: At) -> Result<Frame, String> {
        let t = at.seconds()?;
        let comp = self.comp.as_ref().ok_or("no source loaded")?;
        if self.solo.is_empty() && self.hidden.is_empty() {
            let painter = &mut self.painter;
            return Ok(comp.frame_with(t, &mut |item, span| painter.laid(item, span, None)));
        }
        let solo: Vec<&str> = self.solo.iter().map(String::as_str).collect();
        let hidden: Vec<&str> = self.hidden.iter().map(String::as_str).collect();
        let painter = std::cell::RefCell::new(&mut self.painter);
        let measure = |item: &crate::scene::Item, span| painter.borrow_mut().laid(item, span, None);
        Ok(comp.frame_shown(t, &solo, &hidden, Some(&measure)))
    }
}

/// What a drawn frame answers.
pub fn tally(t: Tally) -> Value {
    json!({ "items": t.items, "glyphs": t.glyphs })
}

/// Draws `frame` into a texture of its own and reads its pixels back: RGBA, premultiplied, row by row, at the
/// frame's size. Natively the device is polled until the copy lands; on the web the browser maps the buffer later.
pub async fn read(
    painter: &mut Painter,
    gpu: &mut Renderer,
    frame: &Frame,
) -> Result<(u32, u32, Vec<u8>), String> {
    let (prims, _) = painter.paint(frame);
    let (w, h) = (prims.width, prims.height);
    let target = gpu.target(w, h);
    gpu.draw_target(
        &prims,
        &target.create_view(&wgpu::TextureViewDescriptor::default()),
    );
    let row = w * 4;
    let padded = row.div_ceil(256) * 256;
    let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("moga-gpu read back"),
        size: (padded * h) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut enc = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    enc.copy_texture_to_buffer(
        target.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded),
                rows_per_image: None,
            },
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
    );
    gpu.queue.submit([enc.finish()]);
    let (tx, rx) = futures_channel::oneshot::channel();
    buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| {
        let _ = tx.send(r);
    });
    #[cfg(not(target_arch = "wasm32"))]
    gpu.device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|e| format!("poll: {e}"))?;
    rx.await
        .map_err(|_| "read back dropped".to_string())?
        .map_err(|e| format!("map: {e}"))?;
    let data = buffer.slice(..).get_mapped_range();
    let mut out = Vec::with_capacity((row * h) as usize);
    for y in 0..h as usize {
        out.extend_from_slice(&data[y * padded as usize..y * padded as usize + row as usize]);
    }
    Ok((w, h, out))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(s: &mut Session, req: Value) -> Result<Step, String> {
        let req: Request = serde_json::from_value(req).map_err(|e| e.to_string())?;
        s.answer(req, None)
    }

    fn done(step: Result<Step, String>) -> Value {
        match step {
            Ok(Step::Done(v)) => v,
            Ok(_) => panic!("a frame, not an answer"),
            Err(e) => panic!("{e}"),
        }
    }

    const FILM: &str = r##"export default (
  <Composition id="film" width={320} height={180} fps={29.97} duration={2}>
    <Rect id="box" x={10} y={10} w={100} h={50} fill="#ff0000" />
  </Composition>
);"##;

    #[test]
    fn a_frame_is_an_index_at_a_rate() {
        let at: At =
            serde_json::from_value(json!({ "frame": 1798, "rate": { "num": 30000, "den": 1001 } }))
                .unwrap();
        assert_eq!(at.seconds().unwrap(), 1798.0 * 1001.0 / 30000.0);
        let zero: At =
            serde_json::from_value(json!({ "frame": 1, "rate": { "num": 0, "den": 1 } })).unwrap();
        assert!(zero.seconds().is_err());
    }

    #[test]
    fn loads_then_answers_meta_boxes_and_values() {
        let mut s = Session::new(false);
        assert!(done(ask(&mut s, json!({ "op": "meta" }))).is_null());
        let out = done(ask(
            &mut s,
            json!({ "op": "load", "entry": "main.tsx", "files": { "main.tsx": FILM } }),
        ));
        let errors: Vec<&Value> = out["diagnostics"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|d| d["severity"] == "error")
            .collect();
        assert!(errors.is_empty(), "{errors:?}");
        let meta = done(ask(&mut s, json!({ "op": "meta" })));
        assert_eq!(meta["rate"], json!({ "num": 30000, "den": 1001 }));
        assert_eq!(meta["width"], json!(320.0));
        let at = json!({ "frame": 3, "rate": { "num": 30000, "den": 1001 } });
        let boxes = done(ask(
            &mut s,
            json!({ "op": "boxes", "at": at, "ids": ["box"] }),
        ));
        assert_eq!(boxes.as_array().unwrap().len(), 1, "{boxes}");
        let hit = done(ask(
            &mut s,
            json!({ "op": "hit", "at": at, "x": 50, "y": 30 }),
        ));
        assert_eq!(hit, json!(["box"]));
        let values = done(ask(
            &mut s,
            json!({ "op": "values", "at": at, "wants": [{ "id": "box", "attr": "w" }, { "id": "nobody", "attr": "w" }] }),
        ));
        assert_eq!(values, json!([100.0, null]));
        assert!(matches!(
            ask(&mut s, json!({ "op": "draw", "at": at })),
            Ok(Step::Show(_))
        ));
    }

    #[test]
    fn says_what_is_wrong() {
        let mut s = Session::new(false);
        let at = json!({ "frame": 0, "rate": { "num": 30, "den": 1 } });
        assert_eq!(
            ask(&mut s, json!({ "op": "draw", "at": at }))
                .err()
                .unwrap(),
            "no source loaded"
        );
        assert!(ask(&mut s, json!({ "op": "font" })).is_err());
        assert!(ask(&mut s, json!({ "op": "teleport" })).is_err());
    }
}
