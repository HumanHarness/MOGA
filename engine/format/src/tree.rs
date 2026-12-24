//! A TSX file of MOGA 1.0 as a tree, the way live sync carries it (docs/decisions/tsx-format.md#recommend), and the one
//! canonical layout it prints in. The same as core/tsx-tree.ts, byte for byte: every copy prints the same tree to the
//! same bytes, whichever side prints it (test/format-wasm.test.ts checks the two agree on every TSX file in the repo).

use serde::de::{MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;

/// An element's attributes in the order written: a JSON object of source texts, keys in that order. A value that is
/// not a string (never one this writes) is read as its JSON text.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Attrs(pub Vec<(String, String)>);

impl Attrs {
    pub fn get(&self, k: &str) -> Option<&str> {
        self.0.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str())
    }
    /// Sets `k`, in its place when it is there already (as a JavaScript object keeps a key's place).
    pub fn insert(&mut self, k: String, v: String) {
        match self.0.iter_mut().find(|(n, _)| *n == k) {
            Some(slot) => slot.1 = v,
            None => self.0.push((k, v)),
        }
    }
}

impl Serialize for Attrs {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut m = s.serialize_map(Some(self.0.len()))?;
        for (k, v) in &self.0 {
            m.serialize_entry(k, v)?;
        }
        m.end()
    }
}

impl<'de> Deserialize<'de> for Attrs {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct V;
        impl<'de> Visitor<'de> for V {
            type Value = Attrs;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an object of attribute source texts")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<Attrs, A::Error> {
                let mut out = Attrs::default();
                while let Some((k, v)) = m.next_entry::<String, Value>()? {
                    let v = match v {
                        Value::String(s) => s,
                        other => other.to_string(),
                    };
                    out.insert(k, v);
                }
                Ok(out)
            }
        }
        d.deserialize_map(V)
    }
}

/// One element: its id (unique among its siblings), its tag, each attribute's value as canonical source text
/// (`"text"` or `{expression}`) in the order written, the comment lines right above it, its children, and the comment
/// lines after its last child.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct El {
    pub id: String,
    pub tag: String,
    pub attrs: Attrs,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lead: Option<Vec<String>>,
    pub children: Vec<El>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tail: Option<Vec<String>>,
}

/// A statement other than the default export (an import, `export const params`, `export const meta`), by key.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Top {
    pub id: String,
    pub src: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lead: Option<Vec<String>>,
    /// the shared value this statement declares, as the engine reads it (`parse::shared_form`); written by the reader,
    /// never printed
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shared: Option<Shared>,
}

/// A top-level `const` an attribute can name as a shared value: its name, and where its value is in the statement's
/// `src` (UTF-16 units, as JavaScript slices it), or why an attribute naming it is refused.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Shared {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<[u32; 2]>,
    /// the value in its canonical form, as an attribute holding it is written (`canon_value`)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
}

/// A whole file. form: how the default export holds its element, as a value (a composition) or as what a function
/// answers (a component).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Tree {
    #[serde(rename = "$tsx")]
    pub tsx: u8,
    pub tops: Vec<Top>,
    pub form: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lets: Option<Vec<String>>,
    pub root: Vec<El>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<Vec<String>>,
}

/// `Some(lines)` when there are any, as the tree leaves an empty list out.
pub fn some(v: Vec<String>) -> Option<Vec<String>> {
    if v.is_empty() { None } else { Some(v) }
}

const QUOTES: [char; 3] = ['"', '\'', '`'];

/// The string starting at `i` (a quote), up to its closing quote, or None when it does not close on this line: as
/// core/tsx-tree.ts's `"(?:[^"\\]|\\.)*"` matches.
fn string_at(s: &[char], i: usize) -> Option<usize> {
    let q = s[i];
    let mut j = i + 1;
    while j < s.len() {
        match s[j] {
            c if c == q => return Some(j),
            '\\' if j + 1 < s.len() && s[j + 1] != '\n' => j += 2,
            '\\' => return None,
            _ => j += 1,
        }
    }
    None
}

/// One pass over the text outside strings: at each place, `at` answers how many chars it takes and what it puts
/// instead, or None to keep the char.
fn outside_strings(s: &[char], at: impl Fn(&[char], usize) -> Option<(usize, char)>) -> Vec<char> {
    let mut out = Vec::with_capacity(s.len());
    let mut i = 0;
    while i < s.len() {
        if QUOTES.contains(&s[i])
            && let Some(j) = string_at(s, i)
        {
            out.extend_from_slice(&s[i..=j]);
            i = j + 1;
        } else if let Some((n, c)) = at(s, i) {
            out.push(c);
            i += n;
        } else {
            out.push(s[i]);
            i += 1;
        }
    }
    out
}

