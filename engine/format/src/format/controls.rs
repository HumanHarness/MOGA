use super::*;

pub(super) fn read<'a>(call: &'a CallExpression) -> Option<(&'a str, &'a str)> {
    if !matches!(&call.callee, Expression::Identifier(i) if i.name=="prop")
        || call.arguments.len() != 2
    {
        return None;
    }
    let arg = |n: usize| text(call.arguments[n].as_expression()?);
    Some((arg(0)?, arg(1)?))
}

fn text<'a>(x: &'a Expression) -> Option<&'a str> {
    if let Expression::StringLiteral(s) = unparen(x) {
        s.value.as_str()
    } else {
        None
    }
}
fn attr<'a, 'b>(e: &'a JSXElement<'b>, name: &str) -> Option<&'a JSXAttribute<'b>> {
    e.opening_element.attributes.iter().find_map(|a| match a {
        JSXAttributeItem::Attribute(a) if attr_name(a) == name => Some(a.as_ref()),
        _ => None,
    })
}
fn expression<'a, 'b>(a: &'a JSXAttribute<'b>) -> Option<&'a Expression<'b>> {
    if let Some(JSXAttributeValue::ExpressionContainer(c)) = &a.value {
        c.expression.as_expression().map(unparen)
    } else {
        None
    }
}
fn fields<'a, 'b>(x: &'a Expression<'b>) -> Option<Vec<(String, &'a Expression<'b>)>> {
    let Expression::ObjectExpression(o) = unparen(x) else {
        return None;
    };
    let mut entries = vec![];
    for item in &o.properties {
        let p = item.as_property()?;
        let name = p.key.static_name()?.display().to_string();
        if name.is_empty() || entries.iter().any(|(n, _)| *n == name) {
            return None;
        }
        entries.push((name, unparen(&p.value)));
    }
    Some(entries)
}
impl Compiler<'_, '_> {
    pub(super) fn on_control_clock(&self) -> bool {
        if self.in_component {
            return self.clip.is_empty();
        }
        self.clip.len() == 1
            || (self.clip.len() == 2 && self.layer.is_some() && self.clip[1].0 == 0.)
    }
    pub(super) fn selected_element(&self, call: &CallExpression) -> Option<String> {
        let Expression::CallExpression(inner) = call.arguments.first()?.as_expression()? else {
            return None;
        };
        let (id, attr) = read(inner)?;
        let (Type::String, Param::Fixed(Value::Str(target))) = self.typed.get(id)?.get(attr)?
        else {
            return None;
        };
        Some(target.clone())
    }
    pub(super) fn rig(&mut self, el: &JSXElement) -> (Vec<Spec>, Props) {
        let mut specs = vec![];
        let mut defaults = Props::default();
        let Some(a) = attr(el, "controls") else {
            return (specs, defaults);
        };
        let id = literal_id(el).unwrap_or_default();
        let mut ids = std::collections::HashSet::new();
        let Some(items) = expression(a).and_then(fields) else {
            self.error(
                "bad-controls",
                "write controls as a literal object of named controls",
                a.span,
                Some(&id),
                Some("controls"),
                None,
            );
            return (specs, defaults);
        };
        for (name, d) in items {
            let mut parse = || -> Option<(Spec, &Expression, Vec<String>)> {
                if name.starts_with(|c: char| c.is_ascii_digit())
                    || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                    || matches!(
                        name.as_str(),
                        "controls" | "id" | "constructor" | "__proto__" | "prototype"
                    )
                    || super::specs(Some(Kind::Null))
                        .iter()
                        .any(|s| s.name == name)
                {
                    return None;
                }
                let fields = fields(d)?;
                let get = |k: &str| fields.iter().find(|(key, _)| key == k).map(|(_, v)| *v);
                let mut options = vec![];
                let ty = match text(get("type")?)? {
                    "number" => Type::Number,
                    "boolean" => Type::Bool,
                    "color" => Type::Color,
                    "point2" | "point3" => Type::Points,
                    "element" => Type::String,
                    "choice" => {
                        let Expression::ArrayExpression(a) = get("options")? else {
                            return None;
                        };
                        for item in &a.elements {
                            options.push(text(item.as_expression()?)?.to_owned());
                        }
                        if options.is_empty() {
                            return None;
                        }
                        Type::String
                    }
                    _ => return None,
                };
                let key = match get("id") {
                    Some(x) => text(x)?,
                    None => &name,
                };
                if key.is_empty()
                    || !ids.insert(key.to_string())
                    || get("group").is_some_and(|x| text(x).is_none())
                {
                    return None;
                }
                let lo = get("min").and_then(number);
                let hi = get("max").and_then(number);
                if lo.is_some() != get("min").is_some()
                    || hi.is_some() != get("max").is_some()
                    || lo.zip(hi).is_some_and(|(a, b)| a > b)
                {
                    return None;
                }
                let range = if lo.is_some() || hi.is_some() {
                    Some((lo.unwrap_or(f64::MIN), hi.unwrap_or(f64::MAX)))
                } else {
                    None
                };
                let spec = p(
                    intern(&name),
                    ty,
                    !matches!(ty, Type::Points | Type::String),
                    range,
                );
                let default = get("default")?;
                if ty == Type::Points {
                    let count = if text(get("type")?)? == "point2" {
                        2
                    } else {
                        3
                    };
                    for x in [
                        Some(default),
                        match attr(el, &name) {
                            Some(a) => Some(expression(a)?),
                            None => None,
                        },
                    ]
                    .into_iter()
                    .flatten()
                    {
                        let Expression::ArrayExpression(a) = x else {
                            return None;
                        };
                        if a.elements.len() != count
                            || !a
                                .elements
                                .iter()
                                .all(|e| e.as_expression().and_then(number).is_some())
                        {
                            return None;
                        }
                    }
                } else if ty == Type::String {
                    let valid = |s: &str| {
                        if options.is_empty() {
                            !s.is_empty()
                        } else {
                            options.iter().any(|o| o == s)
                        }
                    };
                    if !valid(text(default)?) {
                        return None;
                    }
                    if let Some(a) = attr(el, &name) {
                        let v = match &a.value {
                            Some(JSXAttributeValue::StringLiteral(s)) => s.value.as_str(),
                            _ => text(expression(a)?),
                        };
                        if !valid(v?) {
                            return None;
                        }
                    }
                } else if !matches!(
                    (ty, default),
                    (Type::Bool, Expression::BooleanLiteral(_))
                        | (Type::Color, Expression::StringLiteral(_))
                ) && !(ty == Type::Number && number(default).is_some())
                {
                    return None;
                }
                Some((spec, default, options))
            };
            let Some((spec, default, _)) = parse() else {
                self.error("bad-controls",&format!("invalid control {name}: check name, unique id, type, default, bounds and choice options"),d.span(),Some(&id),Some("controls"),None);
                continue;
            };
            specs.push(spec);
            if spec.ty == Type::Points {
                if let Expression::ArrayExpression(a) =
                    attr(el, &name).and_then(expression).unwrap_or(default)
                {
                    for (axis, item) in ["x", "y", "z"].iter().zip(&a.elements) {
                        if let Some(n) = item.as_expression().and_then(number) {
                            defaults.insert(
                                intern(&format!("{name}.{axis}")),
                                Param::Fixed(Value::Num(n)),
                            );
                        }
                    }
                }
            } else {
                let before = self.out.editable.len();
                if let Some(value) = self.expr(default, &spec, &id, &format!("{id}/{name}")) {
                    defaults.insert(spec.name, value);
                }
                self.out.editable.truncate(before);
            }
        }
        (specs, defaults)
    }
}

