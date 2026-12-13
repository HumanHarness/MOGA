//! A TSX file of MOGA 1.0 as a tree, the way live sync carries it (docs/decisions/tsx-format.md#recommend), and the one
//! canonical layout it prints in. The same as core/tsx-tree.ts, byte for byte: every copy prints the same tree to the
//! same bytes, whichever side prints it (test/format-wasm.test.ts checks the two agree on every TSX file in the repo).

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// One element: its id (unique among its siblings), its tag, each attribute's value as canonical source text
/// (`"text"` or `{expression}`) in the order written, the comment lines right above it, its children, and the comment
/// lines after its last child.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct El {
    pub id: String,
    pub tag: String,
    pub attrs: Map<String, Value>,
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
pub(crate) fn some(v: Vec<String>) -> Option<Vec<String>> {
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

fn attr_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

/// Attributes print in one fixed order: id first, then by name (as JavaScript sorts strings, by UTF-16 units).
fn attr_list(e: &El) -> Vec<String> {
    let mut keys: Vec<&String> = e.attrs.keys().collect();
    keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    std::iter::once(format!("id=\"{}\"", e.id))
        .chain(
            keys.into_iter()
                .map(|k| format!("{k}={}", attr_text(&e.attrs[k]))),
        )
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
                .map(attr_text)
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

/// The file's bytes: the same tree always prints the same.
pub fn print(t: &Tree) -> String {
    let mut out: Vec<String> = vec![];
    for x in t.tops.iter().filter(|x| x.id.starts_with("import:")) {
        js_comments(&x.lead, "", &mut out);
        out.push(x.src.clone());
    }
    for x in t.tops.iter().filter(|x| !x.id.starts_with("import:")) {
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
