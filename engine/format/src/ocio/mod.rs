//! OpenColorIO colour configurations in MOGA (docs/decisions/colour.md#ocio): a config read from a portable
//! [`Bundle`] (its text and the files it names, nothing else), checked, inspected and evaluated between two named
//! colour spaces on the CPU in single precision, as OpenColorIO's CPU processor evaluates the same transforms.
//!
//! The bundle is the whole world a config sees: a file it names is looked up in the bundle along its search path,
//! never on the machine, an environment variable is only one the config itself defines, and a path that leaves
//! the bundle, a missing file or a broken LUT fails the load with an error that says what and where. A transform
//! MOGA does not evaluate does not fail the load: the spaces that need it are reported unusable, and converting
//! through one says why.
//!
//! Everything a conversion depends on is in its [`Processor::fingerprint`]: the config's bytes, every file it
//! uses, and the two spaces, so a cache keyed by it never serves a frame from a LUT that has since changed.

mod aces2;
mod builtin;
mod config;
mod fixed;
mod input;
mod luts;
mod ops;
mod view;
mod working;

pub use config::Reference;
use config::{Parsed, Space, Transform};
pub use input::Input;
use ops::{Negative, Op};
use std::collections::{BTreeMap, BTreeSet};
pub use view::{Output, ViewChoice};
pub use working::Working;

/// What went wrong, with a stable code the TypeScript side words for people (`core/error-code.ts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
pub enum ErrorCode {
    /// The config is not YAML, or a part of it is in the wrong shape.
    #[serde(rename = "ocio/parse")]
    Parse,
    /// An `ocio_profile_version` MOGA does not read.
    #[serde(rename = "ocio/version")]
    Version,
    /// A file the config names is not in the bundle.
    #[serde(rename = "ocio/missing-file")]
    MissingFile,
    /// A path that is absolute or climbs out of the bundle.
    #[serde(rename = "ocio/path-escape")]
    PathEscape,
    /// A `$VARIABLE` the config does not define itself.
    #[serde(rename = "ocio/environment")]
    Environment,
    /// A transform or file kind MOGA does not evaluate.
    #[serde(rename = "ocio/unsupported")]
    Unsupported,
    /// A colour space, role or alias the config does not have.
    #[serde(rename = "ocio/unknown-space")]
    UnknownSpace,
    /// A LUT file that does not read.
    #[serde(rename = "ocio/lut")]
    Lut,
    /// Colour spaces that name each other in a loop.
    #[serde(rename = "ocio/cycle")]
    Cycle,
    /// The config has no `aces_interchange` role naming a scene space, so nothing ties it to the engine's colours.
    #[serde(rename = "ocio/no-anchor")]
    NoAnchor,
    /// A space that cannot be a project's working space: data, display-referred or not linear light.
    #[serde(rename = "ocio/not-working")]
    NotWorking,
    /// A space a picture or a video cannot be read from: a data space.
    #[serde(rename = "ocio/not-input")]
    NotInput,
    /// A display, view, view transform or look the config does not have, or a view that does not end in a display
    /// colour space.
    #[serde(rename = "ocio/unknown-view")]
    UnknownView,
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct Error {
    pub code: ErrorCode,
    pub message: String,
    /// the file in the bundle it is about
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// the colour space it is about
    #[serde(skip_serializing_if = "Option::is_none")]
    pub space: Option<String>,
}

impl Error {
    pub(crate) fn new(code: ErrorCode, message: String) -> Self {
        Error {
            code,
            message,
            path: None,
            space: None,
        }
    }
    pub(crate) fn at_path(mut self, path: &str) -> Self {
        self.path.get_or_insert_with(|| path.to_string());
        self
    }
    pub(crate) fn in_space(mut self, space: &str) -> Self {
        if self.space.is_none() {
            self.message = format!("colour space {space:?}: {}", self.message);
            self.space = Some(space.to_string());
        }
        self
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for Error {}

/// A config with the files it may name, by their paths from the config's own folder (`/`-separated). Built from a
/// folder by the caller: [`wants`] lists the paths worth reading, so a config beside a large folder costs nothing.
#[derive(Clone, Debug, Default)]
pub struct Bundle {
    pub config: String,
    pub files: BTreeMap<String, Vec<u8>>,
}

impl Bundle {
    /// A config file and the files it names, read from its folder: only the paths [`wants`] lists, and none whose
    /// real place (links followed) is outside the folder.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn read(config_file: &std::path::Path) -> Result<Bundle, Error> {
        let io = |p: &std::path::Path, e: std::io::Error| {
            Error::new(
                ErrorCode::MissingFile,
                format!("{} cannot be read: {e}", p.display()),
            )
        };
        let config = std::fs::read_to_string(config_file).map_err(|e| io(config_file, e))?;
        let dir = config_file.parent().unwrap_or(std::path::Path::new("."));
        let root = dir.canonicalize().map_err(|e| io(dir, e))?;
        let mut files = BTreeMap::new();
        for rel in wants(&config)? {
            let Ok(real) = dir.join(&rel).canonicalize() else {
                continue;
            };
            if !real.starts_with(&root) {
                return Err(Error::new(
                    ErrorCode::PathEscape,
                    format!(
                        "{rel:?} links to {}, outside the config's folder",
                        real.display()
                    ),
                )
                .at_path(&rel));
            }
            if real.is_file() {
                files.insert(rel, std::fs::read(&real).map_err(|e| io(&real, e))?);
            }
        }
        Ok(Bundle { config, files })
    }
}

/// How a pixel's colour relates to its alpha.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Alpha {
    /// Colour is independent of alpha: converted as it is, alpha kept.
    Straight,
    /// Colour is multiplied by alpha: divided by it, converted and multiplied again; where alpha is 0 the colour
    /// is kept as it is, as nothing can be divided out of it.
    Premultiplied,
}

/// The version of the evaluation itself, in every fingerprint: raising it when an op's arithmetic changes lets go
/// of everything cached from the old arithmetic.
const EVALUATION: &str = "moga-ocio-cpu 1";

/// `$NAME`, `${NAME}` and `%NAME%` replaced from the config's own `environment`; never from the process.
fn expand(text: &str, env: &[(String, String)]) -> Result<String, Error> {
    let mut out = String::with_capacity(text.len());
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    let lookup = |name: &str| -> Result<String, Error> {
        env.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone()).ok_or_else(|| {
            Error::new(
                ErrorCode::Environment,
                format!(
                    "{text:?} uses ${name}, which the config does not define: MOGA never reads environment variables, \
                     so give it a value under environment: in the config"
                ),
            )
        })
    };
    while i < chars.len() {
        let c = chars[i];
        if c == '$' && chars.get(i + 1) == Some(&'{') {
            let end = chars[i + 2..]
                .iter()
                .position(|&c| c == '}')
                .ok_or_else(|| {
                    Error::new(
                        ErrorCode::Parse,
                        format!("{text:?} opens ${{ without closing it"),
                    )
                })?;
            out.push_str(&lookup(
                &chars[i + 2..i + 2 + end].iter().collect::<String>(),
            )?);
            i += end + 3;
        } else if c == '$'
            && chars
                .get(i + 1)
                .is_some_and(|c| c.is_ascii_alphanumeric() || *c == '_')
        {
            let len = chars[i + 1..]
                .iter()
                .take_while(|c| c.is_ascii_alphanumeric() || **c == '_')
                .count();
            out.push_str(&lookup(
                &chars[i + 1..i + 1 + len].iter().collect::<String>(),
            )?);
            i += len + 1;
        } else if c == '%'
            && let Some(end) = chars[i + 1..].iter().position(|&c| c == '%')
        {
            let name: String = chars[i + 1..i + 1 + end].iter().collect();
            if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                out.push_str(&lookup(&name)?);
                i += end + 2;
            } else {
                out.push(c);
                i += 1;
            }
        } else {
            out.push(c);
            i += 1;
        }
    }
    Ok(out)
}