impl Comp {
    // Use the compiled property on both sides. A delayed letter reads local t
    // while prop() still reads the input on the composition clock.
    fn control_track(
        &self,
        element: &str,
        attr: &str,
        baked: bool,
        remaining: &mut i64,
    ) -> Result<serde_json::Value, String> {
        let (id, inner) = element
            .split_once('/')
            .map_or((element, None), |(a, b)| (a, Some(b)));
        let refuse = |code: &str, message: String| refusal(code, element, attr, None, message);
        let missing = || {
            refuse(
                "bake/missing",
                format!("Cannot check {element}.{attr} on a drawn layer"),
            )
        };
        let layer = self.nodes.iter().find(|n| n.id == id).ok_or_else(missing)?;
        let node = match inner {
            Some(child) => find_node(&layer.children, child).ok_or_else(missing)?,
            None => layer,
        };
        let fixed = |key: &str, default: f64| match layer.prop(key) {
            Some(Param::Fixed(Value::Num(n))) => Ok(*n),
            None => Ok(default),
            _ => Err(refuse(
                "bake/window",
                format!("Cannot bake a changing {key}"),
            )),
        };
        let start = fixed("start", 0.)?;
        let end = shifted(fixed("duration", self.duration)?, start, self.fps).min(self.duration);
        if start < 0. || start >= end || !timed_kind(layer.kind) {
            return Err(refuse(
                "bake/window",
                format!("Choose a visible, untrimmed window for {element}"),
            ));
        }
        // First composition frame at or after each boundary, even at fractional rates.
        let boundary = |t| {
            let nearest = self.rate.nearest_frame(ticks(t));
            nearest + i64::from(self.time_of(nearest) < t)
        };
        let first = boundary(start);
        let past = boundary(end).min(self.frames());
        if past <= first {
            return Err(refuse(
                "bake/window",
                format!("{element} has no visible frame to bake"),
            ));
        }
        if past - first > *remaining {
            return Err(refuse(
                "bake/limit",
                "A bake takes at most 36000 samples in total".into(),
            ));
        }
        *remaining -= past - first;
        let param = node.prop(attr).ok_or_else(missing)?;
        if !baked {
            if !specs(Some(node.kind))
                .iter()
                .any(|s| s.name == attr && s.ty == Type::Number)
            {
                return Err(refuse(
                    "bake/not_number",
                    format!("{element}.{attr} is not a number"),
                ));
            }
            match param {
                Param::Expr(p) if independent(p) => {}
                Param::Expr(_) => {
                    return Err(refuse(
                        "bake/context",
                        format!(
                            "{element}.{attr} reads copies, units, parameters, layout or a live measure"
                        ),
                    ));
                }
                _ => {
                    return Err(refuse(
                        "bake/not_expression",
                        format!("{element}.{attr} is not an expression"),
                    ));
                }
            }
        }
        let mut values = Vec::with_capacity((past - first) as usize);
        for frame in first..past {
            let mut at = At {
                t: self.time_of(frame),
                fps: self.fps,
                ..At::default()
            };
            if inner.is_some() {
                at = layer.group_time(at);
            }
            let v = match param {
                Param::Expr(p) if !baked => p.run(at.t, 0.),
                Param::Keys(keys) if baked => {
                    // Generated holds and cubics only depend on the enclosing pair.
                    // Avoid scanning the rest of a dense track on every frame.
                    let next = keys.partition_point(|k| k.at <= at.t);
                    let span = &keys[next.saturating_sub(1)..(next + 1).min(keys.len())];
                    crate::eval::keys::sample(span, at.t)
                }
                Param::Fixed(Value::Num(v)) => *v,
                _ => return Err(missing()),
            };
            if !v.is_finite() {
                return Err(refusal(
                    "bake/unverified",
                    element,
                    attr,
                    Some(frame),
                    format!("Non-finite result for {element}.{attr} at frame {frame}"),
                ));
            }
            values.push(v);
        }
        let offset = shifted(self.time_of(first), -start, self.fps);
        Ok(
            serde_json::json!({"element":element, "attr":attr, "first":first, "offset":offset, "values":values}),
        )
    }
}

