//! Pages drawn by someone else and handed in: the outside renderer of an engine that cannot run a browser itself
//! (its Wasm build in the Studio's web view or a browser). Each frame the engine draws says which pages it wants
//! ([`Handed::take_wanted`], the protocol's `pages`); the host has them drawn where it can (the desktop's CEF page
//! server, `moga-gpu --pages`; HTML-in-Canvas in a browser) and hands each frame back (the protocol's `outside` op,
//! [`Handed::hand`]). Nothing here knows how a page is drawn.
//!
//! Like a preview, it never waits: a page whose frame has not come shows the last one handed in (stale), and one
//! never handed in shows nothing.

use super::{Got, OutsideRenderer, Request, Target};
use crate::memory::{Charge, Class, Ledger};
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::Arc;

/// A page's pixels as handed in.
enum Pixels {
    /// RGBA, sRGB-encoded, premultiplied (as handed in, straight, times alpha), row by row
    Rgba(Vec<u8>),
    /// a browser's picture (HTML-in-Canvas, or a frame the page decoded): copied on the GPU, no read back
    #[cfg(target_arch = "wasm32")]
    Bitmap(web_sys::ImageBitmap),
}

// The engine owns a transferred frame until the page leaves or its next frame replaces it.
// Keep it available for a new texture in the meantime.
#[cfg(target_arch = "wasm32")]
impl Drop for Pixels {
    fn drop(&mut self) {
        if let Self::Bitmap(bitmap) = self {
            bitmap.close();
        }
    }
}

/// A page's frame as handed in.
struct Held {
    frame: i64,
    width: u32,
    height: u32,
    pixels: Pixels,
    _charge: Charge,
    /// the texture it was last written into, and whether a newer frame came since
    written: Option<wgpu::Texture>,
}

/// A page the engine wanted for the frame it just drew: what a host needs to draw it (docs/decisions/html-pages.md:
/// its time, size, scale and parameters), and whether its frame is still owed.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Wanted {
    /// the page, as the protocol's `outside` op names it back: its src and which of the frame's pages with that src
    pub key: String,
    pub src: String,
    /// seconds into the element's own time, and that time as a frame at `fps`
    pub t: f64,
    pub frame: i64,
    pub fps: f64,
    /// CSS pixels, and device pixels per CSS pixel: the frame handed back is `css × scale`
    pub css: [u32; 2],
    pub scale: f32,
    pub width: u32,
    pub height: u32,
    /// `param:<name>` values at `t`, each `{ type, value }` (number, color as sRGB 0–255 RGBA, string): the page reads
    /// them as `moga.params` and CSS variables (html-pages.md section 3; `ParamValue::js`, `ParamValue::css`)
    pub params: Vec<(String, super::ParamValue)>,
    pub duration: f64,
    /// what the page reads at `t`, as the shim's `__moga.goto(frame, fps, state)` takes it ([`super::page_state`])
    #[serde(default)]
    pub state: serde_json::Value,
    /// the names this frame may be kept under (out/baked/pages/<name>.rgba.z, [`super::frame_name`]), in the order to
    /// look for them: a preview takes an export's frame of the same size first. Empty for a page not kept, or whose
    /// folder the host has not hashed yet ([`Handed::folder`]).
    #[serde(default)]
    pub names: Vec<String>,
    /// the hash of the page's folder those names were made with, 32 hex: what the host's page must have been read from
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// no frame for this `t` has been handed in yet: the engine showed the page's last one (or nothing). An export
    /// or a read back waits for every page owed, as it waits for a clip's frames; a preview goes on.
    pub owed: bool,
}

impl Wanted {
    /// The HTTP relay reads and writes JSON. Preserve the exact decimal spellings
    /// of native preview inputs without changing how other documents are parsed.
    pub fn decimals(&self) -> Vec<String> {
        [self.t, self.fps, self.duration]
            .into_iter()
            .chain(self.params.iter().filter_map(|(_, p)| match p {
                super::ParamValue::Number(n) => Some(*n),
                _ => None,
            }))
            .map(|value| value.to_string())
            .collect()
    }

    pub fn restore_decimals(&mut self, numbers: &[String]) -> Result<(), String> {
        let mut values = numbers.iter();
        let mut next = || {
            values
                .next()
                .and_then(|s| s.parse::<f64>().ok())
                .filter(|n| n.is_finite())
                .ok_or_else(|| "invalid page number".to_string())
        };
        self.t = next()?;
        self.fps = next()?;
        self.duration = next()?;
        for (_, p) in &mut self.params {
            if let super::ParamValue::Number(n) = p {
                *n = next()?;
            }
        }
        if values.next().is_some() || self.fps <= 0.0 || frame_of(self.t, self.fps) != self.frame {
            return Err("page clock disagrees with its frame".into());
        }
        Ok(())
    }