/// A path in the bundle: `/`-separated, without `.` or `..`. Refuses absolute paths, URLs and any that climbs out.
fn bundle_path(path: &str) -> Result<String, Error> {
    let escape = |why: &str| {
        Err(Error::new(
            ErrorCode::PathEscape,
            format!("{path:?} {why}: a config may only name files in its own folder and below, so it travels whole"),
        )
        .at_path(path))
    };
    let p = path.replace('\\', "/");
    let drive = p.len() > 1 && p.as_bytes()[1] == b':' && p.as_bytes()[0].is_ascii_alphabetic();
    if p.starts_with('/') || drive {
        return escape("is absolute");
    }
    if p.contains("://") {
        return escape("is a URL");
    }
    let mut parts: Vec<&str> = vec![];
    for part in p.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                if parts.pop().is_none() {
                    return escape("leaves the config's folder");
                }
            }
            _ => parts.push(part),
        }
    }
    if parts.is_empty() {
        return escape("names no file");
    }
    Ok(parts.join("/"))
}

/// Every FileTransform in a transform, with the space or view it belongs to.
fn file_sources<'a>(t: &'a Transform, out: &mut Vec<&'a str>) {
    match t {
        Transform::File { src, .. } => out.push(src),
        Transform::Group { children, .. } => children.iter().for_each(|c| file_sources(c, out)),
        _ => {}
    }
}

fn all_sources(p: &Parsed) -> Vec<&str> {
    let mut out = vec![];
    let sides = p
        .spaces
        .iter()
        .flat_map(|s| [&s.to_ref, &s.from_ref])
        .chain(
            p.view_transforms
                .iter()
                .flat_map(|v| [&v.to_ref, &v.from_ref]),
        )
        .chain(
            p.looks
                .iter()
                .flat_map(|l| [&l.transform, &l.inverse_transform]),
        );
    for t in sides.flatten() {
        file_sources(t, &mut out);
    }
    out
}

