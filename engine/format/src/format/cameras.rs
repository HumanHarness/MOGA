//! Camera layer intervals, in composition frames. Consult the same predicate and stack
//! as contents(). Static cameras need one sample per cut, not one per frame.
use super::{At, Comp, Kind, Node, Param, Scope, Value, filming, sample_path};
use serde::Serialize;

#[derive(Serialize)]
pub struct CameraLayer {
    id: String,
    start: f64,
    duration: Option<f64>,
    off: bool,
    span: [i64; 2],
    effective: Vec<[i64; 2]>,
    local: Local,
    world: World,
}

#[derive(Serialize)]
struct World {
    eye: [f64; 3],
    forward: [f64; 3],
    roll: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Local {
    position: [f64; 3],
    target: Option<[f64; 3]>,
    rotate_x: f64,
    rotate_y: f64,
    roll: f64,
    lens: f64,
    zoom: f64,
    focus_distance: f64,
    aperture: f64,
    shutter: f64,
    motion_blur_off: bool,
}

impl Local {
    fn read(c: &Node, t: At) -> Self {
        let lens = c.num("lens", t, 0.);
        Self {
            position: [c.num("x", t, 0.), c.num("y", t, 0.), c.num("z", t, lens)],
            target: match c.props.get("target") {
                Some(Param::Path(m)) => Some(sample_path(&m.keys, t.t)),
                _ => None,
            },
            rotate_x: c.num("rotateX", t, 0.),
            rotate_y: c.num("rotateY", t, 0.),
            roll: c.num("roll", t, 0.),
            lens,
            zoom: c.num("zoom", t, 1.),
            focus_distance: c.num("focusDistance", t, lens),
            aperture: c.num("aperture", t, 0.),
            shutter: c.num("shutter", t, 0.),
            motion_blur_off: c.bool("motionBlurOff"),
        }
    }
}

#[derive(Serialize)]
pub struct Cameras {
    fps: f64,
    frames: i64,
    frame: i64,
    at: f64,
    active: Option<String>,
    cameras: Vec<CameraLayer>,
    gaps: Vec<[i64; 2]>,
}

impl Comp {
    pub fn cameras(&self, frame: i64) -> Cameras {
        let frames = self.frames();
        let at = |n| At {
            t: self.time_of(n),
            fps: self.fps,
            size: [self.width, self.height],
            ..At::default()
        };
        let sample = at(frame);
        let mut result = Cameras {
            fps: self.fps,
            frames,
            frame,
            at: sample.t,
            active: None,
            cameras: Vec::new(),
            gaps: Vec::new(),
        };
        let _scope = Scope::enter(&self.nodes, sample);
        let first = |time: f64| {
            let mut lo = 0;
            let mut hi = frames;
            while lo < hi {
                let m = lo + (hi - lo) / 2;
                if self.time_of(m) + 1e-9 < time {
                    lo = m + 1
                } else {
                    hi = m
                }
            }
            lo
        };
        let mut edges = vec![0, frames];
        let mut dynamic = false;
        for c in self.nodes.iter().filter(|n| n.kind == Kind::Camera) {
            let start = c.num("start", sample, 0.);
            let duration = c
                .props
                .contains_key("duration")
                .then(|| c.num("duration", sample, 0.));
            let span = [first(start), duration.map_or(frames, |d| first(start + d))];
            edges.extend(span);
            dynamic |= ["start", "duration", "when"]
                .iter()
                .any(|k| !matches!(c.props.get(*k), None | Some(Param::Fixed(Value::Num(_)))));
            let cam = super::camera(c, &self.nodes, sample);
            result.cameras.push(CameraLayer {
                id: c.id.clone(),
                start,
                duration,
                off: c.bool("off"),
                span,
                effective: Vec::new(),
                local: Local::read(c, sample),
                world: World {
                    eye: [cam.x, cam.y, cam.z + cam.lens],
                    forward: cam.axes[2],
                    roll: cam.roll,
                },
            });
        }
        let mut add = |a, b| {
            let t = at(a);
            let _scope = dynamic.then(|| Scope::enter(&self.nodes, t));
            let spans = if let Some(c) = filming(&self.nodes, t) {
                if a <= frame && frame < b {
                    result.active = Some(c.id.clone());
                }
                &mut result
                    .cameras
                    .iter_mut()
                    .find(|layer| layer.id == c.id)
                    .unwrap()
                    .effective
            } else {
                &mut result.gaps
            };
            if let Some(last) = spans.last_mut().filter(|r| r[1] == a) {
                last[1] = b;
            } else {
                spans.push([a, b]);
            }
        };
        if dynamic {
            for f in 0..frames {
                add(f, f + 1);
            }
        } else {
            edges.sort_unstable();
            edges.dedup();
            for pair in edges.windows(2) {
                add(pair[0], pair[1]);
            }
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::super::compile;

    #[test]
    fn cuts_resume_and_skip_hidden_cameras() {
        let c = compile(
            r#"export default (
          <Composition id="main" width={800} height={400} fps={30} duration={4}>
            <Camera id="a" lens={600} duration={3}/>
            <Camera id="b" lens={900} start={1} duration={1} shutter={120} motionBlurOff={true}/>
            <Camera id="hidden" off={true}/>
          </Composition>
        );"#,
        )
        .comp
        .unwrap();
        for (f, id) in [
            (90, None),
            (30, Some("b")),
            (29, Some("a")),
            (60, Some("a")),
            (59, Some("b")),
            (89, Some("a")),
        ] {
            let plan = c.cameras(f);
            assert_eq!(plan.active.as_deref(), id);
            assert_eq!(plan.cameras[0].effective, [[0, 30], [60, 90]]);
            assert_eq!(plan.cameras[1].effective, [[30, 60]]);
            assert!(plan.cameras[2].effective.is_empty());
            assert_eq!(plan.gaps, [[90, 120]]);
        }
        let t = 1.0.into();
        let b = super::filming(&c.nodes, t).unwrap();
        assert_eq!(super::super::camera(b, &c.nodes, t).shutter, 0.);
        assert_eq!(b.num("shutter", t, 0.), 120.);
    }
}
