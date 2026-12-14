//! What the engine hands a page drawn outside it (an `<Html>` element): its parameters' values at a frame
//! (docs/decisions/html-pages.md). The renderers themselves are moga-gpu's (`outside`).

/// A page parameter's value at a frame: what a `param:<name>` attribute gives (docs/decisions/html-pages.md).
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub enum ParamValue {
    Number(f64),
    /// sRGB, straight alpha, each 0–255: tokens are resolved in the theme shown
    Color([u8; 4]),
    String(String),
}

impl ParamValue {
    /// As a CSS custom property is set on the page's root: a number unitless, a colour as `rgb(r g b / a)`, a string
    /// as a quoted CSS string.
    pub fn css(&self) -> String {
        match self {
            ParamValue::Number(v) => number(*v),
            ParamValue::Color([r, g, b, a]) => {
                format!("rgb({r} {g} {b} / {})", number(*a as f64 / 255.0))
            }
            ParamValue::String(s) => {
                let mut out = String::from("\"");
                for c in s.chars() {
                    match c {
                        '"' => out.push_str("\\\""),
                        '\\' => out.push_str("\\\\"),
                        '\n' => out.push_str("\\A "),
                        c if (c as u32) < 0x20 || c as u32 == 0x7f => {
                            out.push_str(&format!("\\{:X} ", c as u32))
                        }
                        c => out.push(c),
                    }
                }
                out.push('"');
                out
            }
        }
    }

    /// As `moga.params` holds it: a number, a colour as `#rrggbb` (`#rrggbbaa` when not opaque), a string.
    pub fn js(&self) -> serde_json::Value {
        match self {
            ParamValue::Number(v) if v.is_finite() => serde_json::json!(v),
            ParamValue::Number(_) => serde_json::json!(0),
            ParamValue::Color([r, g, b, 255]) => {
                serde_json::json!(format!("#{r:02x}{g:02x}{b:02x}"))
            }
            ParamValue::Color([r, g, b, a]) => {
                serde_json::json!(format!("#{r:02x}{g:02x}{b:02x}{a:02x}"))
            }
            ParamValue::String(s) => serde_json::json!(s),
        }
    }
}

/// A number as JavaScript prints it, near enough: no exponent, no trailing zeros, 0 for what is not finite.
fn number(v: f64) -> String {
    if !v.is_finite() {
        return "0".into();
    }
    let s = format!("{:.6}", v);
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.into() }
}
