//! Subtitle files (`.srt`, `.vtt`, `.ass`, `.ssa`) read into cues and cues written back out, through craft-captions
//! (storytold/craft-libs), for captions on the timeline (ops/registry/captions.ts, docs/decisions/media.md#captions).
//! JSON in and out, seconds as numbers, so the TypeScript side never parses a subtitle format itself. Only the three
//! readers and two writers are called by name, never craft-captions' `parse`/`write` over every format it has: those
//! would link its TTML, SCC, MCC and STL code into the web's Wasm too (540 KB more, 158 KB gzipped).
//!
//! A cue's text is plain: inline `<i>`, `<b>` and `<u>` are taken out, as a `<Text>` has no runs, and the answer counts
//! the cues that lost them. ASS and SSA keep their look in styles and override tags (fonts, colours, outlines,
//! positions, moves, karaoke), which MOGA's captions do not take, so a file of theirs is read as words and times only and
//! the answer says so.

use craft_captions::time::{TICKS_PER_SECOND, Tick};
use craft_captions::{Cue, Document, MAX_INPUT};
use serde::{Deserialize, Serialize};

/// The formats MOGA reads, by file extension.
pub const EXTENSIONS: [&str; 4] = ["srt", "vtt", "ass", "ssa"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Line {
    /// seconds
    pub start: f64,
    pub end: f64,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub speaker: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct Read {
    /// the format read: srt, vtt or ass
    pub format: &'static str,
    pub cues: Vec<Line>,
    /// what the reader skipped, in its words
    pub warnings: Vec<String>,
    /// how many cues had inline markup (italic, bold, underline) taken out
    pub markup: usize,
    /// the file's own look (ASS and SSA styles and override tags) was not read
    pub styles: bool,
}

fn seconds(t: Tick) -> f64 {
    t.0 as f64 / TICKS_PER_SECOND as f64
}

fn ticks(s: f64) -> Tick {
    Tick((s * TICKS_PER_SECOND as f64).round() as i64)
}

/// The format of a file: its bytes when they say (`WEBVTT`, an ASS or SSA section), else its extension.
fn format_of(text: &str, ext: &str) -> Option<&'static str> {
    let head = text.trim_start_matches('\u{feff}').trim_start();
    if head.starts_with("WEBVTT") {
        return Some("vtt");
    }
    if head.starts_with("[Script Info]") || text.contains("\n[Events]") {
        return Some("ass");
    }
    match ext.trim_start_matches('.').to_ascii_lowercase().as_str() {
        "srt" => Some("srt"),
        "vtt" => Some("vtt"),
        "ass" | "ssa" => Some("ass"),
        _ => None,
    }
}

/// A subtitle file's cues, in time order, with what was left out. `ext` is the file's extension; the bytes decide when
/// they say another of the four formats.
pub fn read(bytes: &[u8], ext: &str) -> Result<Read, String> {
    if bytes.len() > MAX_INPUT {
        return Err(format!(
            "a subtitle file of more than {} MB",
            MAX_INPUT >> 20
        ));
    }
    let text = craft_captions::decode_text(bytes);
    let format = format_of(&text, ext)
        .ok_or_else(|| format!("not a subtitle file MOGA reads ({})", EXTENSIONS.join(", ")))?;
    let doc = match format {
        "vtt" => craft_captions::vtt::parse(&text),
        "ass" => craft_captions::ass::parse(&text),
        _ => craft_captions::srt::parse(&text),
    };
    let mut doc = doc.map_err(|e| e.to_string())?;
    doc.cues.sort_by_key(|c| (c.start, c.end));
    let mut markup = 0;
    let cues = doc
        .cues
        .iter()
        .filter(|c| c.end > c.start)
        .filter_map(|c| {
            let text = craft_captions::plain_text(&c.text);
            if text != c.text.replace("\r\n", "\n") {
                markup += 1;
            }
            let text = text
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            (!text.is_empty()).then(|| Line {
                start: seconds(c.start),
                end: seconds(c.end),
                text,
                speaker: c.speaker.clone(),
            })
        })
        .collect();
    Ok(Read {
        format,
        cues,
        warnings: doc.warnings,
        markup,
        styles: format == "ass",
    })
}

/// Cues written as a subtitle file of `format` (srt or vtt).
pub fn write(lines: &[Line], format: &str) -> Result<String, String> {
    let doc = Document {
        cues: lines
            .iter()
            .map(|l| Cue {
                start: ticks(l.start),
                end: ticks(l.end),
                text: l.text.clone(),
                speaker: l.speaker.clone(),
                ..Default::default()
            })
            .collect(),
        ..Default::default()
    };
    match format {
        "srt" => Ok(craft_captions::srt::write(&doc)),
        "vtt" => Ok(craft_captions::vtt::write(&doc)),
        other => Err(format!("captions are written as srt or vtt, not {other}")),
    }
}

/// `read` as JSON.
pub fn read_json(bytes: &[u8], ext: &str) -> Result<String, String> {
    serde_json::to_string(&read(bytes, ext)?).map_err(|e| e.to_string())
}

/// `write` from JSON (`[{ start, end, text, speaker? }]`).
pub fn write_json(lines: &str, format: &str) -> Result<String, String> {
    let lines: Vec<Line> = serde_json::from_str(lines)
        .map_err(|e| format!("lines are [{{ start, end, text }}]: {e}"))?;
    write(&lines, format)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn srt_cues_in_order_with_markup_counted() {
        let srt = "2\n00:00:03,000 --> 00:00:04,500\n<i>然后</i>闷蒸\n\n1\n00:00:00,400 --> 00:00:02,500\n先把水\n烧到 92 度\n";
        let r = read(srt.as_bytes(), "srt").unwrap();
        assert_eq!(r.format, "srt");
        assert!(r.cues[0].start < r.cues[1].start, "cues are in time order");
        assert_eq!(r.cues[0].text, "先把水\n烧到 92 度");
        assert_eq!(r.cues[1].text, "然后闷蒸");
        assert_eq!(r.markup, 1);
        assert!(!r.styles);
    }

    #[test]
    fn ass_says_its_look_was_not_read() {
        let ass = "[Script Info]\nScriptType: v4.00+\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Shout,A,0,0,0,,{\\pos(10,10)\\c&H00FF00&}快跑\nDialogue: 0,0:00:01.50,0:00:03.00,Default,B,0,0,0,,等等我\n";
        let r = read(ass.as_bytes(), "ass").unwrap();
        assert!(r.styles);
        assert_eq!(r.cues.len(), 2);
        assert_eq!(r.cues[0].text, "快跑");
        assert_eq!(r.cues[0].speaker.as_deref(), Some("A"));
        assert!(
            r.cues[1].start < r.cues[0].end,
            "overlapping cues are kept for the caller to lay out"
        );
    }

    #[test]
    fn written_captions_read_back_the_same() {
        let lines = vec![
            Line {
                start: 0.4,
                end: 2.5,
                text: "先把水烧到 92 度".into(),
                speaker: None,
            },
            Line {
                start: 2.6,
                end: 4.4,
                text: "然后\n闷蒸 30 秒".into(),
                speaker: None,
            },
        ];
        for f in ["srt", "vtt"] {
            let back = read(write(&lines, f).unwrap().as_bytes(), f).unwrap();
            assert_eq!(back.cues.len(), lines.len());
            for (a, b) in back.cues.iter().zip(&lines) {
                assert_eq!(a.text, b.text);
                assert!((a.start - b.start).abs() < 0.001 && (a.end - b.end).abs() < 0.001);
            }
        }
    }

    #[test]
    fn not_a_subtitle_file() {
        assert!(read(b"\x89PNG\r\n", "png").is_err());
        assert!(write(&[], "ass").is_err());
    }
}