/// Why a bake is refused, as JSON the caller reads into a coded error: the English message stays for agents and logs.
fn refusal(code: &str, element: &str, attr: &str, frame: Option<i64>, message: String) -> String {
    serde_json::json!({"code":code, "element":element, "attr":attr, "frame":frame, "message":message}).to_string()
}

// Each frame of the expression is one number from time alone, so its samples are the whole motion.
fn independent(p: &Program) -> bool {
    !(p.uses_i
        || p.uses_u
        || p.uses_arg
        || p.reads_layout
        || !p.names.is_empty()
        || p.keys
            .iter()
            .any(|keys| keys.iter().any(|k| k.live.is_some())))
}

impl Output {
    fn control_comp(&self) -> Result<&Comp, String> {
        if let Some(d) = self
            .diagnostics
            .iter()
            .find(|d| d.severity == Severity::Error)
        {
            return Err(refusal("bake/compile", "", "", None, d.message.clone()));
        }
        self.comp.as_ref().ok_or_else(|| {
            refusal(
                "bake/compile",
                "",
                "",
                None,
                "Fix compilation errors before baking".into(),
            )
        })
    }

    /// Sample only independent numeric expressions driven by this one control.
    pub fn control_tracks(&self, source: &str) -> Result<serde_json::Value, String> {
        let comp = self.control_comp()?;
        let mut remaining = 36000;
        let mut tracks = vec![];
        for binding in &self.bindings {
            if !binding.sources.iter().any(|id| id == source) {
                continue;
            }
            if binding.sources.iter().any(|id| id != source) || !independent(&binding.program) {
                return Err(refusal(
                    "bake/inputs",
                    &binding.element,
                    binding.attr,
                    None,
                    "Bake one control at a time without other live dependencies".into(),
                ));
            }
            tracks.push(comp.control_track(
                &binding.element,
                binding.attr,
                false,
                &mut remaining,
            )?);
        }
        Ok(serde_json::json!({"fps":comp.fps, "tracks":tracks}))
    }

    /// Sample the named numeric expressions alone. Other attributes reading the same input stay live.
    pub fn expression_tracks(
        &self,
        targets: &[(String, String)],
    ) -> Result<serde_json::Value, String> {
        let comp = self.control_comp()?;
        let mut remaining = 36000;
        let tracks = targets
            .iter()
            .map(|(element, attr)| comp.control_track(element, attr, false, &mut remaining))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(serde_json::json!({"fps":comp.fps, "tracks":tracks}))
    }