/// Where a file the config names may be, in the order OpenColorIO looks: under each search path entry in turn
/// (the config's folder when it has none).
fn candidates(p: &Parsed, src: &str) -> Result<Vec<String>, Error> {
    let src = expand(src, &p.environment)?;
    // An absolute or escaping name fails whatever the search path says.
    bundle_path(&src)?;
    let dirs = if p.search_path.is_empty() {
        vec![".".to_string()]
    } else {
        p.search_path.clone()
    };
    let mut out = vec![];
    for dir in dirs {
        let dir = expand(&dir, &p.environment)?;
        let joined = if dir == "." {
            src.clone()
        } else {
            format!("{dir}/{src}")
        };
        let path = bundle_path(&joined)?;
        if !out.contains(&path) {
            out.push(path);
        }
    }
    Ok(out)
}

/// The paths in the config's folder that a [`Bundle`] of it should carry, if they exist: every place each file it
/// names may be. Fails as [`Config::load`] would on what is wrong before any file is read.
pub fn wants(config: &str) -> Result<Vec<String>, Error> {
    let p = config::parse(config)?;
    let mut out = BTreeSet::new();
    for src in all_sources(&p) {
        out.extend(candidates(&p, src)?);
    }
    Ok(out.into_iter().collect())
}

/// A LUT file as the config uses it.
#[derive(Debug)]
enum LutFile {
    Read(Vec<luts::Step>),
    /// A kind MOGA does not read; the spaces that use it are unusable.
    Unsupported(Error),
}

/// A loaded colour configuration.
#[derive(Debug)]
pub struct Config {
    parsed: Parsed,
    /// each name a FileTransform gives, as written, to where it is in the bundle
    sources: BTreeMap<String, String>,
    /// each used file, by its path in the bundle
    files: BTreeMap<String, (usize, LutFile)>,
    fingerprint: String,
}

/// A conversion from one colour space to another, ready to run.
#[derive(Clone, Debug)]
pub struct Processor {
    ops: Vec<Op>,
    fingerprint: String,
    /// the spaces' own names, with any role or alias resolved
    pub from: String,
    pub to: String,
}

fn hash_hex(parts: &[&[u8]]) -> String {
    let mut h = xxhash_rust::xxh3::Xxh3::new();
    for p in parts {
        h.update(&(p.len() as u64).to_le_bytes());
        h.update(p);
    }
    format!("{:032x}", h.digest128())
}

impl Config {
    /// A bundle read and checked: the config parses, every file it names is in the bundle (found along its search
    /// path, inside the bundle) and every LUT of a kind MOGA reads reads.
    pub fn load(bundle: &Bundle) -> Result<Config, Error> {
        let parsed = config::parse(&bundle.config)?;
        let mut sources = BTreeMap::new();
        let mut files = BTreeMap::new();
        for src in all_sources(&parsed) {
            if sources.contains_key(src) {
                continue;
            }
            let tried = candidates(&parsed, src)?;
            let Some(path) = tried.iter().find(|c| bundle.files.contains_key(*c)) else {
                return Err(Error::new(
                    ErrorCode::MissingFile,
                    format!(
                        "the config names {src:?}, and the bundle has none of {}",
                        tried.join(", ")
                    ),
                )
                .at_path(&tried[0]));
            };
            if !files.contains_key(path) {
                let bytes = &bundle.files[path];
                let lut = match luts::read(path, bytes) {
                    Ok(steps) => LutFile::Read(steps),
                    Err(e) if e.code == ErrorCode::Unsupported => LutFile::Unsupported(e),
                    Err(e) => return Err(e),
                };
                files.insert(path.clone(), (bytes.len(), lut));
            }
            sources.insert(src.to_string(), path.clone());
        }
        let mut parts: Vec<&[u8]> = vec![EVALUATION.as_bytes(), bundle.config.as_bytes()];
        for path in files.keys() {
            parts.push(path.as_bytes());
            parts.push(&bundle.files[path]);
        }
        let fingerprint = hash_hex(&parts);
        Ok(Config {
            parsed,
            sources,
            files,
            fingerprint,
        })
    }

    /// What the config and every file it uses hash to: the same bytes give the same fingerprint on any machine.
    pub fn fingerprint(&self) -> &str {
        &self.fingerprint
    }

    /// A colour space by its name, an alias or a role, without regard to case (as OpenColorIO looks them up).
    fn space(&self, name: &str) -> Result<&Space, Error> {
        let eq = |a: &str| a.eq_ignore_ascii_case(name);
        let spaces = &self.parsed.spaces;
        if let Some(s) = spaces
            .iter()
            .find(|s| eq(&s.name))
            .or_else(|| spaces.iter().find(|s| s.aliases.iter().any(|a| eq(a))))
        {
            return Ok(s);
        }
        if let Some((_, target)) = self.parsed.roles.iter().find(|(r, _)| eq(r)) {
            let t = target.as_str();
            if let Some(s) = spaces.iter().find(|s| {
                s.name.eq_ignore_ascii_case(t)
                    || s.aliases.iter().any(|a| a.eq_ignore_ascii_case(t))
            }) {
                return Ok(s);
            }
        }
        Err(Error::new(
            ErrorCode::UnknownSpace,
            format!(
                "the config has no colour space, alias or role {name:?} (inspect it to list them)"
            ),
        ))
    }