/// An attribute value's source in its canonical form: whitespace outside strings one space, none just inside brackets
/// or before a comma, no trailing comma. A value holding a comment is kept as written (joining its lines could swallow
/// code into a `//` comment).
pub fn canon_value(src: &str, has_comment: bool) -> String {
    let s = src.trim();
    if has_comment {
        return s.to_string();
    }
    let s: Vec<char> = s.chars().collect();
    let mut out: Vec<char> = Vec::with_capacity(s.len());
    let mut i = 0;
    while i < s.len() {
        let ch = s[i];
        if QUOTES.contains(&ch) {
            let mut j = i + 1;
            while j < s.len() && s[j] != ch {
                j += if s[j] == '\\' { 2 } else { 1 };
            }
            out.extend_from_slice(&s[i..(j + 1).min(s.len())]);
            i = j + 1;
        } else if ch.is_whitespace() {
            while i < s.len() && s[i].is_whitespace() {
                i += 1;
            }
            out.push(' ');
        } else {
            out.push(ch);
            i += 1;
        }
    }
    let opener = |s: &[char], i: usize| {
        (matches!(s[i], '(' | '[' | '{') && s.get(i + 1) == Some(&' ')).then(|| (2, s[i]))
    };
    let closer = |s: &[char], i: usize| {
        (s[i] == ' ' && matches!(s.get(i + 1), Some(')' | ']' | '}' | ','))).then(|| (2, s[i + 1]))
    };
    let trailing = |s: &[char], i: usize| {
        (s[i] == ',' && matches!(s.get(i + 1), Some(')' | ']' | '}'))).then(|| (2, s[i + 1]))
    };
    let out = outside_strings(&out, opener);
    let out = outside_strings(&out, closer);
    outside_strings(&out, trailing).into_iter().collect()
}

/// A free id among these: the id itself, else `<id>-2`, `<id>-3`…
pub fn free_id(id: &str, taken: &std::collections::HashSet<String>) -> String {
    if !taken.contains(id) {
        return id.to_string();
    }
    (2..)
        .map(|n| format!("{id}-{n}"))
        .find(|c| !taken.contains(c))
        .unwrap()
}

const WIDTH: usize = 120;
/// A line's length as JavaScript counts it (UTF-16 units), so both printers break lines at the same place.
fn width(s: &str) -> usize {
    s.encode_utf16().count()
}

/// Attributes print in one fixed order: id first, then by name (as JavaScript sorts strings, by UTF-16 units).
fn attr_list(e: &El) -> Vec<String> {
    let mut pairs: Vec<&(String, String)> = e.attrs.0.iter().collect();
    pairs.sort_by(|a, b| a.0.encode_utf16().cmp(b.0.encode_utf16()));
    std::iter::once(format!("id=\"{}\"", e.id))
        .chain(pairs.into_iter().map(|(k, v)| format!("{k}={v}")))
        .collect()
}

fn jsx_comments(lines: &Option<Vec<String>>, ind: &str, out: &mut Vec<String>) {
    for l in lines.iter().flatten() {
        out.push(format!("{ind}{{/* {l} */}}"));
    }
}
fn js_comments(lines: &Option<Vec<String>>, ind: &str, out: &mut Vec<String>) {
    for l in lines.iter().flatten() {
        out.push(format!("{ind}// {l}"));
    }
}

fn print_el(e: &El, ind: &str, out: &mut Vec<String>) {
    // a list drawn item by item: `{items.map((item, i) => (` its one element `))}`
    if e.tag == "{map}" {
        let get = |k: &str| {
            e.attrs
                .get(k)
                .map(str::to_string)
                .unwrap_or_else(|| "undefined".into())
        };
        out.push(format!(
            "{ind}{{{}.map(({}) => (",
            get("list"),
            get("params")
        ));
        let one = e.children.len() == 1;
        let at = if one {
            format!("{ind}  ")
        } else {
            format!("{ind}    ")
        };
        if !one {
            out.push(format!("{ind}  <>"));
        }
        for c in &e.children {
            // inside the arrow's parentheses a comment is JavaScript's, not JSX's `{/* */}`
            if one {
                js_comments(&c.lead, &at, out)
            } else {
                jsx_comments(&c.lead, &at, out)
            }
            print_el(c, &at, out);
        }
        if !one {
            out.push(format!("{ind}  </>"));
        }
        out.push(format!("{ind}))}}"));
        return;
    }
    let attrs = attr_list(e);
    let flat = format!("{ind}<{} {}", e.tag, attrs.join(" "));
    let tall = |close: &str, out: &mut Vec<String>| {
        out.push(format!("{ind}<{}", e.tag));
        out.extend(attrs.iter().map(|a| format!("{ind}  {a}")));
        out.push(format!("{ind}{close}"));
    };
    let one_line = !flat.contains('\n');
    if e.children.is_empty() && e.tail.as_ref().is_none_or(|t| t.is_empty()) {
        if width(&flat) + 3 <= WIDTH && one_line {
            out.push(format!("{flat} />"))
        } else {
            tall("/>", out)
        }
        return;
    }
    if width(&flat) < WIDTH && one_line {
        out.push(format!("{flat}>"))
    } else {
        tall(">", out)
    }
    let inner = format!("{ind}  ");
    for c in &e.children {
        jsx_comments(&c.lead, &inner, out);
        print_el(c, &inner, out);
    }
    jsx_comments(&e.tail, &inner, out);
    out.push(format!("{ind}</{}>", e.tag));
}

