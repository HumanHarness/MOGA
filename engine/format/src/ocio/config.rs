//! A colour configuration's YAML read into what MOGA uses (docs/decisions/colour.md#ocio): its colour spaces with
//! their transforms to and from a reference, roles, displays with their views, view transforms and looks. Read as
//! OpenColorIO reads profile versions 1 and 2.0 to 2.6; what MOGA cannot evaluate is still read, kept as an
//! unsupported transform with its tag, so the config can be inspected and the error says where it is.

use super::fixed::Curve;
use super::{Error, ErrorCode};
use saphyr::{LoadableYamlNode, Yaml};

/// A transform as the config writes it. `inverse` is its `direction: inverse`.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Transform {
    Matrix {
        m: [f64; 16],
        offset: [f64; 4],
        inverse: bool,
    },
    Exponent {
        value: [f64; 4],
        negative: String,
        inverse: bool,
    },
    ExponentWithLinear {
        gamma: [f64; 4],
        offset: [f64; 4],
        negative: String,
        inverse: bool,
    },
    Log {
        base: f64,
        inverse: bool,
    },
    LogAffine {
        base: f64,
        log_slope: [f64; 3],
        log_offset: [f64; 3],
        lin_slope: [f64; 3],
        lin_offset: [f64; 3],
        inverse: bool,
    },
    LogCamera {
        base: f64,
        log_slope: [f64; 3],
        log_offset: [f64; 3],
        lin_slope: [f64; 3],
        lin_offset: [f64; 3],
        lin_break: [f64; 3],
        linear_slope: Option<[f64; 3]>,
        inverse: bool,
    },
    Cdl {
        slope: [f64; 3],
        offset: [f64; 3],
        power: [f64; 3],
        saturation: f64,
        clamp: bool,
        inverse: bool,
    },
    Range {
        min: Option<(f64, f64)>,
        max: Option<(f64, f64)>,
        clamp: bool,
        inverse: bool,
    },
    File {
        src: String,
        interpolation: String,
        inverse: bool,
    },
    Group {
        children: Vec<Transform>,
        inverse: bool,
    },
    ColorSpace {
        src: String,
        dst: String,
        inverse: bool,
        data_bypass: bool,
    },
    /// `BuiltinTransform`: one of OpenColorIO's built-in transforms, by its style ([`super::builtin`]).
    Builtin {
        style: String,
        inverse: bool,
    },
    /// A curve or fixed function a built-in transform is made of; never read from a config.
    Fixed {
        function: Fixed,
        inverse: bool,
    },
    /// A transform MOGA reads but does not evaluate (its tag, and why when it is a known one used in a way MOGA
    /// does not support).
    Unsupported {
        tag: String,
        why: String,
    },
}

/// A curve or fixed function of a built-in transform ([`super::fixed`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Fixed {
    Curve(Curve),
    /// `FIXED_FUNCTION_ACES_GAMUT_COMP_13` with OpenColorIO's parameters
    GamutComp13([f64; 7]),
    /// `FIXED_FUNCTION_REC2100_SURROUND` with its gamma
    Surround(f64),
    /// `FIXED_FUNCTION_ACES_OUTPUT_TRANSFORM_20`: the peak luminance, then the limiting primaries' chromaticities
    Aces2Output([f64; 9]),
}

/// Where a colour space's reference is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Reference {
    Scene,
    Display,
}

#[derive(Clone, Debug)]
pub(crate) struct Space {
    pub name: String,
    pub aliases: Vec<String>,
    pub family: String,
    pub encoding: String,
    pub description: String,
    pub categories: Vec<String>,
    pub is_data: bool,
    pub reference: Reference,
    /// to the reference (`to_scene_reference`, `to_display_reference`, version 1's `to_reference`)
    pub to_ref: Option<Transform>,
    /// from the reference
    pub from_ref: Option<Transform>,
}

#[derive(Clone, Debug)]
pub(crate) struct View {
    pub name: String,
    pub colour_space: Option<String>,
    pub view_transform: Option<String>,
    pub looks: String,
}