    pub fn preview_request(&self) -> Request<'_> {
        Request {
            src: &self.src,
            t: self.t,
            fps: self.fps,
            css: self.css,
            scale: self.scale,
            params: &self.params,
            duration: self.duration,
            mode: super::Mode::Preview {
                budget: std::time::Duration::ZERO,
            },
        }
    }
}

/// The frames handed in, and the pages wanted by the frame drawn last.
pub struct Handed {
    /// Web preview has its own page state and cache, including readbacks for the preview bake.
    pub preview_pages: bool,
    held: HashMap<String, Held>,
    wanted: Vec<Wanted>,
    /// how many pages of each src the frame being drawn has asked for so far
    seen: HashMap<String, usize>,
    /// each page's folder as the host hashed it ([`super::folder_hash`]), by src
    folders: HashMap<String, u128>,
    /// the frames held are what is on screen now: they are held whatever the budget, and what is kept for later gives
    /// way to them
    ledger: Arc<Ledger>,
}

impl Default for Handed {
    fn default() -> Self {
        Self {
            preview_pages: false,
            held: HashMap::new(),
            wanted: Vec::new(),
            seen: HashMap::new(),
            folders: HashMap::new(),
            ledger: Ledger::shared(),
        }
    }
}

impl Handed {
    /// Counts a frame of this size, once the one it takes the place of is let go.
    fn charge(&mut self, key: &str, width: u32, height: u32) -> Charge {
        self.held.remove(key);
        let bytes = u64::from(width) * u64::from(height) * 4;
        self.ledger.charge(Class::Now, bytes)
    }

    /// A page's frame, handed in for `key` (as [`Wanted::key`]): RGBA, `width × height`, straight alpha. It is kept
    /// premultiplied, as every picture texture is (pictures.wgsl).
    pub fn hand(
        &mut self,
        key: &str,
        frame: i64,
        width: u32,
        height: u32,
        mut rgba: Vec<u8>,
    ) -> Result<(), String> {
        if rgba.len() != (width as usize) * (height as usize) * 4 {
            return Err(format!(
                "outside {key}: {} bytes for {width}×{height} RGBA",
                rgba.len()
            ));
        }
        premultiply(&mut rgba);
        let charge = self.charge(key, width, height);
        self.held.insert(
            key.to_owned(),
            Held {
                frame,
                width,
                height,
                pixels: Pixels::Rgba(rgba),
                _charge: charge,
                written: None,
            },
        );
        Ok(())
    }

    /// A page's frame read from where it was kept (a MOG2 file of [`Wanted::names`]): RGBA as the texture holds it,
    /// premultiplied, so written as it is.
    pub fn hand_kept(&mut self, key: &str, frame: i64, width: u32, height: u32, rgba: Vec<u8>) {
        let charge = self.charge(key, width, height);
        self.held.insert(
            key.to_owned(),
            Held {
                frame,
                width,
                height,
                pixels: Pixels::Rgba(rgba),
                _charge: charge,
                written: None,
            },
        );
    }

    /// The hash of the folder of the page `src` (by [`super::folder_hash`]), as the host read its files: from now on
    /// its frames are wanted with the names they are kept under. None: it has none now (the page is gone, or what was
    /// handed in came from other files). The frames of a page whose files changed are let go, so they are owed again.
    pub fn folder(&mut self, src: &str, hash: Option<u128>) {
        let was = match hash {
            Some(h) => self.folders.insert(src.to_owned(), h),
            None => self.folders.remove(src),
        };
        if hash.is_none() || was.is_some_and(|w| Some(w) != hash) {
            self.held
                .retain(|k, _| k.rsplit_once('#').is_none_or(|(s, _)| s != src));
        }
    }

    /// Whether a picture of the page `key` is held, of whatever frame.
    pub fn has(&self, key: &str) -> bool {
        self.held.contains_key(key)
    }

    /// Every page is owed again, and shows what it has until then: the host learned more of the pages' files than it
    /// knew when these pictures were asked for, and nothing says they are of those.
    pub fn owe_all(&mut self) {
        for held in self.held.values_mut() {
            held.frame = -1;
        }
    }

    /// The folder hash of the page `src`, for a page whose frames may be kept.
    pub fn folder_of(&self, src: &str) -> Option<u128> {
        super::kept(src)
            .then(|| self.folders.get(src).copied())
            .flatten()
    }