    /// The ops of one transform, in the direction asked.
    fn build(
        &self,
        t: &Transform,
        inverse: bool,
        depth: usize,
        out: &mut Vec<Op>,
    ) -> Result<(), Error> {
        if depth > 32 {
            return Err(Error::new(
                ErrorCode::Cycle,
                "colour spaces convert through each other in a loop".into(),
            ));
        }
        let neg = |style: &str, allowed: &[(&str, Negative)]| -> Result<Negative, Error> {
            allowed
                .iter()
                .find(|(s, _)| s.eq_ignore_ascii_case(style))
                .map(|(_, n)| *n)
                .ok_or_else(|| {
                    ops::unsupported(
                        "a negative style",
                        &format!("{style:?} is not one MOGA knows"),
                    )
                })
        };
        let alpha_kept = |kind: &str, ok: bool| {
            if ok {
                Ok(())
            } else {
                Err(ops::unsupported(
                    kind,
                    "changes alpha, which no colour transform may in MOGA",
                ))
            }
        };
        match t {
            Transform::Matrix {
                m,
                offset,
                inverse: inv,
            } => {
                alpha_kept(
                    "a MatrixTransform",
                    m[3] == 0.0
                        && m[7] == 0.0
                        && m[11] == 0.0
                        && m[12..] == [0.0, 0.0, 0.0, 1.0]
                        && offset[3] == 0.0,
                )?;
                let m3 = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
                let off = [offset[0], offset[1], offset[2]];
                out.push(if inverse != *inv {
                    Op::matrix_inverse(m3, off)?
                } else {
                    Op::matrix(m3, off)
                });
            }
            Transform::Exponent {
                value,
                negative,
                inverse: inv,
            } => {
                alpha_kept("an ExponentTransform", value[3] == 1.0)?;
                let n = neg(
                    negative,
                    &[
                        ("clamp", Negative::Clamp),
                        ("mirror", Negative::Mirror),
                        ("pass_thru", Negative::PassThru),
                    ],
                )?;
                out.push(Op::power(
                    [value[0], value[1], value[2]],
                    n,
                    inverse != *inv,
                ));
            }
            Transform::ExponentWithLinear {
                gamma,
                offset,
                negative,
                inverse: inv,
            } => {
                alpha_kept(
                    "an ExponentWithLinearTransform",
                    gamma[3] == 1.0 && offset[3] == 0.0,
                )?;
                let mirror = neg(
                    negative,
                    &[("linear", Negative::Clamp), ("mirror", Negative::Mirror)],
                )? == Negative::Mirror;
                out.push(Op::moncurve(
                    [gamma[0], gamma[1], gamma[2]],
                    [offset[0], offset[1], offset[2]],
                    mirror,
                    inverse != *inv,
                ));
            }
            Transform::Log { base, inverse: inv } => out.push(Op::log(*base, inverse != *inv)),
            Transform::LogAffine {
                base,
                log_slope,
                log_offset,
                lin_slope,
                lin_offset,
                inverse: inv,
            } => {
                out.push(Op::log_affine(
                    *base,
                    *log_slope,
                    *log_offset,
                    *lin_slope,
                    *lin_offset,
                    None,
                    inverse != *inv,
                ));
            }
            Transform::LogCamera {
                base,
                log_slope,
                log_offset,
                lin_slope,
                lin_offset,
                lin_break,
                linear_slope,
                inverse: inv,
            } => {
                out.push(Op::log_affine(
                    *base,
                    *log_slope,
                    *log_offset,
                    *lin_slope,
                    *lin_offset,
                    Some((*lin_break, *linear_slope)),
                    inverse != *inv,
                ));
            }
            Transform::Cdl {
                slope,
                offset,
                power,
                saturation,
                clamp,
                inverse: inv,
            } => {
                out.push(Op::cdl(
                    *slope,
                    *offset,
                    *power,
                    *saturation,
                    *clamp,
                    inverse != *inv,
                ));
            }
            Transform::Range {
                min,
                max,
                clamp,
                inverse: inv,
            } => out.push(Op::range(*min, *max, *clamp, inverse != *inv)?),
            Transform::File {
                src,
                interpolation,
                inverse: inv,
            } => {
                let path = &self.sources[src.as_str()];
                let steps = match &self.files[path].1 {
                    LutFile::Read(steps) => steps,
                    LutFile::Unsupported(e) => return Err(e.clone()),
                };
                let tetrahedral = matches!(interpolation.as_str(), "tetrahedral" | "best");
                if !matches!(
                    interpolation.as_str(),
                    "default" | "linear" | "nearest" | "tetrahedral" | "best"
                ) {
                    return Err(ops::unsupported(
                        "a FileTransform",
                        &format!("asks for {interpolation} interpolation"),
                    )
                    .at_path(path));
                }
                out.extend(luts::ops(path, steps, tetrahedral, inverse != *inv)?);
            }
            Transform::Group {
                children,
                inverse: inv,
            } => {
                let inv = inverse != *inv;
                if inv {
                    for c in children.iter().rev() {
                        self.build(c, true, depth + 1, out)?;
                    }
                } else {
                    for c in children {
                        self.build(c, false, depth + 1, out)?;
                    }
                }
            }
            Transform::ColorSpace {
                src,
                dst,
                inverse: inv,
                data_bypass,
            } => {
                let (a, b) = if inverse != *inv {
                    (dst, src)
                } else {
                    (src, dst)
                };
                let (a, b) = (self.space(a)?, self.space(b)?);
                if !(*data_bypass && (a.is_data || b.is_data)) {
                    self.between(a, b, depth + 1, out)?;
                }
            }
            Transform::Builtin {
                style,
                inverse: inv,
            } => {
                let children = builtin::transforms(style).ok_or_else(|| {
                    ops::unsupported(
                        "a BuiltinTransform",
                        &format!("has style {style:?}, which MOGA does not have"),
                    )
                })?;
                let group = Transform::Group {
                    children,
                    inverse: *inv,
                };
                self.build(&group, inverse, depth + 1, out)?;
            }
            Transform::Fixed {
                function,
                inverse: inv,
            } => {
                let op = Op::fixed(*function, inverse != *inv)?;
                // Only the matrix feeding the inverse pole needs the low product bits.
                // Fusing unrelated matrices can overflow on half-domain curves at f32::MAX.
                if matches!(&op, Op::GamutComp13(g) if g.inverse)
                    && let Some(Op::Matrix { fused, .. }) = out.last_mut()
                {
                    *fused = true;
                }
                out.push(op);
            }
            Transform::Unsupported { tag, why } => return Err(ops::unsupported(tag, why)),
        }
        Ok(())
    }

