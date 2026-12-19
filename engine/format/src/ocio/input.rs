//! A file's input colour space from a project's configuration (docs/decisions/colour.md#input-space): what a video or
//! picture was recorded in, named by one of the config's spaces, and how the engine reads it into the project's
//! working space. The engine's own camera interpretations (section 5) stay a separate kind, with no config needed.
//!
//! The conversion is the config's own, from the space to the working space, run on the GPU as a [`Program`]. Two more
//! things are decided here, once, so every engine and every still agrees:
//!
//! - **A camera's encoding.** A scene-referred space whose top value (1, 1, 1) decodes past reference white is a
//!   camera's (a Log curve on its gamut, ACEScct): told apart by the config's own conversion, not by its names or its
//!   `encoding` tag, which configs leave out or use loosely. A texture or video space (sRGB, gamma 2.2) reaches white
//!   at 1 and is not one, scene-referred or not; nor is linear light, whose values are the light itself.
//! - **Which values the file hands over.** A camera's video is read as the code values it wrote, over 1023, as the
//!   built-in Log curves are (`Planes::codes`): a range expansion would cut off what a limited-range clip records
//!   under black or over white, and an ACES config's camera spaces take code / 1023. Anything else is read as its
//!   decoder gives R′G′B′ or RGB.
//! - **A camera's light in an SDR film.** It can reach thousands of cd/m²; in an SDR output it is rolled off from
//!   [`LOG_PEAK`] onto reference white with [`tone_map`] on its BT.709 linear light, as a built-in Log interpretation
//!   is, so a clip looks the same interpreted either way. An HDR output keeps it. A display view chosen for the
//!   project (#2006) will take this over.

use super::working::{Mat3, matrix, mul_vec};
use super::{Config, Error, ErrorCode, Program};
use crate::light::{LOG_PEAK, tone_map};
use crate::ocio::config::Reference;

/// How far past reference white a space's top value must decode to be a camera's encoding: well over a texture's
/// rounding at 1, and under every camera curve's top (F-Log's, the lowest, is about 7).
const PAST_WHITE: f64 = 1.5;

/// What a file in one of a config's spaces is drawn as: [`Config::input`].
#[derive(Clone, Debug)]
pub struct Input {
    /// the space's own name (an alias or a role resolves to it)
    pub space: String,
    /// the config's conversion from the space to the project's working space
    pub program: Program,
    /// a camera's encoding: a video read as its code values over 1023, not range-expanded R′G′B′, and its light
    /// rolled off in an SDR output
    pub camera: bool,
    /// the working space's RGB to the engine's (linear BT.709), rows
    pub to_engine: Mat3,
    /// the engine's linear BT.709 to the working space's, rows
    pub from_engine: Mat3,
    /// what the conversion depends on: the config's bytes and both spaces
    pub fingerprint: String,
}

impl Config {
    /// How a file recorded in `space` (a name, alias or role) is read into the working space `working`, or why it
    /// cannot be: a data space holds no colour (`ocio/not-input`); the working space must be one
    /// ([`Config::working`]).
    pub fn input(&self, space: &str, working: &str) -> Result<Input, Error> {
        let s = self.space(space)?;
        if s.is_data {
            return Err(Error::new(
                ErrorCode::NotInput,
                "a data space holds no colour (normals, masks, depth), so a picture or a video cannot be read from it"
                    .into(),
            )
            .in_space(&s.name));
        }
        let w = self.working(working)?;
        let p = self
            .processor(&s.name, &w.name)
            .map_err(|e| e.in_space(&s.name))?;
        let white = mul_vec(&w.to_engine, p.apply_rgb([1.0; 3]).map(f64::from));
        let camera = s.reference == Reference::Scene
            && matrix(&p).is_none()
            && white.iter().fold(0.0_f64, |a, v| a.max(*v)) > PAST_WHITE;
        Ok(Input {
            space: s.name.clone(),
            program: p.program(),
            camera,
            to_engine: w.to_engine,
            from_engine: w.from_engine,
            fingerprint: p.fingerprint().to_string(),
        })
    }
}

impl Input {
    /// One value as the file holds it (code / 1023 for a [`Input::camera`]) to the engine's linear BT.709 as a frame
    /// with an SDR output draws it (`sdr`), or an HDR one: the shaders' `ocio_input` does the same.
    pub fn to_engine_light(&self, rgb: [f32; 3], sdr: bool) -> [f64; 3] {
        let w = self.program.apply_rgb(rgb).map(f64::from);
        let l = mul_vec(&self.to_engine, w);
        if self.camera && sdr {
            tone_map(l, LOG_PEAK)
        } else {
            l
        }
    }

    /// The file's colours as the engine draws them in an sRGB frame, as a `.cube` 3D LUT of `size` points a side for
    /// what draws a file without the engine (thumbnails, covers, frame strips, `look`): its input is the file's values
    /// as [`Input::camera`] says, red fastest; its output unclipped linear sRGB, as the built-in looks are
    /// (`engine/src/colour/camera.rs` `cube`).
    pub fn cube(&self, size: usize) -> String {
        let mut s = format!(
            "TITLE \"{} in linear sRGB\"\n# Written by MOGA (moga_format::ocio::Input::cube) from {}; its input is {}\nLUT_3D_SIZE {size}\n",
            self.space.replace('"', "'"),
            self.fingerprint,
            if self.camera {
                "R'G'B' as code / 1023"
            } else {
                "the file's own R'G'B'"
            }
        );
        let at = |i: usize| i as f32 / (size - 1) as f32;
        for b in 0..size {
            for g in 0..size {
                for r in 0..size {
                    let [r, g, b] = self.to_engine_light([at(r), at(g), at(b)], true);
                    s.push_str(&format!("{r:.6} {g:.6} {b:.6}\n"));
                }
            }
        }
        s
    }
}
