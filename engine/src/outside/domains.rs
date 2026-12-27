//! The domains a project lets its `<Html>` pages read files from: its moga.json's `pageDomains`
//! (docs/web-page-capture.md), so what a page reads is written where whoever opens the project can see it. The same
//! rules as the browser version's (core/page-domains.ts); engine/fixture/outside/domains.json tests both.

use std::path::Path;

/// What the list is hashed as, beside a page's files (cache.rs; ops/page-frames.ts says the same): no file has this
/// name on Windows, and MOGA makes none.
pub(crate) const HASHED_AS: &str = ":page-domains";
/// How many a project may name.
const MOST: usize = 50;
/// The three.js MOGA ships, which its own pages name by these addresses: read whatever the project says. The browser
/// version reads its own copy (runtime/page-files.ts), and so does this one (three.rs).
#[cfg(any(feature = "cef", test))]
pub(crate) const OWN: [&str; 2] = [
    "https://cdn.jsdelivr.net/npm/three@0.187.0/",
    "https://unpkg.com/three@0.187.0/",
];

/// The domains the project in `dir` names, each once and in order; none when it has no moga.json that can be read.
pub(crate) fn of_project(dir: &Path) -> Vec<String> {
    std::fs::read_to_string(dir.join("moga.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .map(|config| in_config(&config))
        .unwrap_or_default()
}

fn in_config(config: &serde_json::Value) -> Vec<String> {
    let mut all: Vec<String> = (config["pageDomains"].as_array().into_iter().flatten())
        .take(MOST)
        .filter_map(|d| d.as_str())
        .filter(|d| public(d))
        .map(str::to_owned)
        .collect();
    all.sort();
    all.dedup();
    all
}

/// Whether a host, as an address has it once parsed, is on the public web: a name with a dot that is not a private
/// network's, or four numbers that are not one's.
fn public(host: &str) -> bool {
    let plain = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit() || b"-._".contains(&b);
    let labels: Vec<_> = host.split('.').collect();
    if labels.len() < 2 || !host.bytes().all(plain) || labels.iter().any(|l| l.is_empty()) {
        return false;
    }
    if let Ok(ip) = host.parse::<std::net::Ipv4Addr>() {
        return !matches!(
            ip.octets(),
            [0 | 10 | 127 | 224.., ..]
                | [100, 64..128, ..]
                | [169, 254, ..]
                | [172, 16..32, ..]
                | [192, 0 | 168, ..]
                | [198, 18 | 19, ..]
        );
    }
    // a last label in numbers is an address in another form, which a parsed one never has
    let last = labels[labels.len() - 1];
    let private = [
        "localhost",
        "local",
        "internal",
        "intranet",
        "lan",
        "home",
        "corp",
        "test",
        "invalid",
    ];
    !last.as_bytes()[0].is_ascii_digit()
        && !private.contains(&last)
        && !host.ends_with(".home.arpa")
}

/// Why a page may not read the address `url` (as Chromium parsed it), or None when its project lets it.
#[cfg(any(feature = "cef", test))]
pub(crate) fn refused(url: &str, domains: &[String]) -> Option<String> {
    if OWN.iter().any(|own| url.starts_with(own)) {
        return None;
    }
    let host = url.strip_prefix("https://").and_then(|rest| {
        let authority = rest.split(['/', '?', '#']).next()?;
        let host = authority
            .split_once(':')
            .map_or(authority, |(host, _)| host);
        let host = host.strip_suffix('.').unwrap_or(host);
        // one with a user in it, or a v6 address, is no public one
        (!authority.contains(['@', '[']) && public(host)).then_some(host)
    });
    let Some(host) = host else {
        return Some("a page's files come from its project or from a public https address".into());
    };
    (!domains.iter().any(|d| d == host)).then(|| {
        format!(
            "this project does not let its pages read from {host}. If you trust it, add {host} in 工程设置 (Project settings; operation page_domains), or copy the file into the project"
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The addresses both hosts are held to (test/page-domains.test.ts reads the same file).
    #[test]
    fn a_page_reads_only_from_the_domains_its_project_names() {
        let cases: serde_json::Value =
            serde_json::from_str(include_str!("../../fixture/outside/domains.json")).unwrap();
        assert_eq!(
            serde_json::json!(in_config(&cases["config"])),
            cases["domains"]
        );
        let domains = in_config(&cases["config"]);
        for (url, may) in cases["addresses"].as_object().unwrap() {
            let why = refused(url, &domains);
            assert_eq!(why.is_none(), may == true, "{url}: {why:?}");
            if let Some(domain) = may.as_str() {
                assert!(
                    why.unwrap().contains(&format!("read from {domain}.")),
                    "{url}"
                );
            }
        }
    }

    #[test]
    fn the_three_js_moga_ships_is_the_one_let_through() {
        let package: serde_json::Value =
            serde_json::from_str(include_str!("../../../package.json")).unwrap();
        let find = |of: &str| package[of]["three"].as_str().map(str::to_owned);
        let version = find("dependencies")
            .or_else(|| find("devDependencies"))
            .unwrap();
        assert!(
            OWN.iter()
                .all(|o| o.ends_with(&format!("three@{version}/")))
        );
        // a page that imports it by name holds no version of its own
        assert!(super::super::FRAME_VERSION.ends_with(&format!(" three@{version}")));
    }
}
