//! Colour tokens and the light and dark theme: `"{md.sys.color.primary}"` as a colour, in the scheme a composition
//! picks (a seed colour and a variant, as `meta.seed` and `meta.variant` pick it in core) and the theme it is shown in.
//! The values are M3 Expressive's (`tokens/m3e.json`), compiled into the engine as a table (`m3e_colors.rs`, written
//! by `engine/eval-tokens.ts`), so nothing reads JSON at run time.

use super::m3e_colors::COLORS;
use super::m3e_numbers::NUMBERS;

/// The seed colours a scheme can grow from, the default first (core's `DEFAULT_SEED`).
pub const SEEDS: [&str; 4] = ["classic-blue", "forest-green", "mist-purple", "warm-amber"];
/// How a scheme spreads from its seed, the default first (core's `DEFAULT_VARIANT`).
pub const VARIANTS: [&str; 4] = ["tonal-spot", "vibrant", "expressive", "fidelity"];

/// Light or dark: which of a token's two values is shown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Theme {
    #[default]
    Light,
    Dark,
}

impl Theme {
    /// `"light"` or `"dark"`; None for anything else.
    pub fn named(s: &str) -> Option<Self> {
        match s {
            "light" => Some(Self::Light),
            "dark" => Some(Self::Dark),
            _ => None,
        }
    }
}

/// A colour scheme: the seed it grows from and how (indices into [`SEEDS`] and [`VARIANTS`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Scheme {
    pub seed: usize,
    pub variant: usize,
}

impl Scheme {
    /// The scheme a seed and a variant name; None names an unknown one (the default stands in for a missing one).
    pub fn named(seed: Option<&str>, variant: Option<&str>) -> Option<Self> {
        let find = |list: &[&str; 4], v: Option<&str>| match v {
            None => Some(0),
            Some(v) => list.iter().position(|x| *x == v),
        };
        Some(Self {
            seed: find(&SEEDS, seed)?,
            variant: find(&VARIANTS, variant)?,
        })
    }
}

/// The name inside a token reference: `"{md.sys.color.primary}"` → `md.sys.color.primary`.
pub fn reference(v: &str) -> Option<&str> {
    let v = v.trim();
    v.strip_prefix('{')?
        .strip_suffix('}')
        .filter(|n| !n.is_empty() && !n.contains(['{', '}']))
}

/// A colour token's value as 0xRRGGBB, in `scheme` and `theme`; None for a name that is no colour token.
pub fn color(name: &str, scheme: Scheme, theme: Theme) -> Option<u32> {
    let i = COLORS.binary_search_by(|(n, _)| (*n).cmp(name)).ok()?;
    let v = COLORS[i].1[scheme.seed.min(3)][scheme.variant.min(3)];
    Some(v[(theme == Theme::Dark) as usize])
}

/// A colour as written, with a token reference (`"{md.sys.color.primary}"`) replaced by its `#rrggbb`; anything else
/// is returned as it is, and None means a reference to no colour token.
pub fn resolve(css: &str, scheme: Scheme, theme: Theme) -> Option<String> {
    match reference(css) {
        None => Some(css.to_owned()),
        Some(name) => color(name, scheme, theme).map(|v| format!("#{v:06x}")),
    }
}

/// A token that is one number (`md.sys.shape.corner.large` is 16, `md.sys.motion.duration.short-2` is 0.1 s), as an
/// expression reads it with `token("…")`: the name with or without `md.sys.` and the braces. None for any other name.
pub fn number(name: &str) -> Option<f64> {
    let name = reference(name).unwrap_or(name.trim());
    let find = |n: &str| NUMBERS.binary_search_by(|(k, _)| (*k).cmp(n)).ok();
    let i = find(name).or_else(|| find(&format!("md.sys.{name}")))?;
    Some(NUMBERS[i].1)
}

/// Every number token's name, sorted: what a misspelt one is told to pick from.
pub fn number_names() -> impl Iterator<Item = &'static str> {
    NUMBERS.iter().map(|(n, _)| *n)
}

/// Every colour token's name, sorted: what a misspelt one is told to pick from.
pub fn names() -> impl Iterator<Item = &'static str> {
    COLORS.iter().map(|(n, _)| *n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_is_read_in_its_scheme_and_theme() {
        let primary = |s: Scheme, t: Theme| resolve("{md.sys.color.primary}", s, t).unwrap();
        let d = Scheme::default();
        assert_ne!(primary(d, Theme::Light), primary(d, Theme::Dark));
        let green = Scheme::named(Some("forest-green"), None).unwrap();
        assert_ne!(primary(green, Theme::Light), primary(d, Theme::Light));
        assert_eq!(
            resolve("#123456", d, Theme::Dark).as_deref(),
            Some("#123456")
        );
        assert_eq!(resolve("{md.sys.color.primry}", d, Theme::Light), None);
        assert_eq!(Scheme::named(Some("teal"), None), None);
        assert_eq!(
            reference(" {md.sys.color.primary} "),
            Some("md.sys.color.primary")
        );
        assert_eq!(reference("{}"), None);
    }

    #[test]
    fn a_number_token_is_read_with_or_without_its_prefix() {
        assert_eq!(number("md.sys.shape.corner.large"), Some(16.0));
        assert_eq!(number("shape.corner.large"), Some(16.0));
        assert_eq!(number("{md.sys.motion.duration.short-2}"), Some(0.1));
        assert_eq!(number("typescale.body-large.fontSize"), Some(16.0));
        assert_eq!(number("color.primary"), None);
        assert!(number_names().is_sorted());
    }
}