    fn space_to_reference(&self, s: &Space, depth: usize, out: &mut Vec<Op>) -> Result<(), Error> {
        match (&s.to_ref, &s.from_ref) {
            (Some(t), _) => self.build(t, false, depth, out),
            (None, Some(t)) => self.build(t, true, depth, out),
            (None, None) => Ok(()),
        }
        .map_err(|e| e.in_space(&s.name))
    }

    fn reference_to_space(&self, s: &Space, depth: usize, out: &mut Vec<Op>) -> Result<(), Error> {
        match (&s.from_ref, &s.to_ref) {
            (Some(t), _) => self.build(t, false, depth, out),
            (None, Some(t)) => self.build(t, true, depth, out),
            (None, None) => Ok(()),
        }
        .map_err(|e| e.in_space(&s.name))
    }

    /// Scene reference to display reference (or back): the config's default view transform, as OpenColorIO
    /// bridges a scene-referred space and a display-referred one.
    fn bridge(&self, to_display: bool, depth: usize, out: &mut Vec<Op>) -> Result<(), Error> {
        let vts = &self.parsed.view_transforms;
        let vt = match &self.parsed.default_view_transform {
            Some(name) => vts.iter().find(|v| &v.name == name),
            None => vts.iter().find(|v| v.reference == Reference::Scene),
        }
        .filter(|v| v.reference == Reference::Scene)
        .ok_or_else(|| {
            Error::new(
                ErrorCode::UnknownSpace,
                "converting between a scene-referred and a display-referred space needs a scene-referred \
                 default_view_transform, which the config lacks"
                    .into(),
            )
        })?;
        let r = match (to_display, &vt.from_ref, &vt.to_ref) {
            (true, Some(t), _) => self.build(t, false, depth, out),
            (true, None, Some(t)) => self.build(t, true, depth, out),
            (false, _, Some(t)) => self.build(t, false, depth, out),
            (false, Some(t), None) => self.build(t, true, depth, out),
            (_, None, None) => Ok(()),
        };
        r.map_err(|e| Error {
            message: format!("view transform {:?}: {}", vt.name, e.message),
            ..e
        })
    }

    fn between(&self, a: &Space, b: &Space, depth: usize, out: &mut Vec<Op>) -> Result<(), Error> {
        if a.is_data || b.is_data || a.name == b.name {
            return Ok(());
        }
        self.space_to_reference(a, depth, out)?;
        if a.reference != b.reference {
            self.bridge(b.reference == Reference::Display, depth, out)?;
        }
        self.reference_to_space(b, depth, out)
    }

    /// The conversion from one colour space to another, each named by its name, an alias or a role. A data space
    /// at either end converts nothing, as in OpenColorIO.
    pub fn processor(&self, from: &str, to: &str) -> Result<Processor, Error> {
        let (a, b) = (self.space(from)?, self.space(to)?);
        let mut ops = vec![];
        self.between(a, b, 0, &mut ops)?;
        let fingerprint = hash_hex(&[
            self.fingerprint.as_bytes(),
            a.name.as_bytes(),
            b.name.as_bytes(),
        ]);
        Ok(Processor {
            ops,
            fingerprint,
            from: a.name.clone(),
            to: b.name.clone(),
        })
    }

