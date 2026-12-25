//! A web page used as a picture source (an `Html` element), read as source text without running it: the parameters
//! it declares in its one `application/moga+json` block, and what in it cannot be exact
//! (docs/decisions/html-pages.md). Pure, so the checker reads a page the same way everywhere, with no browser.
//!
//! Spans are byte ranges in the page's own text; the checker reports them against the page's file.

use std::collections::BTreeMap;

/// A parameter's kind, as the TSX `params` shape names it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ParamType {
    Number,
    Color,
    String,
}

/// A parameter's default: a number for a `number`, text for a `color` (hex or token) or a `string`.
#[derive(Clone, Debug, PartialEq)]
pub enum ParamValue {
    Num(f64),
    Text(String),
}

/// One parameter a page declares.
#[derive(Clone, Debug, PartialEq)]
pub struct PageParam {
    pub ty: ParamType,
    pub default: ParamValue,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub group: Option<String>,
    pub label: Option<String>,
    /// words a person reads, translated through the project's `locales/`
    pub translate: bool,
}

/// How bad a page issue is, as the checker's severities.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Severity {
    Error,
    Warn,
    Review,
}

/// Something to say about a page: a stable code (`html/block`, `html/network`, `html/clock`), how bad, what is
/// wrong, how to fix it, and where in the page.
#[derive(Clone, Debug, PartialEq)]
pub struct PageIssue {
    pub code: &'static str,
    pub severity: Severity,
    pub message: String,
    pub fix: String,
    pub span: (usize, usize),
}

/// The parameters a page declares, by name, and what is wrong with its block.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PageParams {
    pub params: BTreeMap<String, PageParam>,
    pub issues: Vec<PageIssue>,
}

const SHAPE: &str = r#"Write it as {"params": {"name": {"type": "number", "default": 1}}}."#;

/// Each `<script type="application/moga+json">` in the page: the span of its content.
fn blocks(html: &str) -> Vec<(usize, usize)> {
    let lower = html.to_ascii_lowercase();
    let mut out = vec![];
    let mut at = 0;
    while let Some(i) = lower[at..].find("<script") {
        let open = at + i;
        let Some(close) = lower[open..].find('>').map(|k| open + k) else {
            break;
        };
        let tag: String = lower[open..close]
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect();
        let body = close + 1;
        let end = lower[body..]
            .find("</script")
            .map(|k| body + k)
            .unwrap_or(html.len());
        if tag.contains("type=\"application/moga+json\"")
            || tag.contains("type='application/moga+json'")
        {
            out.push((body, end));
        }
        at = end.max(body);
    }
    out
}

fn is_name(s: &str) -> bool {
    let mut c = s.chars();
    matches!(c.next(), Some(f) if f.is_ascii_alphabetic() || f == '_' || f == '$')
        && c.all(|x| x.is_ascii_alphanumeric() || x == '_' || x == '$')
}

/// Whether text is a colour a page takes: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or a token reference.
pub fn is_page_color(s: &str) -> bool {
    if let Some(hex) = s.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.chars().all(|c| c.is_ascii_hexdigit());
    }
    s.len() > 2
        && s.starts_with('{')
        && s.ends_with('}')
        && s[1..s.len() - 1]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

