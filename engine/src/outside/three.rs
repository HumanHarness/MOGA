//! The three.js MOGA ships, for the pages a browser draws (cef.rs): a page imports `three` and `three/addons/…` by name
//! with nothing to bring in, and what is read is MOGA's own copy, not the network's. The browser version does the same
//! in runtime/page-files.ts (`mapped`).

use super::domains::OWN;
use std::path::{Path, PathBuf};

/// The names a page has with no import map of its own, and the files in the package they are.
const NAMES: [(&str, &str); 2] = [
    ("three", "build/three.module.js"),
    ("three/addons/", "examples/jsm/"),
];

/// The file in the package that `url` names, when it is one of MOGA's addresses for it.
pub(crate) fn file_of(url: &str) -> Option<&str> {
    let file = OWN.iter().find_map(|own| url.strip_prefix(own))?;
    let file = file.split(['?', '#']).next()?;
    // Chromium has made the address plain: a name with a step up or a drive in it is none of the package's
    let plain = |part: &str| !part.is_empty() && part != ".." && !part.contains(['\\', ':']);
    file.split('/').all(plain).then_some(file)
}

/// Where `file` of the package is, in the package's folder; None for one it does not have.
pub(crate) fn path_of(package: &Path, file: &str) -> Option<PathBuf> {
    // name by name: Windows finds no file by a long path (`\\?\`) with a `/` in it
    let path: PathBuf = package
        .iter()
        .chain(file.split('/').map(AsRef::as_ref))
        .collect();
    path.is_file().then_some(path)
}

pub(crate) fn mime_type(file: &str) -> &'static str {
    match file.rsplit_once('.').map(|(_, e)| e) {
        Some("js") => "text/javascript",
        Some("wasm") => "application/wasm",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}

