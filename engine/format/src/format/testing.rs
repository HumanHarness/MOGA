//! What a test writes in one text where a film is several files: `<Part id="card" x={100}>…</Part>` is what it holds,
//! in a component of its own, placed with those attributes. Included by the tests in `tests/` too.
// each of the tests that include it takes what it needs
#![allow(dead_code)]
use std::collections::HashMap;

/// The film's files: `main.tsx`, and one for each part.
pub fn files(source: &str) -> HashMap<String, String> {
    expand([("main.tsx", source)])
}

/// What `compile_files` makes of `source` and its parts.
pub fn through<O>(
    source: &str,
    compile_files: fn(&str, &dyn Fn(&str) -> Option<String>) -> O,
) -> O {
    let files = files(source);
    compile_files("main.tsx", &|p| files.get(p).cloned())
}

/// These files, and one for each part in them, in the folder of the file it is in.
pub fn expand<'a>(
    written: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> HashMap<String, String> {
    let mut files = HashMap::new();
    let mut parts = 0;
    for (path, source) in written {
        let folder = path.rfind('/').map_or("", |i| &path[..=i]);
        let mut text = source.to_owned();
        let imports: Vec<&str> = source
            .lines()
            .filter(|l| l.starts_with("import "))
            .collect();
        // the last to open holds no other
        while let Some(open) = text.rfind("<Part ") {
            let head = open + tag_end(&text[open..]);
            let attrs = text[open + "<Part ".len()..head].to_owned();
            // the engine's own (`masks`), written nowhere
            let attrs = match masked(&attrs) {
                Some((_, said)) => attrs.replacen(&format!("mask=\"{said}\""), "", 1),
                None => attrs,
            };
            let (attrs, body, end) = match attrs.strip_suffix('/') {
                Some(attrs) => (attrs.to_owned(), String::new(), head + 1),
                None => {
                    let close = head + text[head..].find("</Part>").expect("a <Part> is closed");
                    let body = text[head + 1..close].to_owned();
                    (attrs, body, close + "</Part>".len())
                }
            };
            let name = format!("Part{parts}");
            parts += 1;
            files.insert(format!("{folder}{name}.tsx"), part(&body, &imports));
            text.replace_range(open..end, &format!("<{name} {attrs} />"));
        }
        files.insert(path.to_owned(), with_imports(&text));
    }
    files
}

/// A component that draws `body`, in a folder when it is several elements, with what it uses of its file's imports.
fn part(body: &str, imports: &[&str]) -> String {
    let body = body.trim();
    let drawn = match elements(body) {
        1 => body.to_owned(),
        _ => format!("<Group id=\"root\">{body}</Group>"),
    };
    let used: String = imports
        .iter()
        .filter(|l| {
            let name = l.split_whitespace().nth(1).unwrap_or_default();
            body.contains(&format!("<{name} "))
        })
        .map(|l| format!("{l}\n"))
        .collect();
    with_imports(&format!("{used}export default () => ({drawn});"))
}

/// How many elements stand side by side in `body`.
fn elements(body: &str) -> usize {
    let (mut braces, mut open, mut count) = (0, 0, 0);
    let bytes = body.as_bytes();
    for (i, b) in bytes.iter().enumerate() {
        match b {
            b'{' => braces += 1,
            b'}' => braces -= 1,
            _ if braces > 0 => {}
            b'<' if bytes[i + 1] == b'/' => open -= 1,
            b'<' => {
                count += usize::from(open == 0);
                open += 1;
            }
            b'>' if bytes[i - 1] == b'/' => open -= 1,
            _ => {}
        }
    }
    count
}

/// Where the tag `text` is in ends.
fn tag_end(text: &str) -> usize {
    let mut depth = 0;
    text.find(|c| {
        depth += (c == '{') as i32 - (c == '}') as i32;
        c == '>' && depth == 0
    })
    .expect("a <Part> ends its tag")
}

/// The id and mask of a part whose first element masks the rest, as the engine holds what a `matte` draws.
fn masked(attrs: &str) -> Option<(String, String)> {
    let said = |name: &str| {
        let from = attrs.find(&format!("{name}=\""))? + name.len() + 2;
        Some(attrs[from..].split('"').next()?.to_owned())
    };
    Some((said("id")?, said("mask")?))
}

/// Each part of `source` whose first element masks the rest, and how.
pub fn masks(source: &str) -> Vec<(String, String)> {
    source
        .split("<Part ")
        .skip(1)
        .filter_map(|p| masked(&p[..tag_end(p)]))
        .collect()
}

/// The parts `source` places, imported.
fn with_imports(source: &str) -> String {
    let mut imports = String::new();
    for (at, _) in source.match_indices("<Part") {
        let name: String = source[at + 1..]
            .chars()
            .take_while(char::is_ascii_alphanumeric)
            .collect();
        imports += &format!("import {name} from \"./{name}.tsx\";\n");
    }
    imports + source
}