    /// Everything a person or an agent chooses from, and whether MOGA can use each space.
    pub fn inspect(&self) -> Inspection {
        let p = &self.parsed;
        let usable = |s: &Space| -> Option<String> {
            let mut ops = vec![];
            self.space_to_reference(s, 0, &mut ops)
                .and_then(|_| self.reference_to_space(s, 0, &mut ops))
                .err()
                .map(|e| e.message)
        };
        // a camera's space usually only says how to reach the reference: enough to read files in, not to write them
        let readable = |s: &Space| -> bool {
            let mut ops = vec![];
            !s.is_data && self.space_to_reference(s, 0, &mut ops).is_ok()
        };
        let inactive = |n: &str| p.inactive_spaces.iter().any(|i| i.eq_ignore_ascii_case(n));
        let displays = p
            .displays
            .iter()
            .map(|(name, views)| InspectedDisplay {
                active: p.active_displays.is_empty() || p.active_displays.contains(name),
                name: name.clone(),
                views: views
                    .iter()
                    .map(|v| InspectedView {
                        active: p.active_views.is_empty() || p.active_views.contains(&v.name),
                        name: v.name.clone(),
                        colour_space: v.colour_space.clone(),
                        view_transform: v.view_transform.clone(),
                        looks: v.looks.clone(),
                    })
                    .collect(),
            })
            .collect();
        Inspection {
            name: p.name.clone(),
            description: p.description.clone(),
            version: format!("{}.{}", p.version.0, p.version.1),
            fingerprint: self.fingerprint.clone(),
            files: self
                .files
                .iter()
                .map(|(path, (bytes, lut))| InspectedFile {
                    path: path.clone(),
                    bytes: *bytes,
                    unsupported: match lut {
                        LutFile::Unsupported(e) => Some(e.message.clone()),
                        LutFile::Read(_) => None,
                    },
                })
                .collect(),
            roles: p.roles.iter().cloned().collect(),
            spaces: p
                .spaces
                .iter()
                .map(|s| {
                    let why = usable(s);
                    InspectedSpace {
                        name: s.name.clone(),
                        aliases: s.aliases.clone(),
                        family: s.family.clone(),
                        encoding: s.encoding.clone(),
                        description: s.description.clone(),
                        categories: s.categories.clone(),
                        reference: s.reference,
                        is_data: s.is_data,
                        inactive: inactive(&s.name),
                        usable: why.is_none(),
                        input: readable(s),
                        why,
                    }
                })
                .collect(),
            displays,
            view_transforms: p
                .view_transforms
                .iter()
                .map(|v| InspectedViewTransform {
                    name: v.name.clone(),
                    description: v.description.clone(),
                    reference: v.reference,
                })
                .collect(),
            default_view_transform: p.default_view_transform.clone(),
            looks: p
                .looks
                .iter()
                .map(|l| InspectedLook {
                    name: l.name.clone(),
                    process_space: l.process_space.clone(),
                })
                .collect(),
            environment: p.environment.iter().cloned().collect(),
            ignored: p.ignored.clone(),
        }
    }
}

impl Processor {
    /// What the conversion depends on: the config's fingerprint and the two spaces.
    pub fn fingerprint(&self) -> &str {
        &self.fingerprint
    }

    /// True when it converts nothing (the same space, or data at either end).
    pub fn is_identity(&self) -> bool {
        self.ops.is_empty()
    }

    /// One colour (red, green, blue) converted.
    pub fn apply_rgb(&self, rgb: [f32; 3]) -> [f32; 3] {
        let mut p = rgb;
        for op in &self.ops {
            op.apply(&mut p);
        }
        p
    }

    /// The conversion as a GPU program, for the engine's shaders to run on each pixel with the same arithmetic as
    /// [`Processor::apply_rgb`] (`engine/src/ocio.wgsl` `ocio_run`, docs/decisions/colour.md#ocio-gpu).
    pub fn program(&self) -> Program {
        let mut p = Program {
            texels: vec![[0.0; 4]],
            ops: vec![],
            key: 0,
        };
        for op in &self.ops {
            p.push(op);
        }
        p.rekey();
        p
    }

    /// Pixels of red, green, blue and alpha converted in place; alpha is never changed.
    pub fn apply_rgba(&self, pixels: &mut [f32], alpha: Alpha) {
        for px in pixels.as_chunks_mut::<4>().0 {
            let a = px[3];
            match alpha {
                Alpha::Premultiplied if a != 0.0 => {
                    let out = self.apply_rgb([px[0] / a, px[1] / a, px[2] / a]);
                    px[..3].copy_from_slice(&[out[0] * a, out[1] * a, out[2] * a]);
                }
                Alpha::Premultiplied => {}
                Alpha::Straight => {
                    let out = self.apply_rgb([px[0], px[1], px[2]]);
                    px[..3].copy_from_slice(&out);
                }
            }
        }
    }
}