/// The parameters a page declares, and its block's errors. A page with no block declares none.
pub fn page_params(html: &str) -> PageParams {
    let mut out = PageParams::default();
    let found = blocks(html);
    let Some(&(from, to)) = found.first() else {
        return out;
    };
    let bad = |out: &mut PageParams, message: String, fix: &str| {
        out.issues.push(PageIssue {
            code: "html/block",
            severity: Severity::Error,
            message,
            fix: fix.to_string(),
            span: (from, to),
        })
    };
    if found.len() > 1 {
        let (f2, t2) = found[1];
        out.issues.push(PageIssue {
            code: "html/block",
            severity: Severity::Error,
            message: format!("the page has {} parameter blocks", found.len()),
            fix: "Keep one <script type=\"application/moga+json\"> and put every parameter in it."
                .into(),
            span: (f2, t2),
        });
    }
    let json: serde_json::Value = match serde_json::from_str(&html[from..to]) {
        Ok(v) => v,
        Err(e) => {
            bad(
                &mut out,
                format!("its parameter block is not JSON ({e})"),
                SHAPE,
            );
            return out;
        }
    };
    let Some(declared) = json
        .as_object()
        .and_then(|o| o.get("params"))
        .and_then(|p| p.as_object())
    else {
        bad(
            &mut out,
            "its parameter block has no \"params\" object".into(),
            SHAPE,
        );
        return out;
    };
    for (name, raw) in declared {
        if !is_name(name) {
            bad(
                &mut out,
                format!("parameter \"{name}\" is not a JavaScript name"),
                "Use letters, digits, _ or $, not starting with a digit (ringCount, not ring-count).",
            );
            continue;
        }
        let Some(p) = raw.as_object() else {
            bad(
                &mut out,
                format!("parameter \"{name}\" is not an object"),
                SHAPE,
            );
            continue;
        };
        let ty = match p.get("type").and_then(|t| t.as_str()) {
            Some("number") => ParamType::Number,
            Some("color") => ParamType::Color,
            Some("string") => ParamType::String,
            _ => {
                bad(
                    &mut out,
                    format!("parameter \"{name}\" has no type number, color or string"),
                    "Give it \"type\": \"number\", \"color\" or \"string\".",
                );
                continue;
            }
        };
        let takes: &[&str] = match ty {
            ParamType::Number => &["type", "default", "min", "max", "group", "label"],
            ParamType::Color => &["type", "default", "group", "label"],
            ParamType::String => &["type", "default", "group", "label", "translate"],
        };
        let extra: Vec<&str> = p
            .keys()
            .map(|k| k.as_str())
            .filter(|k| !takes.contains(k))
            .collect();
        let kind = match ty {
            ParamType::Number => "number",
            ParamType::Color => "color",
            ParamType::String => "string",
        };
        if !extra.is_empty() {
            bad(
                &mut out,
                format!(
                    "parameter \"{name}\" has fields a {kind} does not take: {}",
                    extra.join(", ")
                ),
                &format!("A {kind} takes {}.", takes.join(", ")),
            );
        }
        let text = |out: &mut PageParams, k: &str| match p.get(k) {
            None => None,
            Some(serde_json::Value::String(s)) => Some(s.clone()),
            Some(_) => {
                bad(
                    out,
                    format!("parameter \"{name}\"'s {k} is not a string"),
                    "Write it as a string.",
                );
                None
            }
        };
        let group = text(&mut out, "group");
        let label = text(&mut out, "label");
        let translate = match p.get("translate") {
            Some(serde_json::Value::Bool(b)) => *b,
            None => false,
            Some(_) => {
                bad(
                    &mut out,
                    format!("parameter \"{name}\"'s translate is not true or false"),
                    "Write \"translate\": true.",
                );
                false
            }
        } && ty == ParamType::String;
        let (default, min, max) = match ty {
            ParamType::Number => {
                let range = |k: &str| p.get(k).map(|v| v.as_f64());
                let (lo, hi) = (range("min"), range("max"));
                if matches!(lo, Some(None)) || matches!(hi, Some(None)) {
                    bad(
                        &mut out,
                        format!("parameter \"{name}\"'s min or max is not a number"),
                        "Write min and max as numbers.",
                    );
                    continue;
                }
                let (lo, hi) = (lo.flatten(), hi.flatten());
                if let (Some(a), Some(b)) = (lo, hi)
                    && a > b
                {
                    bad(
                        &mut out,
                        format!("parameter \"{name}\"'s min {a} is above its max {b}"),
                        "Swap them.",
                    );
                }
                let Some(d) = p.get("default").and_then(|v| v.as_f64()) else {
                    bad(
                        &mut out,
                        format!("parameter \"{name}\" has no number default"),
                        "Give it \"default\": a number.",
                    );
                    continue;
                };
                if lo.is_some_and(|a| d < a) || hi.is_some_and(|b| d > b) {
                    bad(
                        &mut out,
                        format!("parameter \"{name}\"'s default {d} is outside its range"),
                        "Give it a default between min and max.",
                    );
                }
                (ParamValue::Num(d), lo, hi)
            }
            _ => {
                let d = p
                    .get("default")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                match d {
                    Some(s) if ty == ParamType::String || is_page_color(&s) => {
                        (ParamValue::Text(s), None, None)
                    }
                    _ => {
                        bad(
                            &mut out,
                            format!("parameter \"{name}\" has no {kind} default"),
                            if ty == ParamType::Color {
                                "Give it \"default\": a hex colour (\"#6750a4\") or a token (\"{md.sys.color.primary}\")."
                            } else {
                                "Give it \"default\": a string."
                            },
                        );
                        continue;
                    }
                }
            }
        };
        out.params.insert(
            name.clone(),
            PageParam {
                ty,
                default,
                min,
                max,
                group,
                label,
                translate,
            },
        );
    }
    out
}