#[derive(Clone, Debug)]
pub(crate) struct ViewTransform {
    pub name: String,
    pub description: String,
    pub reference: Reference,
    /// scene (or display) reference to display reference
    pub from_ref: Option<Transform>,
    pub to_ref: Option<Transform>,
}

#[derive(Clone, Debug)]
pub(crate) struct Look {
    pub name: String,
    pub process_space: String,
    pub transform: Option<Transform>,
    pub inverse_transform: Option<Transform>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Parsed {
    pub version: (u32, u32),
    pub name: String,
    pub description: String,
    pub environment: Vec<(String, String)>,
    pub search_path: Vec<String>,
    pub roles: Vec<(String, String)>,
    pub spaces: Vec<Space>,
    pub displays: Vec<(String, Vec<View>)>,
    pub active_displays: Vec<String>,
    pub active_views: Vec<String>,
    pub inactive_spaces: Vec<String>,
    pub view_transforms: Vec<ViewTransform>,
    pub default_view_transform: Option<String>,
    pub looks: Vec<Look>,
    /// Parts of the config MOGA reads past without using them (named transforms, viewing rules…).
    pub ignored: Vec<String>,
}

fn parse_error(why: String) -> Error {
    Error::new(ErrorCode::Parse, why)
}

/// A scalar as text, whatever YAML made of it (a name written `1.0` is still a name).
fn text(y: &Yaml) -> Option<String> {
    match y {
        Yaml::Tagged(_, inner) => text(inner),
        _ => {
            if let Some(s) = y.as_str() {
                Some(s.to_string())
            } else if let Some(i) = y.as_integer() {
                Some(i.to_string())
            } else if let Some(f) = y.as_floating_point() {
                Some(f.to_string())
            } else {
                y.as_bool().map(|b| b.to_string())
            }
        }
    }
}

fn number(y: &Yaml) -> Option<f64> {
    y.as_floating_point()
        .or_else(|| y.as_integer().map(|i| i as f64))
        .or_else(|| y.as_str().and_then(|s| s.trim().parse().ok()))
}

fn get<'a, 'b>(map: &'a Yaml<'b>, key: &str) -> Option<&'a Yaml<'b>> {
    map.as_mapping_get(key)
}

fn get_text(map: &Yaml, key: &str) -> Option<String> {
    get(map, key).and_then(text)
}

fn list_text(y: Option<&Yaml>) -> Vec<String> {
    match y {
        Some(y) if y.is_sequence() => y.as_sequence().unwrap().iter().filter_map(text).collect(),
        // a comma-separated string, as version 1 and some writers give active_displays
        Some(y) => text(y)
            .map(|s| {
                s.split(',')
                    .map(|p| p.trim().to_string())
                    .filter(|p| !p.is_empty())
                    .collect()
            })
            .unwrap_or_default(),
        None => vec![],
    }
}

/// A list of `n` numbers, or one number for every entry (`value: 2.2`); `alpha` fills a fourth when three are given.
fn numbers<const N: usize>(
    y: Option<&Yaml>,
    what: &str,
    default: [f64; N],
) -> Result<[f64; N], Error> {
    let Some(y) = y else { return Ok(default) };
    if let Some(v) = number(y) {
        let mut out = [v; N];
        if N == 4 {
            out[3] = default[3];
        }
        return Ok(out);
    }
    let seq = y
        .as_sequence()
        .ok_or_else(|| parse_error(format!("{what} must be a number or a list of numbers")))?;
    let v: Vec<f64> = seq
        .iter()
        .map(|e| {
            number(e)
                .ok_or_else(|| parse_error(format!("{what} holds something that is not a number")))
        })
        .collect::<Result<_, _>>()?;
    if v.len() == N {
        return Ok(std::array::from_fn(|i| v[i]));
    }
    if N == 4 && v.len() == 3 {
        return Ok(std::array::from_fn(
            |i| if i < 3 { v[i] } else { default[i] },
        ));
    }
    Err(parse_error(format!(
        "{what} needs {N} numbers, not {}",
        v.len()
    )))
}

fn inverse(map: &Yaml) -> Result<bool, Error> {
    match get_text(map, "direction").as_deref() {
        None | Some("forward") => Ok(false),
        Some("inverse") => Ok(true),
        Some(d) => Err(parse_error(format!(
            "direction {d:?} is neither forward nor inverse"
        ))),
    }
}

fn tag_of(y: &Yaml) -> Option<String> {
    match y {
        Yaml::Tagged(tag, _) => Some(
            tag.suffix
                .trim_start_matches('<')
                .trim_end_matches('>')
                .to_string(),
        ),
        _ => None,
    }
}

/// One transform node: a tagged mapping, or a list (a group).
pub(crate) fn transform(y: &Yaml) -> Result<Transform, Error> {
    if let Some(seq) = y.as_sequence() {
        return Ok(Transform::Group {
            children: seq.iter().map(transform).collect::<Result<_, _>>()?,
            inverse: false,
        });
    }
    let Yaml::Tagged(_, body) = y else {
        return Err(parse_error(
            "a transform must be tagged with its kind, as !<MatrixTransform> {…}".into(),
        ));
    };
    let tag = tag_of(y).unwrap_or_default();
    let m: &Yaml = body;
    let unsupported = |why: &str| {
        Ok(Transform::Unsupported {
            tag: tag.clone(),
            why: why.to_string(),
        })
    };
    let what = |k: &str| format!("{tag} {k}");
    Ok(match tag.as_str() {
        "MatrixTransform" => {
            let mut identity = [0.0; 16];
            for i in 0..4 {
                identity[i * 5] = 1.0;
            }
            Transform::Matrix {
                m: numbers(get(m, "matrix"), &what("matrix"), identity)?,
                offset: numbers(get(m, "offset"), &what("offset"), [0.0; 4])?,
                inverse: inverse(m)?,
            }
        }
        "ExponentTransform" => Transform::Exponent {
            value: numbers(get(m, "value"), &what("value"), [1.0; 4])?,
            negative: get_text(m, "style").unwrap_or_else(|| "clamp".into()),
            inverse: inverse(m)?,
        },
        "ExponentWithLinearTransform" => Transform::ExponentWithLinear {
            gamma: numbers(get(m, "gamma"), &what("gamma"), [1.0; 4])?,
            offset: numbers(get(m, "offset"), &what("offset"), [0.0; 4])?,
            negative: get_text(m, "style").unwrap_or_else(|| "linear".into()),
            inverse: inverse(m)?,
        },
        "LogTransform" => Transform::Log {
            base: get(m, "base").and_then(number).unwrap_or(2.0),
            inverse: inverse(m)?,
        },
        "LogAffineTransform" | "LogCameraTransform" => {
            let base = get(m, "base").and_then(number).unwrap_or(2.0);
            let log_slope = numbers(get(m, "log_side_slope"), &what("log_side_slope"), [1.0; 3])?;
            let log_offset = numbers(
                get(m, "log_side_offset"),
                &what("log_side_offset"),
                [0.0; 3],
            )?;
            let lin_slope = numbers(get(m, "lin_side_slope"), &what("lin_side_slope"), [1.0; 3])?;
            let lin_offset = numbers(
                get(m, "lin_side_offset"),
                &what("lin_side_offset"),
                [0.0; 3],
            )?;
            if tag == "LogAffineTransform" {
                Transform::LogAffine {
                    base,
                    log_slope,
                    log_offset,
                    lin_slope,
                    lin_offset,
                    inverse: inverse(m)?,
                }
            } else {
                let Some(lb) = get(m, "lin_side_break") else {
                    return Err(parse_error(
                        "LogCameraTransform needs lin_side_break".into(),
                    ));
                };
                Transform::LogCamera {
                    base,
                    log_slope,
                    log_offset,
                    lin_slope,
                    lin_offset,
                    lin_break: numbers(Some(lb), &what("lin_side_break"), [0.0; 3])?,
                    linear_slope: get(m, "linear_slope")
                        .map(|s| numbers(Some(s), &what("linear_slope"), [0.0; 3]))
                        .transpose()?,
                    inverse: inverse(m)?,
                }
            }
        }
        "CDLTransform" => {
            if get(m, "src").is_some() || get(m, "ccc_id").is_some() {
                return unsupported(
                    "reads its values from a file, which MOGA does not: write slope, offset, power and sat",
                );
            }
            // OpenColorIO 2 defaults a CDLTransform to noclamp (`CDL_TRANSFORM_DEFAULT`); asc clamps to 0–1
            let style = get_text(m, "style")
                .unwrap_or_else(|| "noclamp".into())
                .to_ascii_lowercase();
            if style != "asc" && style != "noclamp" {
                return unsupported(&format!(
                    "has style {style}, where MOGA knows asc and noclamp"
                ));
            }
            Transform::Cdl {
                slope: numbers(get(m, "slope"), &what("slope"), [1.0; 3])?,
                offset: numbers(get(m, "offset"), &what("offset"), [0.0; 3])?,
                power: numbers(get(m, "power"), &what("power"), [1.0; 3])?,
                saturation: get(m, "sat")
                    .or_else(|| get(m, "saturation"))
                    .and_then(number)
                    .unwrap_or(1.0),
                clamp: style == "asc",
                inverse: inverse(m)?,
            }
        }
        "RangeTransform" => {
            let pair = |i: &str, o: &str| -> Result<Option<(f64, f64)>, Error> {
                match (get(m, i).and_then(number), get(m, o).and_then(number)) {
                    (Some(a), Some(b)) => Ok(Some((a, b))),
                    (None, None) => Ok(None),
                    _ => Err(parse_error(format!(
                        "RangeTransform needs both {i} and {o}, or neither"
                    ))),
                }
            };
            let style = get_text(m, "style")
                .unwrap_or_else(|| "Clamp".into())
                .to_ascii_lowercase();
            Transform::Range {
                min: pair("min_in_value", "min_out_value")?,
                max: pair("max_in_value", "max_out_value")?,
                clamp: style != "noclamp",
                inverse: inverse(m)?,
            }
        }
        "FileTransform" => {
            if get(m, "cccid").is_some() {
                return unsupported("picks a correction by cccid, which MOGA does not read");
            }
            Transform::File {
                src: get_text(m, "src")
                    .ok_or_else(|| parse_error("FileTransform needs src".into()))?,
                interpolation: get_text(m, "interpolation")
                    .unwrap_or_else(|| "default".into())
                    .to_ascii_lowercase(),
                inverse: inverse(m)?,
            }
        }
        "GroupTransform" => {
            let children = match get(m, "children") {
                Some(c) => c
                    .as_sequence()
                    .ok_or_else(|| parse_error("GroupTransform children must be a list".into()))?
                    .iter()
                    .map(transform)
                    .collect::<Result<_, _>>()?,
                None => vec![],
            };
            Transform::Group {
                children,
                inverse: inverse(m)?,
            }
        }
        "ColorSpaceTransform" => Transform::ColorSpace {
            src: get_text(m, "src")
                .ok_or_else(|| parse_error("ColorSpaceTransform needs src".into()))?,
            dst: get_text(m, "dst")
                .ok_or_else(|| parse_error("ColorSpaceTransform needs dst".into()))?,
            inverse: inverse(m)?,
            data_bypass: get(m, "data_bypass")
                .and_then(|b| b.as_bool())
                .unwrap_or(true),
        },
        "BuiltinTransform" => {
            let style = get_text(m, "style")
                .ok_or_else(|| parse_error("BuiltinTransform needs style".into()))?;
            if super::builtin::transforms(&style).is_none() {
                return unsupported(&format!(
                    "has style {style:?}, which is not among the built-in transforms MOGA has"
                ));
            }
            Transform::Builtin {
                style,
                inverse: inverse(m)?,
            }
        }
        "" => return Err(parse_error("a transform has an empty tag".into())),
        _ => return unsupported("is not among the transforms MOGA evaluates"),
    })
}

fn space(y: &Yaml, reference: Reference, version: u32) -> Result<Space, Error> {
    if tag_of(y).as_deref() != Some("ColorSpace") {
        return Err(parse_error(
            "each colour space must be tagged !<ColorSpace>".into(),
        ));
    }
    let Yaml::Tagged(_, m) = y else {
        unreachable!()
    };
    let name =
        get_text(m, "name").ok_or_else(|| parse_error("a colour space has no name".into()))?;
    let at = |e: Error| e.in_space(&name);
    let side = |key: &str| get(m, key).map(transform).transpose().map_err(at);
    let (to_ref, from_ref) = match (reference, version) {
        (_, 1) => (side("to_reference")?, side("from_reference")?),
        (Reference::Scene, _) => (
            side("to_scene_reference")?.or(side("to_reference")?),
            side("from_scene_reference")?.or(side("from_reference")?),
        ),
        (Reference::Display, _) => (
            side("to_display_reference")?,
            side("from_display_reference")?,
        ),
    };
    Ok(Space {
        aliases: list_text(get(m, "aliases")),
        family: get_text(m, "family").unwrap_or_default(),
        encoding: get_text(m, "encoding").unwrap_or_default(),
        description: get_text(m, "description")
            .unwrap_or_default()
            .trim()
            .to_string(),
        categories: list_text(get(m, "categories")),
        is_data: get(m, "isdata").and_then(|b| b.as_bool()).unwrap_or(false),
        reference,
        to_ref,
        from_ref,
        name,
    })
}

fn view(y: &Yaml) -> Result<View, Error> {
    let m: &Yaml = match y {
        Yaml::Tagged(_, m) => m,
        m => m,
    };
    let name = get_text(m, "name").ok_or_else(|| parse_error("a view has no name".into()))?;
    Ok(View {
        colour_space: get_text(m, "colorspace").or_else(|| get_text(m, "display_colorspace")),
        view_transform: get_text(m, "view_transform"),
        looks: get_text(m, "looks")
            .or_else(|| get_text(m, "look"))
            .unwrap_or_default(),
        name,
    })
}

/// A config's text read. Fails only on what makes it no config at all: YAML that does not parse, a profile version
/// MOGA does not read, or a node in the wrong shape.
pub(crate) fn parse(source: &str) -> Result<Parsed, Error> {
    let docs = Yaml::load_from_str(source)
        .map_err(|e| parse_error(format!("the config is not YAML: {e}")))?;
    let Some(root) = docs.first().filter(|d| d.is_mapping()) else {
        return Err(parse_error("the config is empty or not a mapping".into()));
    };
    let version_text = get_text(root, "ocio_profile_version").ok_or_else(|| {
        Error::new(
            ErrorCode::Version,
            "the config does not say its ocio_profile_version".into(),
        )
    })?;
    let mut parts = version_text.split('.');
    let major: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let minor: u32 = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    if !(major == 1 || (major == 2 && minor <= 6)) {
        return Err(Error::new(
            ErrorCode::Version,
            format!("ocio_profile_version {version_text}: MOGA reads versions 1 and 2.0 to 2.6"),
        ));
    }
    let mut p = Parsed {
        version: (major, minor),
        ..Parsed::default()
    };
    p.name = get_text(root, "name").unwrap_or_default();
    p.description = get_text(root, "description")
        .unwrap_or_default()
        .trim()
        .to_string();
    if let Some(env) = get(root, "environment").and_then(|e| e.as_mapping()) {
        for (k, v) in env {
            if let Some(k) = text(k) {
                p.environment.push((k, text(v).unwrap_or_default()));
            }
        }
    }
    p.search_path = match get(root, "search_path") {
        Some(s) if s.is_sequence() => list_text(Some(s)),
        Some(s) => text(s)
            .map(|t| {
                t.split(':')
                    .filter(|x| !x.is_empty())
                    .map(String::from)
                    .collect()
            })
            .unwrap_or_default(),
        None => vec![],
    };
    if let Some(roles) = get(root, "roles").and_then(|r| r.as_mapping()) {
        for (k, v) in roles {
            if let (Some(k), Some(v)) = (text(k), text(v)) {
                p.roles.push((k, v));
            }
        }
    }
    for (key, reference) in [
        ("colorspaces", Reference::Scene),
        ("display_colorspaces", Reference::Display),
    ] {
        if let Some(list) = get(root, key) {
            let seq = list
                .as_sequence()
                .ok_or_else(|| parse_error(format!("{key} must be a list")))?;
            for s in seq {
                p.spaces.push(space(s, reference, major)?);
            }
        }
    }
    let shared: Vec<View> = match get(root, "shared_views").and_then(|s| s.as_sequence()) {
        Some(s) => s.iter().map(view).collect::<Result<_, _>>()?,
        None => vec![],
    };
    if let Some(displays) = get(root, "displays").and_then(|d| d.as_mapping()) {
        for (k, v) in displays {
            let Some(name) = text(k) else { continue };
            let mut views = vec![];
            for entry in v.as_sequence().map(|s| s.as_slice()).unwrap_or_default() {
                // `!<Views> [a, b]` names shared views
                if tag_of(entry).as_deref() == Some("Views") {
                    let Yaml::Tagged(_, names) = entry else {
                        unreachable!()
                    };
                    for n in list_text(Some(names)) {
                        let Some(v) = shared.iter().find(|s| s.name == n) else {
                            return Err(parse_error(format!(
                                "display {name} names shared view {n}, which the config lacks"
                            )));
                        };
                        views.push(v.clone());
                    }
                } else {
                    views.push(view(entry)?);
                }
            }
            p.displays.push((name, views));
        }
    }
    p.active_displays = list_text(get(root, "active_displays"));
    p.active_views = list_text(get(root, "active_views"));
    p.inactive_spaces = list_text(get(root, "inactive_colorspaces"));
    p.default_view_transform = get_text(root, "default_view_transform");
    if let Some(vts) = get(root, "view_transforms").and_then(|v| v.as_sequence()) {
        for y in vts {
            let Yaml::Tagged(_, m) = y else {
                return Err(parse_error(
                    "each view transform must be tagged !<ViewTransform>".into(),
                ));
            };
            let name = get_text(m, "name")
                .ok_or_else(|| parse_error("a view transform has no name".into()))?;
            let side = |k: &str| get(m, k).map(transform).transpose();
            let (reference, from_ref, to_ref) =
                match (side("from_scene_reference")?, side("to_scene_reference")?) {
                    (None, None) => (
                        Reference::Display,
                        side("from_display_reference")?,
                        side("to_display_reference")?,
                    ),
                    (f, t) => (Reference::Scene, f, t),
                };
            p.view_transforms.push(ViewTransform {
                description: get_text(m, "description")
                    .unwrap_or_default()
                    .trim()
                    .to_string(),
                name,
                reference,
                from_ref,
                to_ref,
            });
        }
    }
    if let Some(looks) = get(root, "looks").and_then(|l| l.as_sequence()) {
        for l in looks {
            let Yaml::Tagged(_, m) = l else {
                return Err(parse_error("each look must be tagged !<Look>".into()));
            };
            let name =
                get_text(m, "name").ok_or_else(|| parse_error("a look has no name".into()))?;
            p.looks.push(Look {
                process_space: get_text(m, "process_space").unwrap_or_default(),
                transform: get(m, "transform").map(transform).transpose()?,
                inverse_transform: get(m, "inverse_transform").map(transform).transpose()?,
                name,
            });
        }
    }
    for key in ["named_transforms", "viewing_rules", "virtual_display"] {
        if get(root, key).is_some() {
            p.ignored.push(key.to_string());
        }
    }
    Ok(p)
}