    /// Whether the host has told the folder hash of the page `src` ([`Handed::folder`]).
    pub fn knows(&self, src: &str) -> bool {
        self.folders.contains_key(src)
    }

    /// A page's frame handed in as a browser picture, copied to the texture on the GPU.
    #[cfg(target_arch = "wasm32")]
    pub fn hand_bitmap(&mut self, key: &str, frame: i64, bitmap: web_sys::ImageBitmap) {
        let charge = self.charge(key, bitmap.width(), bitmap.height());
        self.held.insert(
            key.to_owned(),
            Held {
                frame,
                width: bitmap.width(),
                height: bitmap.height(),
                pixels: Pixels::Bitmap(bitmap),
                _charge: charge,
                written: None,
            },
        );
    }

    /// The pages the frame drawn last wanted, once.
    pub fn take_wanted(&mut self) -> Vec<Wanted> {
        std::mem::take(&mut self.wanted)
    }

    /// The pages a frame not drawn yet will want, from its `jobs`: what [`Handed::take_wanted`] says once a renderer
    /// draws it, for a host whose renderer is still being made.
    pub fn wants(&self, jobs: &[crate::OutsideJob], mode: super::Mode) -> Vec<Wanted> {
        let mut seen: HashMap<&str, usize> = HashMap::new();
        jobs.iter()
            .map(|job| {
                let n = seen.entry(job.src.as_str()).or_insert(0);
                let key = format!("{}#{}", job.src, n);
                *n += 1;
                let request = Request {
                    src: &job.src,
                    t: job.t,
                    fps: job.fps,
                    css: job.css,
                    scale: job.scale,
                    params: &job.params,
                    duration: job.duration,
                    mode,
                };
                let come = self.held.get(&key).is_some_and(|h| {
                    [h.width, h.height] == job.size && h.frame == frame_of(job.t, job.fps)
                });
                self.wanting(key, &request, job.size, !come)
            })
            .collect()
    }

    /// A page to be asked what it draws, not for a picture (`pick.js`): at its own size, named by none of the frame's.
    pub fn picked(&self, request: &Request) -> Wanted {
        self.wanting(format!("{}#pick", request.src), request, request.css, true)
    }

    /// The page `key` as it is wanted for `request`.
    fn wanting(
        &self,
        key: String,
        request: &Request,
        [width, height]: [u32; 2],
        owed: bool,
    ) -> Wanted {
        let folder = self.folder_of(request.src);
        let names = folder.map_or_else(Vec::new, |folder| {
            let export = request.mode == super::Mode::Export;
            let own = super::frame_name(request, folder, export);
            if export || self.preview_pages {
                vec![own]
            } else {
                vec![super::frame_name(request, folder, true), own]
            }
        });
        Wanted {
            key,
            src: request.src.to_owned(),
            t: request.t,
            frame: frame_of(request.t, request.fps),
            fps: request.fps,
            css: request.css,
            scale: request.scale,
            width,
            height,
            params: request.params.to_vec(),
            duration: request.duration,
            state: super::page_state(request),
            names,
            folder: folder.map(|f| format!("{f:032x}")),
            owed,
        }
    }

    /// The page frames `jobs` (one drawn frame's pages) would want, each in the requested mode and named
    /// as it is kept, for a host that bakes them ahead of being shown. Pages not kept (an http(s) src, or a folder not hashed yet) are left out. Keys are as a drawing gives
    /// them (`src#n`); nothing is held or wanted by this.
    pub fn to_bake(&self, jobs: &[crate::OutsideJob], export: bool) -> Vec<Wanted> {
        let mut seen: HashMap<&str, usize> = HashMap::new();
        let mut out = Vec::new();
        for job in jobs {
            let n = seen.entry(job.src.as_str()).or_insert(0);
            let key = format!("{}#{}", job.src, n);
            *n += 1;
            let Some(&folder) = self.folders.get(&job.src) else {
                continue;
            };
            if !super::kept(&job.src) {
                continue;
            }
            let request = super::Request {
                src: &job.src,
                t: job.t,
                fps: job.fps,
                css: job.css,
                scale: job.scale,
                params: &job.params,
                duration: job.duration,
                mode: if export {
                    super::Mode::Export
                } else {
                    super::Mode::Preview {
                        budget: std::time::Duration::ZERO,
                    }
                },
            };
            out.push(Wanted {
                key,
                src: job.src.clone(),
                t: job.t,
                frame: frame_of(job.t, job.fps),
                fps: job.fps,
                css: job.css,
                scale: job.scale,
                width: job.size[0],
                height: job.size[1],
                params: job.params.clone(),
                duration: job.duration,
                state: super::page_state(&request),
                names: vec![super::frame_name(&request, folder, export)],
                folder: Some(format!("{folder:032x}")),
                owed: true,
            });
        }
        out
    }
    /// Native preview plans the actual local times, including trims and repeated placements.
    /// The page server resolves the folder version before it can certify a reply.
    pub fn preview(jobs: &[crate::OutsideJob]) -> Vec<Wanted> {
        let budget = std::time::Duration::ZERO;
        Self::default().wants(jobs, super::Mode::Preview { budget })
    }
}