/// A [`Processor`] as texels of RGBA f32 for a shader to read: a header `(ops, 0, 0, texels after it)`, then each op
/// as [`ops::Op::encode`] writes it. Steps can follow a processor's own (the engine's matrix into its working space).
#[derive(Clone, Debug)]
pub struct Program {
    texels: Vec<[f32; 4]>,
    ops: Vec<Op>,
    /// XXH3 of the texels' bits, so a renderer drawing it every frame finds it without hashing it again
    key: u64,
}

impl Program {
    fn push(&mut self, op: &Op) {
        op.encode(&mut self.texels);
        self.ops.push(op.clone());
        let len = (self.texels.len() - 1) as f32;
        self.texels[0] = [self.ops.len() as f32, 0.0, 0.0, len];
    }

    fn rekey(&mut self) {
        let mut h = xxhash_rust::xxh3::Xxh3::new();
        for t in &self.texels {
            for v in t {
                h.update(&v.to_bits().to_le_bytes());
            }
        }
        self.key = h.digest();
    }

    /// The program followed by `m · rgb` (rows), built in double precision and applied in single as a matrix op is.
    pub fn then_matrix(mut self, m: [[f64; 3]; 3]) -> Self {
        self.push(&Op::matrix(m, [0.0; 3]));
        self.rekey();
        self
    }

    /// What its texels hash to (XXH3 of their bits): equal programs have equal keys.
    pub fn key(&self) -> u64 {
        self.key
    }

    /// The texels, header first.
    pub fn texels(&self) -> &[[f32; 4]] {
        &self.texels
    }

