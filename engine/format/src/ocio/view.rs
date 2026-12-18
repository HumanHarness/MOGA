//! A display and view of a colour configuration (docs/decisions/colour.md#views): the conversion from a project's
//! working space to the code values one display shows, through the view's looks, its view transform and the display's
//! own colour space, as OpenColorIO's DisplayViewTransform builds it. The same processor serves a monitor view (what
//! this computer's preview shows) and a delivery view (what a render writes); which one is chosen where is the caller's.

use super::config::{Reference, Space, View};
use super::{Config, Error, ErrorCode, Processor, hash_hex};
use crate::ocio::ops::Op;

/// What a view's output is, by the colour space it ends in.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Output {
    /// SDR code values for a display (`sdr-video`, or a display-referred space that does not say)
    Sdr,
    /// HDR code values (`hdr-video`): PQ or HLG
    Hdr,
    /// linear light, a log curve or data: values to work on, not to show; never written as a film's delivery
    NotDisplay,
}

/// One display and view as a choice, with whether MOGA can draw it from the given space.
#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewChoice {
    pub display: String,
    pub view: String,
    /// the config lists the display and the view among its active ones (or lists none)
    pub active: bool,
    /// the colour space the view ends in (its display colour space, or a version 1 view's colour space)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub space: Option<String>,
    pub output: Output,
    /// the space's own `encoding`, as the config says it
    #[serde(skip_serializing_if = "String::is_empty")]
    pub encoding: String,
    /// MOGA can convert the working space through it
    pub usable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    /// the conversion's fingerprint, when usable: the config's with the working space, the display and the view
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fingerprint: Option<String>,
}

/// OpenColorIO's placeholder for a shared view's colour space: the space named as the display is.
const USE_DISPLAY_NAME: &str = "<USE_DISPLAY_NAME>";

fn unknown_view(message: String) -> Error {
    Error::new(ErrorCode::UnknownView, message)
}

/// A view's looks (`"+Warm, -Grade"`) as names, each applied forward (`+` or none) or inverted (`-`).
fn looks(text: &str) -> Result<Vec<(&str, bool)>, Error> {
    if text.contains('|') {
        return Err(super::ops::unsupported(
            "a view's looks",
            "offers alternatives with |, which MOGA does not choose between",
        ));
    }
    Ok(text
        .split([',', ':'])
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(|l| match l.strip_prefix('-') {
            Some(n) => (n.trim(), true),
            None => (l.strip_prefix('+').unwrap_or(l).trim(), false),
        })
        .collect())
}

