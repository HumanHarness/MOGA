// A deliberately narrow composition player. The CPU samples MOGA's timeline in Rust.
// The macOS bridge owns AVFoundation, the Metal command queue, drawables and optional WK view.
use serde_json::Value;
use std::{error::Error, ffi::c_char, fs};

#[derive(Clone, Copy, Default)]
#[repr(C)]
struct Tile {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    rotation: f32,
    scale: f32,
    radius: f32,
    blur: f32,
    opacity: f32,
}
#[derive(Clone, Copy, Default)]
#[repr(C)]
struct Camera {
    local: f64,
    yaw: f64,
    radius: f64,
    lift: f64,
    fov: f64,
    active: i32,
}
#[derive(Default)]
#[repr(C)]
struct FramePlan {
    tile: [Tile; 4],
    source: [f64; 4],
    camera: Camera,
}
struct Track {
    base: Tile,
    start: f64,
    offset: f64,
    motion: Vec<Key>,
}
struct Model {
    start: f64,
    end: f64,
    base: Camera,
    motion: Vec<Key>,
}
struct Key {
    field: String,
    at: f64,
    duration: f64,
    a: f64,
    b: f64,
}
struct Engine {
    tracks: Vec<Track>,
    model: Option<Model>,
    fps: f64,
}
fn num(v: &Value, k: &str, d: f64) -> f64 {
    v[k].as_f64().unwrap_or(d)
}
fn keys(layer: &Value, supported: &[&str]) -> Result<Vec<Key>, Box<dyn Error>> {
    let mut out = Vec::new();
    for a in layer["anim"].as_array().into_iter().flatten() {
        let k = a["prop"].as_str().ok_or("missing property")?;
        if a["ease"] != "linear" || !supported.contains(&k) {
            return Err(format!("unsupported animation {k}").into());
        }
        out.push(Key {
            field: k.into(),
            at: num(a, "at", 0.),
            duration: num(a, "dur", 0.),
            a: a["from"].as_f64().ok_or("from")?,
            b: a["to"].as_f64().ok_or("to")?,
        });
    }
    Ok(out)
}
impl Key {
    fn sample(&self, t: f64) -> Option<f64> {
        if t < self.at {
            return None;
        }
        let u = if self.duration > 0. {
            ((t - self.at) / self.duration).clamp(0., 1.)
        } else {
            1.
        };
        Some(self.a + (self.b - self.a) * u)
    }
}
impl Engine {
    fn read(c: &Value, from: f64, seconds: f64) -> Result<Self, Box<dyn Error>> {
        if c["meta"]["width"] != 3840
            || c["meta"]["height"] != 2160
            || c["meta"]["fps"] != 60
            || c["meta"]["background"] != "#182232"
        {
            return Err("unsupported fixture geometry or timing".into());
        }
        let mut tracks = Vec::new();
        let mut model = None;
        for l in c["elements"].as_array().ok_or("no elements")? {
            let p = &l["props"];
            let start = num(l, "start", 0.);
            let end = l["end"].as_f64().ok_or("layer duration")?;
            match l["type"].as_str() {
                Some("video") if model.is_none() && start <= from && end >= from + seconds => {
                    let tex = Tile {
                        x: num(p, "x", 0.) as f32,
                        y: num(p, "y", 0.) as f32,
                        w: num(p, "w", 0.) as f32,
                        h: num(p, "h", 0.) as f32,
                        rotation: num(p, "rotate", 0.) as f32,
                        scale: num(p, "scale", 1.) as f32,
                        radius: num(p, "radius", 0.) as f32,
                        blur: num(p, "blur", 0.) as f32,
                        opacity: num(p, "opacity", 1.) as f32,
                    };
                    tracks.push(Track {
                        base: tex,
                        start,
                        offset: num(p, "in", 0.),
                        motion: keys(l, &["scale", "rotate"])?,
                    });
                }
                Some("code")
                    if model.is_none()
                        && l["id"] == "dancers"
                        && p["w"] == 1920
                        && p["h"] == 1200
                        && p["x"] == 1920
                        && p["y"] == 1080 =>
                {
                    model = Some(Model {
                        start,
                        end,
                        base: Camera {
                            yaw: num(p, "param:yaw", 0.),
                            radius: num(p, "param:radius", 0.),
                            lift: num(p, "param:lift", 0.),
                            fov: num(p, "param:fov", 0.),
                            ..Default::default()
                        },
                        motion: keys(l, &["param:yaw", "param:radius", "param:lift", "param:fov"])?,
                    });
                }
                _ => return Err(
                    "only four visible video tiles plus an optional top code layer are implemented"
                        .into(),
                ),
            }
        }
        if tracks.len() != 4 {
            return Err("expected four independent tracks".into());
        }
        Ok(Self {
            tracks,
            model,
            fps: 60.,
        })
    }
    fn plan(&self, n: i64) -> FramePlan {
        let mut f = FramePlan::default();
        let t = n as f64 / self.fps;
        for (i, l) in self.tracks.iter().enumerate() {
            f.tile[i] = l.base;
            for k in &l.motion {
                if let Some(v) = k.sample(t - l.start) {
                    match k.field.as_str() {
                        "scale" => f.tile[i].scale = v as f32,
                        "rotate" => f.tile[i].rotation = v as f32,
                        _ => unreachable!(),
                    }
                }
            }
            f.source[i] = t - l.start + l.offset;
        }
        if let Some(m) = &self.model {
            if t >= m.start && t < m.end {
                let local = t - m.start;
                let mut c = m.base;
                c.local = local;
                c.active = 1;
                for k in &m.motion {
                    if let Some(v) = k.sample(local) {
                        match k.field.as_str() {
                            "param:yaw" => c.yaw = v,
                            "param:radius" => c.radius = v,
                            "param:lift" => c.lift = v,
                            "param:fov" => c.fov = v,
                            _ => unreachable!(),
                        }
                    }
                }
                f.camera = c;
            }
        }
        f
    }
}
#[no_mangle]
unsafe extern "C" fn fixture_open(path: *const c_char) -> *mut Engine {
    let load = || -> Result<Engine, Box<dyn Error>> {
        let path = std::ffi::CStr::from_ptr(path).to_str()?;
        Engine::read(&serde_json::from_slice(&fs::read(path)?)?, 26., 6.)
    };
    load().map_or(std::ptr::null_mut(), |e| Box::into_raw(Box::new(e)))
}
#[no_mangle]
unsafe extern "C" fn fixture_plan(e: *const Engine, n: i64, out: *mut FramePlan) {
    *out = (*e).plan(n);
}
#[no_mangle]
unsafe extern "C" fn fixture_close(e: *mut Engine) {
    drop(Box::from_raw(e));
}