/// The page's document with an import map of MOGA's names before all else in it, without those its own maps name: the
/// first map to name a module has it, and only a script can name one before the page's are read. As it is when the
/// page's maps name them all.
pub(crate) fn with_names(html: Vec<u8>) -> Vec<u8> {
    // in UTF-16 no ASCII could be put in
    if html.starts_with(&[0xfe, 0xff]) || html.starts_with(&[0xff, 0xfe]) {
        return html;
    }
    let (at, named) = read(&html);
    let own: serde_json::Map<_, _> = (NAMES.iter())
        .filter(|(name, _)| {
            !(named.iter()).any(|n| n == name || (n.ends_with('/') && name.starts_with(n.as_str())))
        })
        .map(|(name, file)| (name.to_string(), format!("{}{file}", OWN[0]).into()))
        .collect();
    if own.is_empty() {
        return html;
    }
    let map = serde_json::json!({ "imports": own });
    let mut out = html;
    let map = format!(r#"<script type="importmap">{map}</script>"#);
    out.splice(at..at, map.into_bytes());
    out
}

/// Where the first thing in the document's head goes, and the names its import maps give. The document is read as a
/// browser cuts it into tags: what is in a comment, a script or a style sheet is none.
fn read(html: &[u8]) -> (usize, Vec<String>) {
    let find = |what: &[u8], from: usize| {
        let rest = html.get(from..)?;
        let is = |w: &[u8]| w.eq_ignore_ascii_case(what);
        rest.windows(what.len()).position(is).map(|i| from + i)
    };
    let mut first = if html.starts_with(&[0xef, 0xbb, 0xbf]) {
        3
    } else {
        0
    };
    let (mut head, mut named, mut at) = (false, vec![], first);
    while let Some(open) = find(b"<", at) {
        let rest = &html[open..];
        if rest.starts_with(b"<!--") {
            // `<!-->` is a whole comment
            let Some(end) = find(b"-->", open + 2) else {
                break;
            };
            at = end + 3;
            continue;
        }
        let Some(next) = rest.get(1) else { break };
        if !next.is_ascii_alphabetic() {
            if !matches!(next, b'!' | b'?' | b'/') {
                at = open + 1;
                continue;
            }
            let Some(end) = find(b">", open) else { break };
            at = end + 1;
            if *next == b'!' && !head {
                first = at;
            }
            continue;
        }
        let Some((name, kind, end)) = tag(html, open + 1) else {
            break;
        };
        at = end;
        if !head {
            head = name != "html";
            if name == "html" || name == "head" {
                first = end;
            }
        }
        // what is in these is text to the end of the element
        let text = [
            "script", "style", "textarea", "title", "noscript", "iframe", "xmp",
        ];
        if text.contains(&name.as_str()) {
            let Some(close) = find(format!("</{name}").as_bytes(), end) else {
                break;
            };
            if name == "script" && kind.trim().eq_ignore_ascii_case("importmap") {
                let map: serde_json::Value =
                    serde_json::from_slice(&html[end..close]).unwrap_or_default();
                named.extend(
                    map["imports"]
                        .as_object()
                        .into_iter()
                        .flatten()
                        .map(|(k, _)| k.clone()),
                );
            }
            at = close;
        }
    }
    (first, named)
}

/// The start tag whose name begins at `at`: its name in lower case, its `type`, and where it ends. None for one the
/// document ends in.
fn tag(html: &[u8], mut at: usize) -> Option<(String, String, usize)> {
    let take = |at: &mut usize, stop: &dyn Fn(u8) -> bool| -> Option<String> {
        let from = *at;
        while !stop(*html.get(*at)?) {
            *at += 1;
        }
        Some(String::from_utf8_lossy(&html[from..*at]).into_owned())
    };
    let space = |b: u8| b.is_ascii_whitespace();
    let name = take(&mut at, &|b| space(b) || b == b'/' || b == b'>')?.to_ascii_lowercase();
    let mut kind = None;
    loop {
        take(&mut at, &|b| !space(b) && b != b'/')?;
        if html[at] == b'>' {
            return Some((name, kind.unwrap_or_default(), at + 1));
        }
        // an attribute may begin with `=`, which is then of its name
        let from = at;
        at += 1;
        take(&mut at, &|b| space(b) || matches!(b, b'/' | b'>' | b'='))?;
        let attribute = &html[from..at];
        take(&mut at, &|b| !space(b))?;
        let mut value = String::new();
        if html[at] == b'=' {
            at += 1;
            take(&mut at, &|b| !space(b))?;
            value = match html[at] {
                quote @ (b'"' | b'\'') => {
                    at += 1;
                    let value = take(&mut at, &|b| b == quote)?;
                    at += 1;
                    value
                }
                _ => take(&mut at, &|b| space(b) || b == b'>')?,
            };
        }
        // the first of two is the one a browser takes
        if attribute.eq_ignore_ascii_case(b"type") {
            kind.get_or_insert(value);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What MOGA's map names in `html`, and what stands before it; None when there is none.
    fn given(html: &str) -> Option<(Vec<String>, String)> {
        let out = String::from_utf8(with_names(html.into())).unwrap();
        if out == html {
            return None;
        }
        let open = r#"<script type="importmap">"#;
        let at = (0..=html.len())
            .find(|&i| {
                html.is_char_boundary(i)
                    && out.starts_with(&html[..i])
                    && out[i..].starts_with(&format!(r#"{open}{{"imports":{{"three"#))
                    && out.ends_with(&html[i..])
            })
            .unwrap_or_else(|| panic!("{out}"));
        let map = &out[at + open.len()..out.len() - (html.len() - at) - "</script>".len()];
        let map: serde_json::Value = serde_json::from_str(map).unwrap();
        let names = map["imports"].as_object().unwrap().keys().cloned();
        Some((names.collect(), html[..at].to_owned()))
    }

    #[test]
    fn a_page_is_given_the_names_its_own_import_maps_do_not_have() {
        let all = || vec!["three".to_owned(), "three/addons/".to_owned()];
        let map = |imports: &str| {
            format!(r#"<script type="importmap">{{"imports":{{{imports}}}}}</script>"#)
        };
        for (html, names) in [
            ("<p>no head</p>".to_owned(), Some(all())),
            (map(r#""gsap":"./gsap.js""#), Some(all())),
            (map(r#""three":"./three.js""#), Some(vec![all()[1].clone()])),
            (map(r#""three/":"./three/""#), Some(vec![all()[0].clone()])),
            (map(r#""three/addons/a.js":"./a.js""#), Some(all())),
            (map(r#""three":"./t.js","three/addons/":"./a/""#), None),
            // two maps, written as HTML lets them be
            (
                r#"<SCRIPT data-a='>' Type = importmap >{"imports":{"three":"./t.js"}}</SCRIPT ><script defer type=" ImportMap ">{"imports":{"three/addons/":"./a/"}}</script>"#.to_owned(),
                None,
            ),
            // none of these is a map of the page's
            (format!("<!-- {} -->", map(r#""three":"./t.js""#)), Some(all())),
            (format!("<script>`{}</script>", map(r#""three":"./t.js""#).replace("</script>", "`")), Some(all())),
            (r#"<script type="importmap">{"imports":</script>"#.to_owned(), Some(all())),
            (r#"<script type="importmap">{"imports":{"three":"./t.js"}}"#.to_owned(), Some(all())),
        ] {
            assert_eq!(given(&html).map(|g| g.0), names, "{html}");
        }
    }

    #[test]
    fn the_names_come_first_in_the_head() {
        for (before, after) in [
            ("", "<p>words</p>"),
            ("\u{feff}<!doctype html>", "<meta charset=utf-8>"),
            ("<!doctype html>\n<html lang=\"zh\">", "\n<body>三</body>"),
            (
                "<!-- <head> --><!doctype html><html><HEAD class='a>b'>",
                "<script>1 < 2</script></head>",
            ),
            ("text < more <head>", ""),
        ] {
            let html = format!("{before}{after}");
            assert_eq!(given(&html).unwrap().1, before, "{html}");
        }
        let wide: Vec<u8> = "\u{feff}<p>"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert_eq!(with_names(wide.clone()), wide);
    }

    /// Whatever a page's bytes are, they are all still there.
    #[test]
    fn a_broken_document_keeps_every_byte_monkey() {
        let parts = [
            "<",
            ">",
            "</",
            "<!",
            "<!--",
            "-->",
            "script",
            " type=",
            "importmap",
            "\"",
            "'",
            "=",
            "/",
            " ",
            "head",
            "<html>",
            "<style>",
            "{\"imports\":{\"three\":1}}",
            "三",
            "\0",
        ];
        let mut state = 7u64;
        for _ in 0..20_000 {
            let mut html = String::new();
            for _ in 0..12 {
                state = state
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                html += parts[(state >> 33) as usize % parts.len()];
            }
            given(&html);
        }
    }

    #[test]
    fn only_a_file_of_the_package_is_read_from_it() {
        for own in OWN {
            let file = |rest: &str| file_of(&format!("{own}{rest}")).map(str::to_owned);
            assert_eq!(
                file("build/three.module.js?a#b").as_deref(),
                Some("build/three.module.js")
            );
            for none in [
                "",
                "../a.js",
                "build/",
                "build//a.js",
                "c:/a.js",
                "a\\..\\b.js",
            ] {
                assert_eq!(file(none), None, "{none}");
            }
        }
        assert_eq!(
            file_of("https://cdn.jsdelivr.net/npm/three@0.1.0/build/three.module.js"),
            None
        );
    }
}
