//! The tokens a film can name beside M3 Expressive's: MOGA's for video (`{video.type.headline}`) and the project's own
//! (`{brand.red}`), read from its tokens file, a tree of DTCG tokens, as `core/core.ts` `flattenTokens` reads them. A
//! project's token wins over a kit's of the same name.
//!
//! The compiler puts a token's value where its name is written, so what it gives out says the value: a film compiled
//! after a token changed differs wherever the token is used, and nothing kept from the one before stands for it.

use super::keys::Ease;
use super::tokens;
use serde_json::Value;
use std::collections::BTreeMap;

/// One token: what it is as each kind that takes it.
#[derive(Debug, Clone, PartialEq)]
enum Token {
    /// a CSS colour, or a kit's colour token (`{md.sys.color.primary}`), in a light and in a dark theme
    Color([String; 2]),
    /// px, seconds or a plain number
    Number(f64),
    /// an ease, and the same as a value is written (`outBack(1.4)`, `cubic-bezier(0.2, 0, 0, 1)`); none for a spring
    Ease(Ease, Option<String>),
}

/// The tokens by name, without their braces.
#[derive(Debug, Clone, Default)]
pub struct OwnTokens(BTreeMap<String, Token>);

/// Each `{name}` naming another token is followed this many times: a token that leads back to itself is none.
const FOLLOW: usize = 16;

impl OwnTokens {
    /// MOGA's video tokens and those of a project's tokens file (none: a project with no tokens of its own). An error
    /// says why the file does not read; a token of a kind or shape no film takes is left out.
    pub fn read(project: Option<&str>) -> Result<Self, String> {
        let video = serde_json::from_str(include_str!("../../../../tokens/tokens.json"))
            .map_err(|e| e.to_string())?;
        let mut flat = BTreeMap::new();
        walk(&video, "", &mut flat);
        if let Some(text) = project {
            let tree: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
            walk(&tree, "", &mut flat);
        }
        Ok(Self(
            flat.keys()
                .filter_map(|name| Some((name.clone(), token(name, &flat)?)))
                .collect(),
        ))
    }

    /// A colour as written with the tokens in it put as their values, `light-dark(…)` where a dark theme shows another;
    /// None when it names none of these (a colour with M3's tokens alone is read as it is drawn, in its scheme).
    pub fn css(&self, css: &str, light_dark: Option<(&str, &str)>) -> Option<String> {
        let (light, dark) = light_dark.unwrap_or((css, css));
        let mut any = false;
        let mut put = |css: &str, dark: usize| {
            let mut out = String::new();
            let mut rest = css;
            while let Some(a) = rest.find('{') {
                let Some(b) = rest[a..].find('}') else { break };
                out.push_str(&rest[..a]);
                match self.0.get(&rest[a + 1..a + b]) {
                    Some(Token::Color(c)) => {
                        any = true;
                        out.push_str(&c[dark]);
                    }
                    _ => out.push_str(&rest[a..a + b + 1]),
                }
                rest = &rest[a + b + 1..];
            }
            out.push_str(rest);
            out
        };
        let (light, dark) = (put(light, 0), put(dark, 1));
        any.then(|| {
            if light == dark {
                light
            } else {
                format!("light-dark({light}, {dark})")
            }
        })
    }

    /// A token that is one number, with or without its braces.
    pub fn number(&self, name: &str) -> Option<f64> {
        match self.0.get(tokens::reference(name).unwrap_or(name.trim()))? {
            Token::Number(n) => Some(*n),
            _ => None,
        }
    }

    /// `"{name}"` as an ease or a spring, and as a value writes it (none for a spring).
    pub fn ease(&self, name: &str) -> Option<(Ease, Option<&str>)> {
        match self.0.get(tokens::reference(name)?)? {
            Token::Ease(e, written) => Some((e.clone(), written.as_deref())),
            _ => None,
        }
    }

    pub fn is_color(&self, name: &str) -> bool {
        matches!(self.0.get(name), Some(Token::Color(_)))
    }

    /// The names a misspelt one is told to pick from.
    pub fn colors(&self) -> impl Iterator<Item = &str> {
        self.named(|t| matches!(t, Token::Color(_)))
    }
    pub fn numbers(&self) -> impl Iterator<Item = &str> {
        self.named(|t| matches!(t, Token::Number(_)))
    }
    /// Each in braces, as an ease is written; `springs`: those alone.
    pub fn eases(&self, springs: bool) -> impl Iterator<Item = String> {
        self.named(
            move |t| matches!(t, Token::Ease(e, _) if !springs || matches!(e, Ease::Spring { .. })),
        )
        .map(|n| format!("{{{n}}}"))
    }
    fn named(&self, f: impl Fn(&Token) -> bool) -> impl Iterator<Item = &str> {
        self.0
            .iter()
            .filter(move |(_, t)| f(t))
            .map(|(n, _)| n.as_str())
    }
}