    /// Check the printed keys at exactly the frames sampled for the preview.
    pub fn baked_tracks(
        &self,
        targets: &[(String, String)],
    ) -> Result<Vec<serde_json::Value>, String> {
        let comp = self.control_comp()?;
        let mut remaining = 36000;
        targets
            .iter()
            .map(|(element, attr)| comp.control_track(element, attr, true, &mut remaining))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn controls_link_typed_values_and_project_axes_on_one_clock() {
        let source = r##"export default (
            <Composition id="c" width={100} height={100} fps={2} duration={2}>
            <Null id="rig" controls={{
                "force": {"type":"number","default":1,"min":0,"max":20,"id":"strength"},
                enabled:{type:"boolean",default:true},
                ink:{type:"color",default:"#ff6600"},
                aim:{type:"point3",default:[10,20,30]},
                offset2:{type:"point2",default:[4,5]},
                word:{type:"choice",default:"hi",options:["hi","bye"]},
                selected:{type:"element",default:"box"}
            }} force={[{at:0,value:0},{at:1,value:10}]} aim={[1,2,3]} />
            <Rect id="box" w={t=>prop("rig","force")+prop("rig","aim.z")} h={t=>prop("rig","offset2.y")} fill={prop("rig","ink")} />
            <Text id="caption" text={prop("rig","word")} x={t=>prop(prop("rig","selected"),"w")} />
            </Composition>
        );"##;
        let out = compile(source);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let c = out.comp.unwrap();
        assert_eq!(c.value_at("box", "w", 0.5), Some(serde_json::json!(8.0)));
        assert_eq!(c.value_at("box", "h", 1.), Some(serde_json::json!(5.0)));
        assert_eq!(
            c.value_at("caption", "x", 1.),
            Some(serde_json::json!(13.0))
        );
        assert_eq!(
            c.value_at("caption", "text", 0.),
            Some(serde_json::json!("hi"))
        );
        assert_eq!(
            c.value_at("box", "fill", 1.),
            Some(serde_json::json!("#ff6600"))
        );
        for (before, after) in [
            ("[1,2,3]", "[1,2]"),
            ("default:true", "default:2"),
            ("default:true", "default:true,id:'strength'"),
            ("default:\"hi\"", "default:\"missing\""),
            ("prop(\"rig\",\"ink\")", "prop(\"rig\",\"enabled\")"),
            ("prop(\"rig\",\"force\")", "prop(\"rig\",\"aim.w\")"),
            ("id=\"rig\"", "id=\"rig\" start={1}"),
        ] {
            assert!(
                compile(&source.replace(before, after)).errors() > 0,
                "{after}"
            );
        }
    }
    #[test]
    fn an_expression_bakes_alone_on_its_own_frames() {
        let source = r##"export default (
            <Composition id="c" width={100} height={100} fps={30} duration={3}>
            <Null id="rig" controls={{h:{type:"number",default:160}}} />
            <Rect id="j" start={0.5} duration={2} w={10} fill="red"
              y={t => 540 - 160 * 4 * clamp(t - 0.2, 0, 1) * (1 - clamp(t - 0.2, 0, 1))}
              h={t => prop("rig","h") + t} x={t => t < 1 ? 0 : 50} />
            <Repeat id="row" count={2}><Rect id="dot" w={10} h={10} x={(t, i) => i * t} fill="red" /></Repeat>
            </Composition>
        );"##;
        let out = compile(source);
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let pair = |e: &str, a: &str| vec![(e.to_string(), a.to_string())];
        let got = out.expression_tracks(&pair("j", "y")).unwrap();
        let track = &got["tracks"][0];
        assert_eq!(track["first"], 15);
        let values = track["values"].as_array().unwrap();
        assert_eq!(values.len(), 60);
        // local 0.2 s is composition frame 21: the jump starts there and lands one second later
        assert_eq!(values[0], 540.);
        assert_eq!(values[21], 380.);
        assert_eq!(values[36], 540.);
        // a step from a condition, and a binding read alone
        let x = out.expression_tracks(&pair("j", "x")).unwrap();
        assert_eq!(x["tracks"][0]["values"][29], 0.);
        assert_eq!(x["tracks"][0]["values"][30], 50.);
        assert!(out.expression_tracks(&pair("j", "h")).is_ok());
        for (element, attr, why) in [
            ("j", "w", "not an expression"),
            ("j", "fill", "not a number"),
            ("row/dot", "x", "copies"),
        ] {
            let err = out.expression_tracks(&pair(element, attr)).unwrap_err();
            assert!(err.contains(why), "{element}.{attr}: {err}");
        }
    }
}