/// Straight RGBA to premultiplied, in place, as a picture texture holds it (pictures.wgsl).
pub fn premultiply(rgba: &mut [u8]) {
    for p in rgba.as_chunks_mut::<4>().0 {
        let a = p[3] as u32;
        if a < 255 {
            for c in &mut p[..3] {
                *c = ((*c as u32 * a + 127) / 255) as u8;
            }
        }
    }
}

/// Premultiplied RGBA back to straight, in place, as a 2D canvas takes it ([`premultiply`] undone).
pub fn unpremultiply(rgba: &mut [u8]) {
    for p in rgba.as_chunks_mut::<4>().0 {
        let a = p[3] as u32;
        if a > 0 && a < 255 {
            for c in &mut p[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
}

/// [`Handed`] as the engine's outside renderer, shared with whoever hands frames in.
pub struct HandedRenderer(pub Rc<RefCell<Handed>>);

/// The frame a time falls in, at a rate.
pub fn frame_of(t: f64, fps: f64) -> i64 {
    (t * fps + 1e-6).floor() as i64
}

impl OutsideRenderer for HandedRenderer {
    fn frame(&mut self, request: &Request, target: &Target) -> Result<Got, String> {
        let Target::Texture {
            queue,
            texture: target,
            ..
        } = target
        else {
            return Err("a page handed in is drawn into a texture only".into());
        };
        let mut h = self.0.borrow_mut();
        let preview;
        let request = if h.preview_pages {
            preview = Request {
                mode: super::Mode::Preview {
                    budget: std::time::Duration::ZERO,
                },
                ..request.clone()
            };
            &preview
        } else {
            request
        };
        // the first page of a frame: what the frame before wanted is gone (a host that did not take it missed it)
        if h.seen.is_empty() {
            h.wanted.clear();
        }
        let n = h.seen.entry(request.src.to_owned()).or_insert(0);
        let key = format!("{}#{}", request.src, n);
        *n += 1;
        let frame = frame_of(request.t, request.fps);
        let (width, height) = (target.width(), target.height());
        let got = match h.held.get_mut(&key) {
            Some(held) if (held.width, held.height) == (width, height) => {
                if held.written.as_ref() != Some(target) {
                    let size = wgpu::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    };
                    match &held.pixels {
                        Pixels::Rgba(rgba) => queue.write_texture(
                            target.as_image_copy(),
                            rgba,
                            wgpu::TexelCopyBufferLayout {
                                offset: 0,
                                bytes_per_row: Some(width * 4),
                                rows_per_image: None,
                            },
                            size,
                        ),
                        #[cfg(target_arch = "wasm32")]
                        Pixels::Bitmap(b) => queue.copy_external_image_to_texture(
                            &wgpu::CopyExternalImageSourceInfo {
                                source: wgpu::ExternalImageSource::ImageBitmap(b.clone()),
                                origin: wgpu::Origin2d::ZERO,
                                flip_y: false,
                            },
                            wgpu::CopyExternalImageDestInfo {
                                texture: target,
                                mip_level: 0,
                                origin: wgpu::Origin3d::ZERO,
                                aspect: wgpu::TextureAspect::All,
                                color_space: wgpu::PredefinedColorSpace::Srgb,
                                premultiplied_alpha: true,
                            },
                            size,
                        ),
                    }
                    held.written = Some(target.clone());
                }
                if held.frame == frame {
                    Got::Fresh
                } else {
                    Got::Stale
                }
            }
            // none yet, or one of another size (the element was resized): the texture keeps what it has
            _ => Got::Stale,
        };
        let wanted = h.wanting(key, request, [width, height], got != Got::Fresh);
        h.wanted.push(wanted);
        Ok(got)
    }

    fn end_frame(&mut self) {
        let mut h = self.0.borrow_mut();
        h.seen.clear();
        // pages no longer drawn are let go
        let keep: std::collections::HashSet<String> =
            h.wanted.iter().map(|w| w.key.clone()).collect();
        h.held.retain(|k, _| keep.contains(k));
    }
}

#[cfg(test)]
#[test]
fn native_preview_clock_survives_json_at_every_page_version() {
    // These eight samples from a 30 fps page used to move by one ulp in --pages.
    // (local frame, time received before the decimal sidecar). Keep both
    // neighbours too, including the sample just beyond the end of the page.
    let drift: [(i64, f64); 8] = [
        (7, 0.23333333333333336),
        (28, 0.9333333333333332),
        (29, 0.9666666666666668),
        (32, 1.0666666666666669),
        (43, 1.4333333333333331),
        (47, 1.5666666666666669),
        (58, 1.9333333333333331),
        (59, 1.9666666666666663),
    ];
    let mut changed = vec![];
    for frame in 0..=60 {
        let t = frame as f64 / 30.0;
        let w = Wanted {
            key: "media/pulse.html#0".into(),
            src: "media/pulse.html".into(),
            t,
            frame,
            fps: 30.0,
            css: [120, 80],
            scale: 1.0,
            width: 120,
            height: 80,
            params: vec![],
            duration: 2.0,
            state: serde_json::Value::Null,
            names: vec![],
            folder: None,
            owed: true,
        };
        let relay = |original: &Wanted| {
            let (mut got, decimals): (Wanted, Vec<String>) = serde_json::from_slice(
                &serde_json::to_vec(&(original, original.decimals())).unwrap(),
            )
            .unwrap();
            got.restore_decimals(&decimals).unwrap();
            got
        };
        let got = relay(&w);
        let key = |w: &Wanted| {
            super::preview_name(&w.preview_request(), 0x3d40e7e7fbc9a035e57ba342f4d5e956)
        };
        if let Some((_, old)) = drift.iter().find(|(n, _)| *n == frame) {
            let mut shifted = w.clone();
            shifted.t = *old;
            assert_ne!(key(&got), key(&shifted), "local frame {frame}");
        }
        let folder = 0x3d40e7e7fbc9a035e57ba342f4d5e956;
        assert_ne!(
            key(&w),
            super::frame_name(&w.preview_request(), folder, false)
        );
        assert_ne!(
            key(&w),
            super::frame_name(&w.preview_request(), folder, true)
        );
        let mut parameterized = w.clone();
        parameterized
            .params
            .push(("ratio".into(), super::ParamValue::Number(t)));
        parameterized.duration = t + 3.0;
        parameterized.scale = 1.25;
        assert_eq!(key(&parameterized), key(&relay(&parameterized)));
        assert!(parameterized.restore_decimals(&["NaN".into()]).is_err());
        if got.t.to_bits() != t.to_bits() || key(&got) != key(&w) {
            changed.push((frame, t, got.t, key(&w), key(&got)));
        }
    }
    assert!(changed.is_empty(), "{changed:?}");
}

#[cfg(test)]
mod tests {
    use super::{Handed, premultiply, unpremultiply};
    use crate::memory::{Class, Ledger};
    use std::sync::Arc;

    #[test]
    fn the_frames_held_are_counted_until_their_page_goes() {
        let ledger = Arc::new(Ledger::new(0));
        let mut pages = Handed {
            ledger: ledger.clone(),
            ..Handed::default()
        };
        pages.hand("a.html#0", 0, 2, 2, vec![0; 16]).unwrap();
        pages.hand_kept("b.html#0", 0, 4, 1, vec![0; 16]);
        let held = ledger.held(Class::Now);
        assert!(held > 0);
        // a newer frame takes the older one's place, and one refused takes nothing
        pages.hand("a.html#0", 1, 2, 2, vec![0; 16]).unwrap();
        assert!(pages.hand("a.html#0", 2, 2, 2, vec![0; 3]).is_err());
        assert_eq!(ledger.held(Class::Now), held);
        // its files changed: its frame is let go, the other page's is not
        pages.folder("a.html", None);
        assert_eq!(ledger.held(Class::Now), held / 2);
    }

    #[test]
    fn unpremultiplying_undoes_premultiplying() {
        let straight = [200u8, 100, 0, 128, 10, 20, 30, 255, 99, 99, 99, 0];
        let mut px = straight;
        premultiply(&mut px);
        unpremultiply(&mut px);
        for (got, want) in px.iter().zip(straight).take(8) {
            assert!(got.abs_diff(want) <= 1, "{px:?} from {straight:?}");
        }
        assert_eq!(px[11], 0);
    }
}