/// Whether a statement is one string and nothing else (`'use client';`), spaces and comments before its `;` allowed: as
/// core/tsx-tree.ts's `ALONE`.
fn alone(src: &str) -> bool {
    let Some(q) = src.chars().next().filter(|c| matches!(c, '"' | '\'')) else {
        return false;
    };
    let mut escaped = false;
    let Some(close) = src[1..].find(|c| {
        let ends = c == q && !escaped;
        escaped = c == '\\' && !escaped;
        ends
    }) else {
        return false;
    };
    let mut rest = &src[close + 2..];
    loop {
        rest = rest.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
        let after = if let Some(line) = rest.strip_prefix("//") {
            line.split_once('\n')
        } else if let Some(block) = rest.strip_prefix("/*") {
            block.split_once("*/")
        } else {
            return matches!(rest, "" | ";");
        };
        match after {
            Some((_, r)) => rest = r,
            None => return false,
        }
    }
}

/// The file's bytes: the same tree always prints the same. Strings that lead the file stay above the imports, as a tool
/// reads one as a directive only before every other statement; the same string after an import stays after it.
pub fn print(t: &Tree) -> String {
    let mut out: Vec<String> = vec![];
    let led = t
        .tops
        .iter()
        .position(|x| !alone(&x.src))
        .unwrap_or(t.tops.len());
    let (led, rest) = t.tops.split_at(led);
    for x in led {
        if !out.is_empty() {
            out.push(String::new());
        }
        js_comments(&x.lead, "", &mut out);
        out.push(x.src.clone());
    }
    let import = |x: &&Top| x.id.starts_with("import:");
    if !led.is_empty() && rest.iter().any(|x| import(&x)) {
        out.push(String::new());
    }
    for x in rest.iter().filter(import) {
        js_comments(&x.lead, "", &mut out);
        out.push(x.src.clone());
    }
    for x in rest.iter().filter(|x| !import(x)) {
        if !out.is_empty() {
            out.push(String::new());
        }
        js_comments(&x.lead, "", &mut out);
        out.push(x.src.clone());
    }
    if let Some(root) = t.root.first() {
        if !out.is_empty() {
            out.push(String::new());
        }
        let lets = t.lets.as_ref().is_some_and(|l| !l.is_empty());
        if t.form == "fn" && (t.name.as_ref().is_some_and(|n| !n.is_empty()) || lets) {
            // a function with a body: its name, its `const` lines, then what it answers
            let named = t.name.as_ref().filter(|n| !n.is_empty());
            out.push(match named {
                Some(n) => format!("export default function {n}() {{"),
                None => "export default () => {".into(),
            });
            for l in t.lets.iter().flatten() {
                out.push(format!("  {l}"));
            }
            out.push("  return (".into());
            js_comments(&root.lead, "    ", &mut out);
            print_el(root, "    ", &mut out);
            out.push("  );".into());
            out.push(if named.is_some() { "}" } else { "};" }.into());
        } else {
            out.push(
                if t.form == "fn" {
                    "export default () => ("
                } else {
                    "export default ("
                }
                .into(),
            );
            js_comments(&root.lead, "  ", &mut out);
            print_el(root, "  ", &mut out);
            out.push(");".into());
        }
    }
    if t.end.as_ref().is_some_and(|e| !e.is_empty()) {
        if !out.is_empty() {
            out.push(String::new());
        }
        js_comments(&t.end, "", &mut out);
    }
    out.join("\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_are_canonical() {
        assert_eq!(canon_value("{ [ 1 ,  2, ] }", false), "{[1, 2]}");
        assert_eq!(canon_value("{ f( \"a  b\" ) }", false), "{f(\"a  b\")}");
        assert_eq!(
            canon_value("{\n  // why\n  1\n}", true),
            "{\n  // why\n  1\n}"
        );
    }

    #[test]
    fn free_ids_count_up() {
        let taken = ["rect".to_string(), "rect-2".to_string()]
            .into_iter()
            .collect();
        assert_eq!(free_id("rect", &taken), "rect-3");
        assert_eq!(free_id("text", &taken), "text");
    }
}