/// Why a literal is not a value of this parameter (None: it is one). Expressions and keys are checked by what they
/// give, elsewhere.
pub fn param_value_issue(name: &str, p: &PageParam, v: &ParamValue) -> Option<String> {
    match (p.ty, v) {
        (ParamType::Number, ParamValue::Num(n)) => {
            if !n.is_finite() {
                Some(format!("param:{name} takes a number"))
            } else if p.min.is_some_and(|a| *n < a) {
                Some(format!(
                    "param:{name} is {n}, below its min {}",
                    p.min.unwrap()
                ))
            } else if p.max.is_some_and(|b| *n > b) {
                Some(format!(
                    "param:{name} is {n}, above its max {}",
                    p.max.unwrap()
                ))
            } else {
                None
            }
        }
        (ParamType::Number, _) => Some(format!("param:{name} takes a number")),
        (ParamType::Color, ParamValue::Text(s)) if is_page_color(s) => None,
        (ParamType::Color, _) => Some(format!("param:{name} takes a hex colour or a token")),
        (ParamType::String, ParamValue::Text(_)) => None,
        (ParamType::String, _) => Some(format!("param:{name} takes a string")),
    }
}

/// What comes right before a URL that makes it a load: an attribute, an import, a CSS url(), a fetch.
const LOADS: &[&str] = &[
    "src=", "href=", "data=", "poster=", "action=", "import", "import(", "from", "url(", "@import",
    "fetch(", "image(", "audio(",
];

/// Each `new <Name>(` in the page, with any space between.
fn news(html: &str, name: &str) -> Option<(usize, usize)> {
    let mut at = 0;
    while let Some(i) = html[at..].find(name) {
        let start = at + i;
        let end = start + name.len();
        let after = html[end..].trim_start();
        let before = html[..start].trim_end();
        if after.starts_with('(') && before.ends_with("new") {
            let b = before.len() - 3;
            if b == 0 || !html.as_bytes()[b - 1].is_ascii_alphanumeric() {
                return Some((b, end));
            }
        }
        at = end;
    }
    None
}

