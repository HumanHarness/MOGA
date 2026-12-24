//! The Studio's viewpoint (#1769, docs/decisions/camera.md §10 "Viewpoints"): a point of view of a depth space that is
//! not in the document and never rendered, from which the preview shows the composition while it is edited (After
//! Effects' Front, Left, Top and custom views). Set on a composition compiled for the preview (`Comp::viewpoint`), it
//! takes the place of the camera filming the composition itself, at every time, for what is drawn and for what the
//! preview asks of it (boxes, hit points, the axis handles' projection), so a handle dragged there is read through the
//! view the person sees. Cameras inside nested compositions still film their own; elements kept on the frame (`fixed`,
//! a layer switched out of depth) belong to the camera's frame, so a viewpoint leaves them out, as After Effects hides
//! 2D layers in its 3D views. It sees no motion blur and no depth of field.
//!
//! `Comp::camera_poses` says where each camera of the composition stands at the frames asked, so the preview can draw
//! their frustums and the paths their eyes travel; the same numbers `camera_rig { cuts: true }` reads one frame at a time.
use super::{At, Cam, Comp, Kind, Scope, filming};
use serde::{Deserialize, Serialize};

/// A point of view in the composition's 3D space (the root container's, where `camera_rig` reads a camera's pose).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize, Serialize)]
pub struct Viewpoint {
    /// where it looks from
    pub eye: [f64; 3],
    /// right, down and forward: unit vectors (y is down; not turned, forward is −z)
    pub axes: [[f64; 3]; 3],
    /// px: how far ahead of the eye a plane is drawn at life size (a long lens far away is nearly orthographic)
    pub lens: f64,
}

impl Viewpoint {
    /// As a camera filming a frame of `size`: no roll, zoom, blur or shutter.
    pub(super) fn cam(&self, size: [f64; 2]) -> Cam {
        let lens = self.lens.max(1.0);
        Cam {
            frame: size,
            x: self.eye[0],
            y: self.eye[1],
            z: self.eye[2] - lens,
            lens,
            axes: self.axes,
            ..Cam::default()
        }
    }
}

/// One camera at one frame: what its frustum is drawn from.
#[derive(Debug, Serialize)]
pub struct Pose {
    pub eye: [f64; 3],
    /// right, down and forward, unit vectors in the composition's space, before roll
    pub axes: [[f64; 3]; 3],
    pub lens: f64,
    pub zoom: f64,
    /// degrees the frame is turned about the view axis
    pub roll: f64,
}

/// Each camera of the composition (top level, source order) at each frame asked, and which one films there.
#[derive(Debug, Serialize)]
pub struct Poses {
    pub width: f64,
    pub height: f64,
    pub frames: Vec<i64>,
    /// the camera filming at each frame, or none (a gap)
    pub active: Vec<Option<String>>,
    pub cameras: Vec<CameraPoses>,
}

#[derive(Debug, Serialize)]
pub struct CameraPoses {
    pub id: String,
    /// at each frame asked, in order
    pub poses: Vec<Pose>,
}

impl Comp {
    /// Where every camera of the composition stands at each of `frames`, as the composition draws it.
    pub fn camera_poses(&self, frames: &[i64]) -> Poses {
        let cams: Vec<_> = self
            .nodes
            .iter()
            .filter(|n| n.kind == Kind::Camera)
            .collect();
        let mut out = Poses {
            width: self.width,
            height: self.height,
            frames: frames.to_vec(),
            active: Vec::with_capacity(frames.len()),
            cameras: cams
                .iter()
                .map(|c| CameraPoses {
                    id: c.id.clone(),
                    poses: Vec::with_capacity(frames.len()),
                })
                .collect(),
        };
        for &f in frames {
            let at = At {
                t: self.time_of(f.max(0)),
                fps: self.fps,
                size: [self.width, self.height],
                ..At::default()
            };
            let _scope = Scope::enter(&self.nodes, at);
            out.active
                .push(filming(&self.nodes, at).map(|c| c.id.clone()));
            for (c, list) in cams.iter().zip(out.cameras.iter_mut()) {
                let cam = super::camera(c, &self.nodes, at);
                list.poses.push(Pose {
                    eye: [cam.x, cam.y, cam.z + cam.lens],
                    axes: cam.axes,
                    lens: cam.lens,
                    zoom: cam.zoom,
                    roll: cam.roll,
                });
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Item, compile};
    use super::*;

    const SRC: &str = r##"export default (
  <Composition id="v" width={800} height={400} fps={30} duration={2}>
    <Rect id="near" threeD x={400} y={200} z={100} w={100} h={100} fill="#fff" />
    <Rect id="far" threeD x={400} y={200} z={-300} w={100} h={100} fill="#f00" />
    <Text id="caption" fixed x={100} y={350} text="hi" size={20} color="#fff" />
    <Camera id="cam" x={[{at:0,value:400},{at:2,value:600}]} y={200} z={1000} lens={1000} start={0} duration={1} />
    <Camera id="side" x={900} y={200} z={600} lens={800} rotateY={30} start={1} />
  </Composition>
);"##;

    /// How each element is laid down on the frame: the pushes' matrices and warps.
    fn places(c: &Comp, t: f64) -> Vec<String> {
        c.frame(t)
            .items
            .iter()
            .filter_map(|i| match i {
                Item::Push { matrix, warp, .. } => Some(format!("{matrix:?} {warp:?}")),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn poses_follow_each_camera_and_say_which_films() {
        let out = compile(SRC);
        let c = out.comp.expect("compiles");
        let p = c.camera_poses(&[0, 30, 59]);
        assert_eq!(
            p.active,
            vec![Some("cam".into()), Some("side".into()), Some("side".into())]
        );
        let cam = &p.cameras[0];
        assert_eq!(cam.id, "cam");
        // the eye stands `lens` in front of the plane drawn at life size, keyed along x even where it does not film
        assert!(
            (cam.poses[0].eye[0] - 400.0).abs() < 1e-9
                && (cam.poses[0].eye[2] - 1000.0).abs() < 1e-9
        );
        assert!(cam.poses[2].eye[0] > 590.0);
        assert_eq!(
            cam.poses[0].axes,
            [[1., 0., 0.], [0., 1., 0.], [0., 0., -1.]]
        );
        // turned 30° right: forward has gone towards +x
        let side = &p.cameras[1].poses[1];
        assert!(side.axes[2][0] > 0.49 && side.axes[2][0] < 0.51);
        assert_eq!(side.lens, 800.0);
    }

    #[test]
    fn a_viewpoint_replaces_the_camera_filming_and_leaves_fixed_ones_out() {
        let out = compile(SRC);
        let mut c = out.comp.expect("compiles");
        let filmed = places(&c, 0.0);
        // from straight above, far away: the scene seen edge on
        c.viewpoint = Some(Viewpoint {
            eye: [400.0, -5000.0, 0.0],
            axes: [[1., 0., 0.], [0., 0., -1.], [0., 1., 0.]],
            lens: 5000.0,
        });
        let viewed = c.frame(0.0);
        assert_ne!(places(&c, 0.0), filmed);
        // the fixed caption is the camera's frame: not drawn in a viewpoint
        assert!(!viewed.items.iter().any(|i| matches!(i, Item::Text { .. })));
        // the camera of the gap and the cut are all replaced: still elements stand where they did at 0 s
        assert_eq!(places(&c, 0.0), places(&c, 1.5));
        c.viewpoint = None;
        assert_eq!(places(&c, 0.0), filmed);
        assert!(
            c.frame(0.0)
                .items
                .iter()
                .any(|i| matches!(i, Item::Text { .. }))
        );
    }
}
