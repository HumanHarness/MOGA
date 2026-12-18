//! A sibling Path supplies a point in the container, before the camera. As with a parent,
//! resolve once, after reading the container, and rebuild the chain on a live edit.
use super::*;

impl Node {
    pub(super) fn placement_source(&self) -> Option<&Arc<Node>> {
        self.motion_path.as_ref().or(self.parent.as_ref())
    }

    pub(super) fn bind_placement(&mut self, source: Option<Arc<Node>>) {
        if self.props.contains_key("motionPath") {
            self.motion_path = source;
        } else {
            self.parent = source;
        }
    }

    pub(super) fn xy(&self, at: At) -> [f64; 2] {
        let Some(route) = &self.motion_path else {
            return [self.num("x", at, 0.), self.num("y", at, 0.)];
        };
        let t = At {
            dx: 0.,
            dy: 0.,
            cam: None,
            ..at
        };
        let (path, _) = route.geometry(t, &PathCache::default());
        let place = route.path_place(route.place(t), &path, t);
        let transform = crate::placed(&place, 0., 0.);
        let u = self.num("motionProgress", t, 0.).clamp(0., 1.);
        let sample = |line: &Flat| line.at_length(u * line.length()).map(|(p, _)| p);
        let origin = path
            .elements()
            .first()
            .and_then(|e| e.end_point())
            .unwrap_or_default();
        // Uniform scale leaves fractions unchanged. Stretching one axis changes the length of each segment.
        let p = if place.scale_x.abs() == place.scale_y.abs() && route.still() {
            let line = route.memo.3.get_or_init(|| Box::new(guide(&path)));
            transform * sample(line).unwrap_or(origin)
        } else {
            sample(&guide(&(transform * (*path).clone()))).unwrap_or(transform * origin)
        };
        [p.x, p.y]
    }

    fn valid_route(&self) -> bool {
        if self.kind != Kind::Path {
            return false;
        }
        match self.props.get("d") {
            Some(Param::Fixed(Value::Path(p, _))) => Flat::new(p).length() > 0.,
            Some(Param::Outlines(_) | Param::PathOf(_)) => true,
            _ => self
                .points()
                .is_some_and(|pts| pts.windows(2).any(|pair| pair[0][..2] != pair[1][..2])),
        }
    }
}

impl Compiler<'_, '_> {
    pub(super) fn check_motion(&mut self, props: &Props, span: Span, id: Option<&str>) {
        if props.contains_key("motionPath") {
            for attr in ["position", "x", "y", "parent"] {
                if props.contains_key(attr) {
                    self.error(
                        "motion-path-conflict",
                        &format!(
                            "`motionPath` supplies both coordinates and conflicts with `{attr}`"
                        ),
                        span,
                        id,
                        Some(attr),
                        Some(format!("remove `{attr}` or move it to the Path")),
                    );
                }
            }
        } else if props.contains_key("motionProgress") {
            self.error(
                "missing-motion-path",
                "motionProgress needs a sibling Path",
                span,
                id,
                Some("motionProgress"),
                Some("motionPath={ref(\"route\")}".into()),
            );
        }
    }

    pub(super) fn bind_siblings(&mut self, nodes: &mut [Node]) {
        let named = |n: &Node| match n.props.get("motionPath").or_else(|| n.props.get("parent")) {
            Some(Param::Fixed(Value::Str(p))) => Some(p.clone()),
            _ => None,
        };
        // A parent or a Path can itself follow another sibling. Resolve the whole chain from its root.
        let mut done: Vec<Option<Option<Arc<Node>>>> = vec![None; nodes.len()];
        for start in 0..nodes.len() {
            let mut chain = vec![start];
            loop {
                let at = *chain.last().unwrap();
                if done[at].is_some() {
                    break;
                }
                let Some(want) = named(&nodes[at]) else {
                    done[at] = Some(None);
                    break;
                };
                let node = &nodes[at];
                let motion = node.props.contains_key("motionPath");
                let attr = if motion { "motionPath" } else { "parent" };
                let span = self
                    .reference_spans
                    .get(&format!("{}/{attr}", node.id))
                    .copied()
                    .unwrap_or_default();
                let Some(p) = nodes.iter().position(|n| n.id == want) else {
                    let ids: Vec<&str> = nodes
                        .iter()
                        .map(|n| n.id.as_str())
                        .filter(|i| !i.is_empty())
                        .collect();
                    let sug = closest(&want, &ids).map(|s| format!("did you mean \"{s}\"?"));
                    if motion {
                        self.error(
                            "unknown-motion-path",
                            &format!("motionPath names {want:?}, which is not a sibling Path"),
                            span,
                            Some(&node.id),
                            Some(attr),
                            sug,
                        );
                    } else {
                        self.error("unknown-parent", &format!("`parent` \"{want}\" is no layer of this container; a parent is a sibling"), span, Some(&node.id), Some(attr), sug);
                    }
                    done[at] = Some(None);
                    break;
                };
                if let Some(k) = chain.iter().position(|&c| c == p) {
                    let ids: Vec<&str> = chain[k..]
                        .iter()
                        .chain([&p])
                        .map(|&c| nodes[c].id.as_str())
                        .collect();
                    let path = chain[k..]
                        .iter()
                        .find(|&&c| nodes[c].props.contains_key("motionPath"));
                    if let Some(&c) = path {
                        let el = &nodes[c].id;
                        let span = self
                            .reference_spans
                            .get(&format!("{el}/motionPath"))
                            .copied()
                            .unwrap_or_default();
                        self.error(
                            "motion-path-cycle",
                            &format!("motionPath depends on itself through {}", ids.join(" → ")),
                            span,
                            Some(el),
                            Some("motionPath"),
                            Some("break the chain at one of these elements".into()),
                        );
                    } else {
                        self.error(
                            "parent-cycle",
                            &format!("these layers follow each other round: {}", ids.join(" → ")),
                            span,
                            Some(&node.id),
                            Some(attr),
                            Some("take `parent` off one of them".into()),
                        );
                    }
                    for &c in &chain[k..] {
                        done[c] = Some(None);
                    }
                    break;
                }
                if motion && !nodes[p].valid_route() {
                    self.error(
                        "invalid-motion-path",
                        &format!("{want:?} must be a Path with nonzero length"),
                        span,
                        Some(&node.id),
                        Some(attr),
                        None,
                    );
                    done[at] = Some(None);
                    break;
                }
                chain.push(p);
            }
            // the chain's top is resolved; each below it follows the one above
            for w in chain.windows(2).rev() {
                let (child, p) = (w[0], w[1]);
                if done[child].is_none() {
                    let mut up = nodes[p].clone();
                    up.children.clear();
                    up.bind_placement(done[p].clone().flatten());
                    done[child] = Some(Some(Arc::new(up)));
                }
            }
        }
        for (n, d) in nodes.iter_mut().zip(done) {
            n.bind_placement(d.flatten());
        }
    }
}

// Progress 1 means the last contour's end, even when an earlier contour closed.
fn guide(path: &BezPath) -> Flat {
    let mut line = Flat::new(path);
    line.closed = false;
    line
}