/// What in a page's source cannot be exact, and its parameter block's errors.
pub fn page_issues(html: &str) -> Vec<PageIssue> {
    let mut issues = page_params(html).issues;
    let lower = html.to_ascii_lowercase();
    let mut seen = std::collections::HashSet::new();
    for scheme in ["https://", "http://"] {
        let mut at = 0;
        while let Some(i) = lower[at..].find(scheme) {
            let start = at + i;
            at = start + scheme.len();
            if scheme == "http://" && lower[..start].ends_with('s') {
                continue;
            }
            // the last few characters before the URL, past its opening quote, without spaces
            let pre = lower[..start].trim_end_matches(['"', '\'', '`']).trim_end();
            let mut tail: Vec<char> = pre
                .chars()
                .rev()
                .take(24)
                .filter(|c| !c.is_whitespace())
                .collect();
            tail.reverse();
            let before: String = tail.into_iter().collect();
            if !LOADS.iter().any(|l| before.ends_with(l)) {
                continue;
            }
            let end = html[start..]
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '`' | ')' | '>'))
                .map(|k| start + k)
                .unwrap_or(html.len());
            let url = &html[start..end];
            if seen.insert(url.to_string()) {
                issues.push(PageIssue {
                    code: "html/network",
                    severity: Severity::Warn,
                    message: format!(
                        "the page loads {} over the network",
                        url.chars().take(80).collect::<String>()
                    ),
                    fix:
                        "Copy the file into the project and load it by a path relative to the page. A page reads from the web only at the domains its project names (page_domains)."
                            .into(),
                    span: (start, end),
                });
            }
        }
    }
    let real_time: [(&[&str], &str); 2] = [
        (
            &["Worker", "SharedWorker"],
            "starts a worker, whose timers and clock run in real time",
        ),
        (
            &["WebSocket", "EventSource", "RTCPeerConnection"],
            "opens a live connection, whose messages arrive in real time",
        ),
    ];
    let clock = |what: &str, span| {
        PageIssue {
        code: "html/clock",
        severity: Severity::Review,
        message: format!("the page {what}"),
        fix: "Work it out from moga.t in the page itself (in moga.onFrame), or record the data into the project and read it by t."
            .into(),
        span,
    }
    };
    for (names, what) in real_time {
        if let Some(span) = names.iter().filter_map(|n| news(html, n)).min() {
            issues.push(clock(what, span));
        }
    }
    if let Some(i) = html.find("navigator.mediaDevices") {
        issues.push(clock(
            "reads a camera or microphone live",
            (i, i + "navigator.mediaDevices".len()),
        ));
    }
    issues
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEMPLATE: &str = include_str!("../../../skills/html-page/template.html");

    fn codes(html: &str) -> Vec<&'static str> {
        page_issues(html).iter().map(|i| i.code).collect()
    }

    #[test]
    fn the_template_declares_its_parameters_and_is_clean() {
        let p = page_params(TEMPLATE);
        assert!(p.issues.is_empty(), "{:?}", p.issues);
        assert_eq!(p.params["color"].ty, ParamType::Color);
        assert_eq!(p.params["spin"].default, ParamValue::Num(1.0));
        assert!(page_issues(TEMPLATE).is_empty());
    }

    #[test]
    fn a_page_with_no_block_declares_nothing_and_is_fine() {
        assert_eq!(page_params("<div></div>"), PageParams::default());
    }

    #[test]
    fn a_block_is_read_whatever_its_quotes_and_spaces() {
        let html = "<script  TYPE = 'application/moga+json' >{\"params\":{\"a\":{\"type\":\"string\",\"default\":\"x\"}}}</script>";
        let p = page_params(html);
        assert!(p.issues.is_empty());
        assert_eq!(p.params["a"].default, ParamValue::Text("x".into()));
    }

    #[test]
    fn a_bad_block_says_what_is_wrong_and_keeps_the_good_parameters() {
        let html = r##"<script type="application/moga+json">{"params": {
            "ok": {"type": "number", "default": 2, "min": 0, "max": 4},
            "ring-count": {"type": "number", "default": 1},
            "hue": {"type": "color", "default": "red"},
            "far": {"type": "number", "default": 9, "max": 4},
            "odd": {"type": "string", "default": "x", "min": 1},
            "what": {"type": "vector", "default": 1}
        }}</script>"##;
        let p = page_params(html);
        assert_eq!(p.params.keys().collect::<Vec<_>>(), ["far", "odd", "ok"]);
        let says: Vec<&str> = p.issues.iter().map(|i| i.message.as_str()).collect();
        assert_eq!(p.issues.len(), 5, "{says:?}");
        assert!(
            says.iter()
                .any(|m| m.contains("\"ring-count\" is not a JavaScript name"))
        );
        assert!(
            says.iter()
                .any(|m| m.contains("\"hue\" has no color default"))
        );
        assert!(
            says.iter()
                .any(|m| m.contains("default 9 is outside its range"))
        );
        assert!(
            says.iter()
                .any(|m| m.contains("\"odd\" has fields a string does not take: min"))
        );
        assert!(says.iter().any(|m| m.contains("\"what\" has no type")));
        assert!(
            p.issues
                .iter()
                .all(|i| i.code == "html/block" && &html[i.span.0..i.span.1] != "")
        );
    }

    #[test]
    fn two_blocks_or_bad_json_are_errors() {
        let one = r#"<script type="application/moga+json">{"params":{}}</script>"#;
        assert_eq!(codes(&format!("{one}{one}")), ["html/block"]);
        assert_eq!(
            codes(r#"<script type="application/moga+json">{params:}</script>"#),
            ["html/block"]
        );
        assert_eq!(
            codes(r#"<script type="application/moga+json">[1]</script>"#),
            ["html/block"]
        );
    }

    #[test]
    fn literals_are_checked_against_their_parameter() {
        let p = page_params(
            r##"<script type="application/moga+json">{"params":{"n":{"type":"number","default":1,"max":2},"c":{"type":"color","default":"#fff"}}}</script>"##,
        )
        .params;
        assert_eq!(param_value_issue("n", &p["n"], &ParamValue::Num(1.5)), None);
        assert_eq!(
            param_value_issue("n", &p["n"], &ParamValue::Num(3.0)).unwrap(),
            "param:n is 3, above its max 2"
        );
        assert!(param_value_issue("n", &p["n"], &ParamValue::Text("1".into())).is_some());
        assert_eq!(
            param_value_issue(
                "c",
                &p["c"],
                &ParamValue::Text("{md.sys.color.primary}".into())
            ),
            None
        );
        assert!(param_value_issue("c", &p["c"], &ParamValue::Text("blue".into())).is_some());
    }

    #[test]
    fn loads_over_the_network_are_flagged_and_other_urls_are_not() {
        let html = r#"<svg xmlns="http://www.w3.org/2000/svg"></svg>
            <a>see https://example.com in the text</a>
            <script src="https://cdn.example.com/three.js"></script>
            <script type="module">import * as T from 'https://esm.sh/three'; fetch( "https://api.example.com/x");</script>
            <style>.a { background: url(https://img.example.com/a.png) }</style>"#;
        let found: Vec<String> = page_issues(html)
            .iter()
            .map(|i| html[i.span.0..i.span.1].to_string())
            .collect();
        assert_eq!(
            found,
            [
                "https://cdn.example.com/three.js",
                "https://esm.sh/three",
                "https://api.example.com/x",
                "https://img.example.com/a.png"
            ]
        );
    }

    #[test]
    fn real_time_sources_are_flagged_once_each() {
        let html = "const w = new Worker('w.js'); const s = new  WebSocket('ws://x'); new EventSource('/e'); Workers();";
        let issues = page_issues(html);
        assert_eq!(
            issues.iter().map(|i| i.code).collect::<Vec<_>>(),
            ["html/clock", "html/clock"]
        );
        assert_eq!(&html[issues[0].span.0..issues[0].span.1], "new Worker");
        assert_eq!(&html[issues[1].span.0..issues[1].span.1], "new  WebSocket");
        assert!(
            page_issues("requestAnimationFrame(draw); setTimeout(f, 10); Date.now()").is_empty()
        );
    }
}