/// Every token of a tree by its path; one already there is replaced.
fn walk(tree: &Value, at: &str, out: &mut BTreeMap<String, Value>) {
    let Some(tree) = tree.as_object() else { return };
    for (k, v) in tree.iter().filter(|(k, _)| !k.starts_with('$')) {
        let name = if at.is_empty() {
            k.clone()
        } else {
            format!("{at}.{k}")
        };
        if v.get("$value").is_some() {
            out.insert(name, v.clone());
        } else {
            walk(v, &name, out);
        }
    }
}

fn token(name: &str, all: &BTreeMap<String, Value>) -> Option<Token> {
    let own = &all[name];
    if own.get("$type")?.as_str()? == "color" {
        let side = |dark| color(name, all, dark, FOLLOW);
        return Some(Token::Color([side(false)?, side(true)?]));
    }
    let mut own = own;
    // a token naming another is the other, one of the kit's included
    for _ in 0..FOLLOW {
        let Some(to) = own["$value"].as_str().and_then(tokens::reference) else {
            return plain(own["$type"].as_str()?, &own["$value"]);
        };
        match all.get(to) {
            Some(next) => own = next,
            None => {
                return tokens::number(to)
                    .map(Token::Number)
                    .or_else(|| eased(Ease::token(&format!("{{{to}}}"))?, None));
            }
        }
    }
    None
}

fn color(name: &str, all: &BTreeMap<String, Value>, dark: bool, left: usize) -> Option<String> {
    let own = all.get(name)?;
    let v = Some(&own["$extensions"]["dark"])
        .filter(|v| dark && !v.is_null())
        .unwrap_or(&own["$value"])
        .as_str()?
        .trim();
    match tokens::reference(v) {
        Some(to) if all.contains_key(to) => color(to, all, dark, left.checked_sub(1)?),
        Some(to) => tokens::color(to, Default::default(), Default::default()).map(|_| v.to_owned()),
        None => crate::color(v).map(|_| v.to_owned()),
    }
}

fn plain(kind: &str, v: &Value) -> Option<Token> {
    let unit = |unit: &str| {
        v.as_str()?
            .trim()
            .strip_suffix(unit)?
            .trim()
            .parse::<f64>()
            .ok()
    };
    let finite = |n: Option<f64>| n.filter(|n| n.is_finite()).map(Token::Number);
    match kind {
        "number" => finite(v.as_f64()),
        "dimension" => finite(v.as_f64().or_else(|| unit("px"))),
        "duration" => finite(
            v.as_f64()
                .or_else(|| unit("ms").map(|ms| ms / 1000.0))
                .or_else(|| unit("s")),
        ),
        "cubicBezier" => eased(bezier(v)?, None),
        "transition" => eased(bezier(&v["timingFunction"])?, None),
        "curve" => {
            let curve = v["curve"].as_str()?;
            eased(Ease::named(curve)?, Some(curve))
        }
        "spring" => {
            let at = |k: &str| v[k].as_f64().filter(|n| n.is_finite());
            let spring = match (at("stiffness"), at("dampingRatio").or(at("damping"))) {
                (Some(k), Some(z)) if k > 0.0 && z >= 0.0 => Ease::Spring { k, z },
                _ => Ease::felt(at("bounce")?, at("dur").filter(|d| *d > 0.0)?),
            };
            eased(spring, None)
        }
        _ => None,
    }
}

fn bezier(v: &Value) -> Option<Ease> {
    let p: Vec<String> = v
        .as_array()?
        .iter()
        .map(|n| Some(n.as_f64()?.to_string()))
        .collect::<Option<_>>()?;
    Ease::named(&format!("cubic-bezier({})", p.join(", ")))
}

/// An ease that needs nothing of the keys beside it, with how a value writes it.
fn eased(e: Ease, written: Option<&str>) -> Option<Token> {
    let written = match &e {
        Ease::Bezier | Ease::Smooth | Ease::Hold => return None,
        Ease::Spring { .. } => None,
        Ease::CubicBezier([a, b, c, d]) => Some(format!("cubic-bezier({a}, {b}, {c}, {d})")),
        Ease::Linear | Ease::Curve(_) => Some(written?.to_owned()),
    };
    Some(Token::Ease(e, written))
}