    /// One colour through the program's ops on the CPU: what the shader is held to.
    pub fn apply_rgb(&self, rgb: [f32; 3]) -> [f32; 3] {
        let mut p = rgb;
        for op in &self.ops {
            op.apply(&mut p);
        }
        p
    }
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    pub name: String,
    pub description: String,
    /// `ocio_profile_version`
    pub version: String,
    pub fingerprint: String,
    pub files: Vec<InspectedFile>,
    pub roles: BTreeMap<String, String>,
    pub spaces: Vec<InspectedSpace>,
    pub displays: Vec<InspectedDisplay>,
    pub view_transforms: Vec<InspectedViewTransform>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_view_transform: Option<String>,
    pub looks: Vec<InspectedLook>,
    pub environment: BTreeMap<String, String>,
    /// sections MOGA reads past without using
    pub ignored: Vec<String>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedFile {
    pub path: String,
    pub bytes: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unsupported: Option<String>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedSpace {
    pub name: String,
    pub aliases: Vec<String>,
    pub family: String,
    pub encoding: String,
    pub description: String,
    pub categories: Vec<String>,
    pub reference: Reference,
    pub is_data: bool,
    pub inactive: bool,
    /// MOGA can convert to and from it
    pub usable: bool,
    /// MOGA can read media in it (`Config::input`): it holds colour and converts to the reference, which a camera's
    /// space defined one way only does without being `usable`
    pub input: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedDisplay {
    pub name: String,
    pub active: bool,
    pub views: Vec<InspectedView>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedView {
    pub name: String,
    pub active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub colour_space: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view_transform: Option<String>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub looks: String,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedViewTransform {
    pub name: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub description: String,
    pub reference: Reference,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedLook {
    pub name: String,
    pub process_space: String,
}

/// JSON for the TypeScript side (lib.rs's Wasm functions): a bundle's paths and bytes in, an inspection out.
pub mod json {
    use super::*;

    /// A bundle from its paths, each file's length, and their bytes one after another.
    pub fn bundle(
        config: &str,
        paths: &[String],
        lengths: &[u32],
        data: &[u8],
    ) -> Result<Bundle, String> {
        if paths.len() != lengths.len()
            || lengths.iter().map(|l| *l as usize).sum::<usize>() != data.len()
        {
            return Err("the bundle's paths, lengths and bytes do not match".into());
        }
        let mut files = BTreeMap::new();
        let mut at = 0;
        for (p, l) in paths.iter().zip(lengths) {
            files.insert(p.clone(), data[at..at + *l as usize].to_vec());
            at += *l as usize;
        }
        Ok(Bundle {
            config: config.to_string(),
            files,
        })
    }

    fn err(e: Error) -> String {
        serde_json::to_string(&e).unwrap_or(e.message)
    }

    pub fn wants(config: &str) -> Result<String, String> {
        super::wants(config)
            .map(|w| serde_json::to_string(&w).unwrap_or_default())
            .map_err(err)
    }

    pub fn inspect(bundle: &Bundle) -> Result<String, String> {
        let c = Config::load(bundle).map_err(err)?;
        serde_json::to_string(&c.inspect()).map_err(|e| e.to_string())
    }

    #[derive(serde::Serialize)]
    struct Choice {
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        working: Option<Working>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<Error>,
    }

    /// The config's fingerprint, and the working space named (or every space as a choice, each with its matrix or
    /// why it cannot be one).
    pub fn working(bundle: &Bundle, name: Option<&str>) -> Result<String, String> {
        let c = Config::load(bundle).map_err(err)?;
        let choices: Vec<Choice> = match name {
            Some(n) => vec![Choice {
                name: n.to_string(),
                working: Some(c.working(n).map_err(err)?),
                error: None,
            }],
            None => c
                .working_choices()
                .into_iter()
                .map(|(name, w)| match w {
                    Ok(w) => Choice {
                        name,
                        working: Some(w),
                        error: None,
                    },
                    Err(e) => Choice {
                        name,
                        working: None,
                        error: Some(e),
                    },
                })
                .collect(),
        };
        serde_json::to_string(&serde_json::json!({ "config": c.fingerprint(), "choices": choices }))
            .map_err(|e| e.to_string())
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    struct InputLook {
        space: String,
        fingerprint: String,
        camera: bool,
        cube: String,
    }

    /// A file recorded in `space` read into the working space `working`: the space's own name, whether it is a
    /// camera's encoding (a video read as code values, its light rolled off in SDR), and the look stills are drawn
    /// with ([`Input::cube`]).
    pub fn input(
        bundle: &Bundle,
        space: &str,
        working: &str,
        size: usize,
    ) -> Result<String, String> {
        let c = Config::load(bundle).map_err(err)?;
        let i = c.input(space, working).map_err(err)?;
        serde_json::to_string(&InputLook {
            cube: i.cube(size.clamp(2, 65)),
            space: i.space,
            fingerprint: i.fingerprint,
            camera: i.camera,
        })
        .map_err(|e| e.to_string())
    }

    #[derive(serde::Serialize)]
    struct Converted {
        from: String,
        to: String,
        fingerprint: String,
        config: String,
        identity: bool,
        pixels: Vec<f32>,
    }

    /// RGBA pixels (four numbers each) converted between two spaces.
    pub fn convert(
        bundle: &Bundle,
        from: &str,
        to: &str,
        pixels: &[f32],
        alpha: &str,
    ) -> Result<String, String> {
        let alpha = match alpha {
            "straight" => Alpha::Straight,
            "premultiplied" => Alpha::Premultiplied,
            a => {
                return Err(err(Error::new(
                    ErrorCode::Parse,
                    format!("alpha is straight or premultiplied, not {a:?}"),
                )));
            }
        };
        if !pixels.len().is_multiple_of(4) {
            return Err(err(Error::new(
                ErrorCode::Parse,
                "pixels are red, green, blue and alpha: four numbers each".into(),
            )));
        }
        let c = Config::load(bundle).map_err(err)?;
        let p = c.processor(from, to).map_err(err)?;
        let mut out = pixels.to_vec();
        p.apply_rgba(&mut out, alpha);
        serde_json::to_string(&Converted {
            identity: p.is_identity(),
            fingerprint: p.fingerprint().to_string(),
            config: c.fingerprint().to_string(),
            from: p.from.clone(),
            to: p.to.clone(),
            pixels: out,
        })
        .map_err(|e| e.to_string())
    }
    /// Every display and view of the config as a choice from the working space `from`.
    pub fn views(bundle: &Bundle, from: &str) -> Result<String, String> {
        let c = Config::load(bundle).map_err(err)?;
        c.space(from).map_err(err)?;
        serde_json::to_string(
            &serde_json::json!({ "config": c.fingerprint(), "views": c.views(from) }),
        )
        .map_err(|e| e.to_string())
    }

    /// RGBA pixels (four numbers each) from a space to what a display shows through one of its views.
    pub fn view_convert(
        bundle: &Bundle,
        from: &str,
        display: &str,
        view: &str,
        pixels: &[f32],
        alpha: &str,
    ) -> Result<String, String> {
        let alpha = alpha_of(alpha)?;
        if !pixels.len().is_multiple_of(4) {
            return Err(err(Error::new(
                ErrorCode::Parse,
                "pixels are red, green, blue and alpha: four numbers each".into(),
            )));
        }
        let c = Config::load(bundle).map_err(err)?;
        let p = c.view_processor(from, display, view).map_err(err)?;
        let mut out = pixels.to_vec();
        p.apply_rgba(&mut out, alpha);
        serde_json::to_string(&serde_json::json!({
            "identity": p.is_identity(),
            "fingerprint": p.fingerprint(),
            "config": c.fingerprint(),
            "from": p.from,
            "to": p.to,
            "output": c.view_output(display, view).map_err(err)?,
            "pixels": out,
        }))
        .map_err(|e| e.to_string())
    }

    fn alpha_of(alpha: &str) -> Result<Alpha, String> {
        match alpha {
            "straight" => Ok(Alpha::Straight),
            "premultiplied" => Ok(Alpha::Premultiplied),
            a => Err(err(Error::new(
                ErrorCode::Parse,
                format!("alpha is straight or premultiplied, not {a:?}"),
            ))),
        }
    }
}

#[cfg(test)]
mod tests;