impl Config {
    /// A display by name and one of its views, without regard to case.
    fn display_view(&self, display: &str, view: &str) -> Result<(&str, &View), Error> {
        let p = &self.parsed;
        let (name, views) = p
            .displays
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(display))
            .ok_or_else(|| {
                let names: Vec<&str> = p.displays.iter().map(|(n, _)| n.as_str()).collect();
                unknown_view(format!(
                    "the config has no display {display:?} (its displays: {})",
                    if names.is_empty() {
                        "none".into()
                    } else {
                        names.join(", ")
                    }
                ))
            })?;
        let v = views
            .iter()
            .find(|v| v.name.eq_ignore_ascii_case(view))
            .ok_or_else(|| {
                let names: Vec<&str> = views.iter().map(|v| v.name.as_str()).collect();
                unknown_view(format!(
                    "display {name:?} has no view {view:?} (its views: {})",
                    names.join(", ")
                ))
            })?;
        Ok((name, v))
    }

    /// The colour space a view ends in.
    fn view_space(&self, display: &str, v: &View) -> Result<Option<&Space>, Error> {
        match v.colour_space.as_deref() {
            Some(USE_DISPLAY_NAME) => self.space(display).map(Some),
            Some(s) => self.space(s).map(Some),
            None => Ok(None),
        }
    }

    fn view_ops(
        &self,
        from: &Space,
        display: &str,
        v: &View,
        out: &mut Vec<Op>,
    ) -> Result<(), Error> {
        let to = self.view_space(display, v)?.ok_or_else(|| {
            Error::new(
                ErrorCode::Parse,
                format!("view {:?} names no colour space", v.name),
            )
        })?;
        // a data space is shown as it is, as OpenColorIO's data bypass does
        if from.is_data || to.is_data {
            return Ok(());
        }
        let mut at = from;
        for (name, inverse) in looks(&v.looks)? {
            let look = self
                .parsed
                .looks
                .iter()
                .find(|l| l.name.eq_ignore_ascii_case(name))
                .ok_or_else(|| {
                    unknown_view(format!(
                        "view {:?} names look {name:?}, which the config lacks",
                        v.name
                    ))
                })?;
            let space = self.space(&look.process_space)?;
            self.between(at, space, 1, out)?;
            let r = match (inverse, &look.transform, &look.inverse_transform) {
                (false, Some(t), _) | (true, _, Some(t)) => self.build(t, false, 1, out),
                (false, None, Some(t)) | (true, Some(t), None) => self.build(t, true, 1, out),
                (_, None, None) => Ok(()),
            };
            r.map_err(|e| Error {
                message: format!("look {:?}: {}", look.name, e.message),
                ..e
            })?;
            at = space;
        }
        let Some(vt_name) = &v.view_transform else {
            // version 1's view: straight to its colour space
            return self.between(at, to, 1, out);
        };
        let vt = self
            .parsed
            .view_transforms
            .iter()
            .find(|t| t.name.eq_ignore_ascii_case(vt_name))
            .ok_or_else(|| {
                unknown_view(format!(
                    "view {:?} names view transform {vt_name:?}, which the config lacks",
                    v.name
                ))
            })?;
        if to.reference != Reference::Display {
            return Err(unknown_view(format!(
                "view {:?} ends in {:?}, which is not a display colour space",
                v.name, to.name
            )));
        }
        // the working space to the view transform's own reference, then through it to the display reference
        self.space_to_reference(at, 1, out)?;
        if at.reference != vt.reference {
            self.bridge(vt.reference == Reference::Display, 1, out)?;
        }
        let r = match (&vt.from_ref, &vt.to_ref) {
            (Some(t), _) => self.build(t, false, 1, out),
            (None, Some(t)) => self.build(t, true, 1, out),
            (None, None) => Ok(()),
        };
        r.map_err(|e| Error {
            message: format!("view transform {:?}: {}", vt.name, e.message),
            ..e
        })?;
        self.reference_to_space(to, 1, out)
    }

    /// The conversion from a colour space (the project's working space) to what a display shows through one of its
    /// views: the view's looks, its view transform, the display's colour space. Its fingerprint adds the space, the
    /// display and the view to the config's, so a frame cached under one view is never shown under another.
    pub fn view_processor(
        &self,
        from: &str,
        display: &str,
        view: &str,
    ) -> Result<Processor, Error> {
        let src = self.space(from)?;
        let (d, v) = self.display_view(display, view)?;
        let mut ops = vec![];
        self.view_ops(src, d, v, &mut ops).map_err(|e| Error {
            message: format!("display {d:?}, view {:?}: {}", v.name, e.message),
            ..e
        })?;
        let to = self
            .view_space(d, v)?
            .map(|s| s.name.clone())
            .unwrap_or_default();
        let fingerprint = hash_hex(&[
            self.fingerprint.as_bytes(),
            b"view",
            src.name.as_bytes(),
            d.as_bytes(),
            v.name.as_bytes(),
        ]);
        Ok(Processor {
            ops,
            fingerprint,
            from: src.name.clone(),
            to,
        })
    }

    /// Every display and view, each with what it ends in and whether MOGA can draw `from` through it.
    pub fn views(&self, from: &str) -> Vec<ViewChoice> {
        let p = &self.parsed;
        let mut out = vec![];
        for (d, views) in &p.displays {
            let display_active = p.active_displays.is_empty() || p.active_displays.contains(d);
            for v in views {
                let space = self.view_space(d, v).ok().flatten();
                let output = space
                    .map(|s| self.output_of(s))
                    .unwrap_or(Output::NotDisplay);
                let r = self.view_processor(from, d, &v.name);
                out.push(ViewChoice {
                    display: d.clone(),
                    view: v.name.clone(),
                    active: display_active
                        && (p.active_views.is_empty() || p.active_views.contains(&v.name)),
                    space: space.map(|s| s.name.clone()),
                    output,
                    encoding: space.map(|s| s.encoding.clone()).unwrap_or_default(),
                    usable: r.is_ok(),
                    fingerprint: r.as_ref().ok().map(|p| p.fingerprint().to_string()),
                    why: r.err().map(|e| e.message),
                });
            }
        }
        out
    }

    /// What one view's output is (SDR, HDR or not for a display).
    pub fn view_output(&self, display: &str, view: &str) -> Result<Output, Error> {
        let (d, v) = self.display_view(display, view)?;
        Ok(self
            .view_space(d, v)?
            .map(|s| self.output_of(s))
            .unwrap_or(Output::NotDisplay))
    }

    /// A space's output by its `encoding`. One that names none is taken as SDR when it is display-referred, or when
    /// the config is version 1, which has no display reference and no encodings (its views end in display spaces).
    fn output_of(&self, s: &Space) -> Output {
        match s.encoding.as_str() {
            _ if s.is_data => Output::NotDisplay,
            "sdr-video" => Output::Sdr,
            "hdr-video" => Output::Hdr,
            "" if s.reference == Reference::Display || self.parsed.version.0 == 1 => Output::Sdr,
            _ => Output::NotDisplay,
        }
    }
}
