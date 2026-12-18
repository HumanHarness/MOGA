//! Colour: the one working space every frame is drawn in, how a picture or clip enters it from its own tags, and how
//! a frame leaves it for a screen, a PNG or a video file. The decision is
//! [docs/decisions/colour.md](../../docs/decisions/colour.md).
//!
//! **The working space** is linear light on BT.709 / sRGB primaries (D65), unbounded (scRGB): 1.0 is the SDR
//! reference white (203 cd/m², BT.2408), a wider-gamut colour has a negative component, a highlight brighter than
//! reference white is over 1. It lives in the renderer's RGBA16F textures, premultiplied, and layers blend in it
//! by default. A CSS colour is linearised on the way in (sRGB's curve mirrored about 0 for
//! negatives, as CSS Color 4 extends sRGB), so nothing outside [0, 1] is lost.
//!
//! Every conversion here is linear algebra on fixed matrices plus a transfer function; the GPU does the same in WGSL
//! ([`wgsl`] writes the constants from these functions, so the two never drift).

pub mod camera;

/// A set of RGB primaries. Every one uses D65 white, so no chromatic adaptation is ever needed between them: the
/// cameras' own gamuts are D65 too (Canon's Cinema Gamut included; the ACES configs' "D55" in its name is the
/// illuminant its input transform was made for, not its white).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Primaries {
    /// BT.709, the same as sRGB's: the working space's
    #[default]
    Bt709,
    /// Display P3 (SMPTE EG 432-1, P3-D65)
    DisplayP3,
    /// BT.2020 / BT.2100; also Apple Log's and Fujifilm's F-Gamut
    Bt2020,
    /// Sony S-Gamut3
    SGamut3,
    /// Sony S-Gamut3.Cine
    SGamut3Cine,
    /// Panasonic V-Gamut
    VGamut,
    /// Canon Cinema Gamut
    CinemaGamut,
    /// ARRI Wide Gamut 3 (ALEXA Wide Gamut)
    ArriWideGamut3,
    /// ARRI Wide Gamut 4
    ArriWideGamut4,
    /// Apple Wide Gamut (Apple Log 2)
    AppleWideGamut,
    /// DJI D-Gamut
    DGamut,
    /// Fujifilm F-Gamut C
    FGamutC,
}

/// How encoded values map to light.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Transfer {
    /// sRGB's curve. SDR video tagged BT.709, BT.1886 or nothing is read with it too, as browsers and the stage do,
    /// so a clip looks the same in the engine as on the stage.
    #[default]
    Srgb,
    Linear,
    /// SMPTE ST 2084 (BT.2100 PQ): absolute, 0 to 10 000 cd/m²
    Pq,
    /// ARIB STD-B67 (BT.2100 HLG), shown on a 1000 cd/m² display
    Hlg,
    /// Camera Log curves ([`camera`]), each decoded to scene-linear light with an 18 % grey card at 0.18. No file's
    /// tags say these; a colour interpretation does ([`camera::INTERPRETATIONS`]).
    SLog3,
    VLog,
    CanonLog2,
    CanonLog3,
    LogC3,
    LogC4,
    AppleLog,
    DLog,
    FLog,
    FLog2,
}

/// A picture's or clip's own colour, from its tags.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
pub struct Source {
    pub primaries: Primaries,
    pub transfer: Transfer,
    /// The brightest a PQ clip says it gets, cd/m² (its MaxCLL, else its mastering display's peak); 0 when it does not
    /// say. What its tone mapping into SDR starts from ([`Source::peak`]).
    #[serde(default)]
    pub peak: u16,
}

impl Source {
    /// sRGB / BT.709 SDR: what an untagged picture or clip is taken to be, drawn exactly as before colour management.
    pub const SRGB: Self = Self {
        primaries: Primaries::Bt709,
        transfer: Transfer::Srgb,
        peak: 0,
    };

    /// From ffprobe's `color_primaries` and `color_transfer` (ffmpeg's names). Unknown or missing tags are sRGB /
    /// BT.709, as a browser takes them.
    pub fn from_ffmpeg(primaries: Option<&str>, transfer: Option<&str>) -> Self {
        let primaries = match primaries.unwrap_or("") {
            "bt2020" => Primaries::Bt2020,
            "smpte432" | "smpte431" => Primaries::DisplayP3,
            _ => Primaries::Bt709,
        };
        let transfer = match transfer.unwrap_or("") {
            "smpte2084" => Transfer::Pq,
            "arib-std-b67" => Transfer::Hlg,
            "linear" => Transfer::Linear,
            _ => Transfer::Srgb,
        };
        Self {
            primaries,
            transfer,
            peak: 0,
        }
    }

    /// With the light a PQ clip's HDR10 metadata gives, cd/m²: its MaxCLL, else its mastering display's peak (0 or
    /// missing: not said). Other clips' are not kept.
    pub fn with_light(self, max_cll: Option<f64>, mastering: Option<f64>) -> Self {
        let said = |v: Option<f64>| v.filter(|v| *v >= 1.0);
        let peak = said(max_cll).or(said(mastering)).unwrap_or(0.0);
        Self {
            peak: if self.transfer == Transfer::Pq {
                peak.min(10_000.0).round() as u16
            } else {
                0
            },
            ..self
        }
    }

    /// The peak its tone mapping into SDR starts from, cd/m²: a PQ clip's own ([`Source::peak`]), never under reference
    /// white; HDR_PEAK for one that does not say, and for HLG (its display's); LOG_PEAK for camera Log.
    pub fn peak(self) -> f64 {
        if self.transfer == Transfer::Pq && self.peak > 0 {
            (self.peak as f64).max(REFERENCE_WHITE)
        } else if self.is_log() {
            LOG_PEAK
        } else {
            HDR_PEAK
        }
    }

    /// Whether it is exactly the default, drawn with no conversion at all.
    pub fn is_srgb(self) -> bool {
        self == Self::SRGB
    }

    /// Whether its values go past SDR white and need more than 8 bits to keep (PQ, HLG).
    pub fn is_hdr(self) -> bool {
        matches!(self.transfer, Transfer::Pq | Transfer::Hlg)
    }

    /// Whether it is camera Log footage: scene light, highlights far past SDR white.
    pub fn is_log(self) -> bool {
        self.transfer.is_log()
    }

    /// A colour interpretation's transfer and primaries, by its id ([`camera::INTERPRETATIONS`]).
    pub fn interpret(id: &str) -> Option<Self> {
        camera::interpretation(id).map(|i| Self {
            primaries: i.primaries,
            transfer: i.transfer,
            peak: 0,
        })
    }

    /// The two numbers the picture shader reads: transfer, then primaries. A PQ clip's own peak rides in the transfer's
    /// fraction, 2 + peak / 25 000 (colour.wgsl source_peak).
    pub fn ids(self) -> [f32; 2] {
        let transfer = if self.transfer == Transfer::Pq && self.peak > 0 {
            2.0 + self.peak() as f32 / 25_000.0
        } else {
            self.transfer.id()
        };
        [transfer, self.primaries.id()]
    }
}

impl Source {
    /// From a picture's embedded ICC profile, when it is a matrix-and-curves RGB profile whose primaries are one of
    /// [`Primaries`] and whose curves are sRGB's or linear (Display P3 as phones and Apple write it, sRGB, BT.2020 or
    /// P3 with sRGB's curve, their linear forms). The renderer then converts the picture from it into the working space
    /// as it converts a tagged clip, with nothing clipped on the way. None for any other profile (a table-based one,
    /// Adobe RGB's gamma 2.2, a printer's): the picture is drawn as sRGB, as it was before colour management.
    pub fn from_icc(icc: &[u8]) -> Option<Self> {
        let be32 = |o: usize| {
            icc.get(o..o + 4)
                .map(|b| u32::from_be_bytes(b.try_into().unwrap()))
        };
        // an RGB display or colour space profile, to the D50 XYZ connection space
        if icc.get(16..20)? != b"RGB " || icc.get(20..24)? != b"XYZ " {
            return None;
        }
        let tag = |sig: &[u8; 4]| -> Option<&[u8]> {
            let n = be32(128)? as usize;
            (0..n.min(256)).find_map(|k| {
                let e = 132 + 12 * k;
                (icc.get(e..e + 4)? == sig).then(|| {
                    let (o, len) = (be32(e + 4)? as usize, be32(e + 8)? as usize);
                    icc.get(o..o.checked_add(len)?)
                })?
            })
        };
        // a table (A2B0) takes precedence over the matrix where both are present: not read here
        if tag(b"A2B0").is_some() {
            return None;
        }
        let xyz = |sig: &[u8; 4]| -> Option<[f64; 3]> {
            let t = tag(sig)?;
            if t.get(..4)? != b"XYZ " {
                return None;
            }
            let at = |o: usize| {
                t.get(o..o + 4)
                    .map(|b| i32::from_be_bytes(b.try_into().unwrap()) as f64 / 65536.0)
            };
            Some([at(8)?, at(12)?, at(16)?])
        };
        let [r, g, b] = [xyz(b"rXYZ")?, xyz(b"gXYZ")?, xyz(b"bXYZ")?];
        // the profile's colorants are adapted to D50 (Bradford, as ICC.1 says); the primaries' are too, for comparing
        let primaries = [Primaries::Bt709, Primaries::DisplayP3, Primaries::Bt2020]
            .into_iter()
            .find(|p| {
                let m = mul(BRADFORD_D65_TO_D50, p.to_xyz());
                (0..3).all(|row| {
                    (0..3).all(|col| ((m[row][col] - [r, g, b][col][row]).abs()) < 0.004)
                })
            })?;
        let curves = [
            curve(tag(b"rTRC")?)?,
            curve(tag(b"gTRC")?)?,
            curve(tag(b"bTRC")?)?,
        ];
        if curves[1] != curves[0] || curves[2] != curves[0] {
            return None;
        }
        Some(Self {
            primaries,
            transfer: curves[0],
            peak: 0,
        })
    }
}

/// Bradford's adaptation from D65 to D50 (ICC.1:2022 Annex E), as profiles adapt their colorants.
const BRADFORD_D65_TO_D50: Mat3 = [
    [1.0478112, 0.0228866, -0.0501270],
    [0.0295424, 0.9904844, -0.0170491],
    [-0.0092345, 0.0150436, 0.7521316],
];

/// An ICC tone curve (`curv` or `para`) as one of the transfers the renderer has, when it is one.
fn curve(t: &[u8]) -> Option<Transfer> {
    let u16_at = |o: usize| t.get(o..o + 2).map(|b| u16::from_be_bytes([b[0], b[1]]));
    let fixed = |o: usize| {
        t.get(o..o + 4)
            .map(|b| i32::from_be_bytes(b.try_into().unwrap()) as f64 / 65536.0)
    };
    // the curve's value at each of a few inputs, against sRGB's and a straight line
    let agrees = |f: &dyn Fn(f64) -> f64, want: fn(f64) -> f64| {
        (0..=32).all(|k| {
            let x = k as f64 / 32.0;
            (f(x) - want(x)).abs() < 0.5 / 255.0
        })
    };
    let f: Box<dyn Fn(f64) -> f64> = match t.get(..4)? {
        b"curv" => {
            let n = t
                .get(8..12)
                .map(|b| u32::from_be_bytes(b.try_into().unwrap()))? as usize;
            match n {
                0 => Box::new(|x| x),
                1 => {
                    let g = u16_at(12)? as f64 / 256.0;
                    Box::new(move |x| x.powf(g))
                }
                _ => {
                    let table: Vec<f64> = (0..n)
                        .map(|k| u16_at(12 + 2 * k).map(|v| v as f64 / 65535.0))
                        .collect::<Option<_>>()?;
                    Box::new(move |x| {
                        let p = x * (table.len() - 1) as f64;
                        let (i, frac) = (p.floor() as usize, p.fract());
                        let j = (i + 1).min(table.len() - 1);
                        table[i] + (table[j] - table[i]) * frac
                    })
                }
            }
        }
        b"para" => {
            let kind = u16_at(8)?;
            let count = [1, 3, 4, 5, 7].get(kind as usize)?;
            let p: Vec<f64> = (0..*count)
                .map(|k| fixed(12 + 4 * k))
                .collect::<Option<_>>()?;
            Box::new(move |x| {
                let (g, a, b, c, d, e, f) = (
                    p[0],
                    *p.get(1).unwrap_or(&1.0),
                    *p.get(2).unwrap_or(&0.0),
                    *p.get(3).unwrap_or(&0.0),
                    *p.get(4).unwrap_or(&0.0),
                    *p.get(5).unwrap_or(&0.0),
                    *p.get(6).unwrap_or(&0.0),
                );
                match kind {
                    0 => x.powf(g),
                    1 => {
                        if x >= -b / a {
                            (a * x + b).powf(g)
                        } else {
                            0.0
                        }
                    }
                    2 => {
                        if x >= -b / a {
                            (a * x + b).powf(g) + c
                        } else {
                            c
                        }
                    }
                    3 => {
                        if x >= d {
                            (a * x + b).powf(g)
                        } else {
                            c * x
                        }
                    }
                    _ => {
                        if x >= d {
                            (a * x + b).powf(g) + e
                        } else {
                            c * x + f
                        }
                    }
                }
            })
        }
        _ => return None,
    };
    if agrees(&*f, srgb_decode) {
        Some(Transfer::Srgb)
    } else if agrees(&*f, |x| x) {
        Some(Transfer::Linear)
    } else {
        None
    }
}

impl Transfer {
    fn id(self) -> f32 {
        match self {
            Self::Srgb => 0.0,
            Self::Linear => 1.0,
            Self::Pq => 2.0,
            Self::Hlg => 3.0,
            Self::SLog3 => 4.0,
            Self::VLog => 5.0,
            Self::CanonLog2 => 6.0,
            Self::CanonLog3 => 7.0,
            Self::LogC3 => 8.0,
            Self::LogC4 => 9.0,
            Self::AppleLog => 10.0,
            Self::DLog => 11.0,
            Self::FLog => 12.0,
            Self::FLog2 => 13.0,
        }
    }

    /// Whether it is a camera Log curve.
    pub fn is_log(self) -> bool {
        self.id() >= 4.0
    }
}

impl Primaries {
    /// Every one, in the order of their ids.
    const ALL: [Self; 12] = [
        Self::Bt709,
        Self::DisplayP3,
        Self::Bt2020,
        Self::SGamut3,
        Self::SGamut3Cine,
        Self::VGamut,
        Self::CinemaGamut,
        Self::ArriWideGamut3,
        Self::ArriWideGamut4,
        Self::AppleWideGamut,
        Self::DGamut,
        Self::FGamutC,
    ];

    fn id(self) -> f32 {
        match self {
            Self::Bt709 => 0.0,
            Self::DisplayP3 => 1.0,
            Self::Bt2020 => 2.0,
            Self::SGamut3 => 3.0,
            Self::SGamut3Cine => 4.0,
            Self::VGamut => 5.0,
            Self::CinemaGamut => 6.0,
            Self::ArriWideGamut3 => 7.0,
            Self::ArriWideGamut4 => 8.0,
            Self::AppleWideGamut => 9.0,
            Self::DGamut => 10.0,
            Self::FGamutC => 11.0,
        }
    }

    /// The red, green and blue chromaticities (x, y), as each standard or maker's white paper gives them.
    pub(crate) fn xy(self) -> [[f64; 2]; 3] {
        match self {
            Self::Bt709 => [[0.640, 0.330], [0.300, 0.600], [0.150, 0.060]],
            Self::DisplayP3 => [[0.680, 0.320], [0.265, 0.690], [0.150, 0.060]],
            Self::Bt2020 => [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]],
            Self::SGamut3 => [[0.730, 0.280], [0.140, 0.855], [0.100, -0.050]],
            Self::SGamut3Cine => [[0.766, 0.275], [0.225, 0.800], [0.089, -0.087]],
            Self::VGamut => [[0.730, 0.280], [0.165, 0.840], [0.100, -0.030]],
            Self::CinemaGamut => [[0.740, 0.270], [0.170, 1.140], [0.080, -0.100]],
            Self::ArriWideGamut3 => [[0.684, 0.313], [0.221, 0.848], [0.0861, -0.102]],
            Self::ArriWideGamut4 => [[0.7347, 0.2653], [0.1424, 0.8576], [0.0991, -0.0308]],
            Self::AppleWideGamut => [[0.725, 0.301], [0.221, 0.814], [0.068, -0.076]],
            Self::DGamut => [[0.71, 0.31], [0.21, 0.88], [0.09, -0.08]],
            Self::FGamutC => [[0.7347, 0.2653], [0.0263, 0.9737], [0.1173, -0.0224]],
        }
    }

    /// Linear RGB in these primaries to CIE XYZ (Y = 1 at white).
    pub fn to_xyz(self) -> Mat3 {
        const D65: [f64; 2] = [0.3127, 0.3290];
        let col = |[x, y]: [f64; 2]| [x / y, 1.0, (1.0 - x - y) / y];
        let [r, g, b] = self.xy().map(col);
        let m = [[r[0], g[0], b[0]], [r[1], g[1], b[1]], [r[2], g[2], b[2]]];
        let s = mul_vec(inverse(m), col(D65));
        [
            [m[0][0] * s[0], m[0][1] * s[1], m[0][2] * s[2]],
            [m[1][0] * s[0], m[1][1] * s[1], m[1][2] * s[2]],
            [m[2][0] * s[0], m[2][1] * s[1], m[2][2] * s[2]],
        ]
    }

    /// Linear RGB in these primaries to the working space's (BT.709).
    pub fn to_working(self) -> Mat3 {
        mul(inverse(Primaries::Bt709.to_xyz()), self.to_xyz())
    }

    /// The working space's linear RGB to these primaries.
    pub fn from_working(self) -> Mat3 {
        inverse(self.to_working())
    }

    /// The luma coefficients (Kr, Kb) of the Y′CbCr matrix that goes with them: BT.709's for BT.709 and Display P3
    /// (as Apple and every P3 video in the wild are tagged), BT.2020 non-constant luminance for BT.2020. A camera's
    /// own gamut has no matrix of its own: cameras record it with BT.709's, as they tag it.
    pub fn luma(self) -> (f64, f64) {
        match self {
            Self::Bt2020 => (0.2627, 0.0593),
            _ => (0.2126, 0.0722),
        }
    }
}

/// A space a frame leaves the engine in.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Output {
    /// sRGB, 8 bits: PNGs, the stage's pixels, and BT.709 SDR video (tagged BT.709, its values sRGB-encoded as a
    /// browser shows them). What everything was before colour management, bit for bit.
    #[default]
    Srgb,
    /// Display P3 with sRGB's curve: wide-gamut SDR, for Apple's screens (video tagged P3-D65, BT.709 transfer and
    /// matrix, as Apple writes it).
    DisplayP3,
    /// BT.2100 PQ on BT.2020 primaries, 10 bits: HDR10. Reference white (1.0) at 203 cd/m².
    Pq,
    /// BT.2100 HLG on BT.2020 primaries, 10 bits. Reference white at 75 % signal (BT.2408).
    Hlg,
    /// The working space itself, linear and unbounded, in RGBA16F: a window surface that takes extended linear sRGB
    /// (macOS EDR's extendedLinearSRGB, Windows' scRGB), which the system maps to the display.
    ExtendedLinear,
}

impl Output {
    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "srgb" | "bt709" | "709" | "sdr" => Ok(Self::Srgb),
            "p3" | "display-p3" => Ok(Self::DisplayP3),
            "pq" | "hdr10" | "bt2100-pq" => Ok(Self::Pq),
            "hlg" | "bt2100-hlg" => Ok(Self::Hlg),
            "linear" | "extended-linear" | "scrgb" => Ok(Self::ExtendedLinear),
            _ => Err(format!(
                "unknown colour {s} (srgb, p3, pq, hlg, extended-linear)"
            )),
        }
    }

    pub fn primaries(self) -> Primaries {
        match self {
            Self::Srgb | Self::ExtendedLinear => Primaries::Bt709,
            Self::DisplayP3 => Primaries::DisplayP3,
            Self::Pq | Self::Hlg => Primaries::Bt2020,
        }
    }

    pub fn transfer(self) -> Transfer {
        match self {
            Self::Srgb | Self::DisplayP3 => Transfer::Srgb,
            Self::Pq => Transfer::Pq,
            Self::Hlg => Transfer::Hlg,
            Self::ExtendedLinear => Transfer::Linear,
        }
    }

    pub fn is_hdr(self) -> bool {
        matches!(self, Self::Pq | Self::Hlg)
    }

    /// The format a frame is written in for this output: 8-bit for sRGB as before; 16-bit float for anything else,
    /// so 10-bit video and wide gamut lose nothing on the way to the encoder.
    pub fn format(self) -> wgpu::TextureFormat {
        match self {
            Self::Srgb => wgpu::TextureFormat::Rgba8Unorm,
            _ => wgpu::TextureFormat::Rgba16Float,
        }
    }

    /// The code points of the tags a video in this space carries (ITU-T H.273, as an H.264 or HEVC stream's VUI and an
    /// MP4's `colr` box write them): primaries, transfer, matrix. The same tags as [`Output::ffmpeg_tags`].
    pub fn h273(self) -> [u8; 3] {
        match self {
            Self::Srgb | Self::ExtendedLinear => [1, 1, 1],
            Self::DisplayP3 => [12, 1, 1],
            Self::Pq => [9, 16, 9],
            Self::Hlg => [9, 18, 9],
        }
    }

    /// ffmpeg's names for the tags a video in this space carries: primaries, transfer, matrix.
    pub fn ffmpeg_tags(self) -> [&'static str; 3] {
        match self {
            Self::Srgb | Self::ExtendedLinear => ["bt709", "bt709", "bt709"],
            Self::DisplayP3 => ["smpte432", "bt709", "bt709"],
            Self::Pq => ["bt2020", "smpte2084", "bt2020nc"],
            Self::Hlg => ["bt2020", "arib-std-b67", "bt2020nc"],
        }
    }

    /// The uniform for screen and video output (`OutputColour`): the transfer, whether the working values are
    /// already what this output wants (sRGB 8-bit from BT.709's working space), then the working space to this
    /// output's primaries, by rows.
    pub(crate) fn uniform(self, working: &Working) -> [f32; 16] {
        let m = mul(self.primaries().from_working(), working.to_bt709);
        let id = self.transfer().id();
        let same = if self == Self::Srgb && working.is_bt709() {
            1.0
        } else {
            0.0
        };
        let mut u = [0.0f32; 16];
        u[0] = id;
        u[1] = same;
        for (r, row) in m.iter().enumerate() {
            for (c, v) in row.iter().enumerate() {
                u[4 + r * 4 + c] = *v as f32;
            }
        }
        u
    }
}

/// A project's working space (docs/decisions/colour.md#working-space-ocio): linear light on the primaries of the
/// space its colour configuration names, by the matrices between it and BT.709's linear light, which is what every
/// source, authored colour and output here is defined against. The working textures hold its values, so grades,
/// blend modes and blurs work on its primaries; a project without a configuration keeps BT.709's ([`Working::BT709`]),
/// and every shader skips the matrices for it, so its frames stay bit for bit what they were.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Working {
    /// BT.709's linear RGB to the working space's, rows
    pub from_bt709: Mat3,
    /// the working space's linear RGB to BT.709's, rows
    pub to_bt709: Mat3,
}

const IDENTITY: Mat3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];

impl Default for Working {
    fn default() -> Self {
        Self::BT709
    }
}

impl Working {
    pub const BT709: Working = Working {
        from_bt709: IDENTITY,
        to_bt709: IDENTITY,
    };

    /// The working space whose linear RGB is `from_bt709` × BT.709's: finite and invertible, else why not. A matrix
    /// within 1e-5 of the identity is BT.709's itself (a config's own Linear Rec.709 lands within 2e-6 through its
    /// ACES2065-1 anchor), far under what a half-float working texture holds (1e-3 of a value).
    pub fn from_bt709(m: Mat3) -> Result<Self, String> {
        if m.iter().flatten().any(|v| !v.is_finite()) {
            return Err("a working space's matrix has a value that is not a number".into());
        }
        if m.iter()
            .flatten()
            .zip(IDENTITY.iter().flatten())
            .all(|(a, b)| (a - b).abs() < 1e-5)
        {
            return Ok(Self::BT709);
        }
        let d = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
            - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
            + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
        if d.abs() < 1e-9 {
            return Err("a working space's matrix cannot be inverted".into());
        }
        Ok(Working {
            from_bt709: m,
            to_bt709: inverse(m),
        })
    }

    pub fn is_bt709(&self) -> bool {
        *self == Self::BT709
    }

    /// The uniform (`WorkingColour` in colour.wgsl): from BT.709 by rows, then to it; the first row's fourth value
    /// is 1 for BT.709, which the shaders take as nothing to do.
    pub(crate) fn uniform(&self) -> [f32; 24] {
        let mut u = [0.0f32; 24];
        for (k, m) in [self.from_bt709, self.to_bt709].iter().enumerate() {
            for (r, row) in m.iter().enumerate() {
                for (c, v) in row.iter().enumerate() {
                    u[k * 12 + r * 4 + c] = *v as f32;
                }
            }
        }
        u[3] = if self.is_bt709() { 1.0 } else { 0.0 };
        u
    }

    /// Linear BT.709 RGB in this working space.
    pub fn from_bt709_rgb(&self, rgb: [f64; 3]) -> [f64; 3] {
        mul_vec(self.from_bt709, rgb)
    }
}

/// SDR reference white in cd/m² (BT.2408): working 1.0, PQ 58 %, HLG 75 %.
pub const REFERENCE_WHITE: f64 = 203.0;
/// The display HLG is shown on: its nominal peak, cd/m², and the system gamma that goes with it (BT.2100).
pub const HLG_PEAK: f64 = 1000.0;
pub const HLG_GAMMA: f64 = 1.2;
/// The peak HDR footage that does not say its own (Source::peak) is taken to reach when it is tone mapped into SDR,
/// cd/m²: HDR10's usual mastering display (the one MOGA's own PQ films say they were mastered on) and HLG's display.
pub const HDR_PEAK: f64 = 1000.0;
/// The peak camera Log footage is taken to reach when it is tone mapped into SDR, cd/m² (FilmCraft takes the same):
/// past the brightest 0.1 % of every real Log clip measured (180 to 1900), under most curves' top codes. The makers' own
/// SDR renders of the same frames pull it both ways (docs/decisions/colour.md, camera Log).
pub const LOG_PEAK: f64 = 4000.0;

pub type Mat3 = [[f64; 3]; 3];

pub fn mul(a: Mat3, b: Mat3) -> Mat3 {
    let mut m = [[0.0; 3]; 3];
    for (r, row) in m.iter_mut().enumerate() {
        for (c, v) in row.iter_mut().enumerate() {
            *v = (0..3).map(|k| a[r][k] * b[k][c]).sum();
        }
    }
    m
}

pub fn mul_vec(m: Mat3, v: [f64; 3]) -> [f64; 3] {
    [0, 1, 2].map(|r| m[r][0] * v[0] + m[r][1] * v[1] + m[r][2] * v[2])
}

pub fn inverse(m: Mat3) -> Mat3 {
    let [[a, b, c], [d, e, f], [g, h, i]] = m;
    let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    [
        [
            (e * i - f * h) / det,
            (c * h - b * i) / det,
            (b * f - c * e) / det,
        ],
        [
            (f * g - d * i) / det,
            (a * i - c * g) / det,
            (c * d - a * f) / det,
        ],
        [
            (d * h - e * g) / det,
            (b * g - a * h) / det,
            (a * e - b * d) / det,
        ],
    ]
}

/// sRGB's curve, encoded to linear, mirrored about 0 (CSS Color 4's extended sRGB).
pub fn srgb_decode(v: f64) -> f64 {
    let a = v.abs();
    let l = if a <= 0.04045 {
        a / 12.92
    } else {
        ((a + 0.055) / 1.055).powf(2.4)
    };
    l.copysign(v)
}

/// sRGB's curve, linear to encoded, mirrored about 0.
pub fn srgb_encode(l: f64) -> f64 {
    let a = l.abs();
    let v = if a <= 0.0031308 {
        a * 12.92
    } else {
        1.055 * a.powf(1.0 / 2.4) - 0.055
    };
    v.copysign(l)
}

const PQ_M1: f64 = 2610.0 / 16384.0;
const PQ_M2: f64 = 2523.0 / 4096.0 * 128.0;
const PQ_C1: f64 = 3424.0 / 4096.0;
const PQ_C2: f64 = 2413.0 / 4096.0 * 32.0;
const PQ_C3: f64 = 2392.0 / 4096.0 * 32.0;

/// PQ signal (0–1) to cd/m².
pub fn pq_eotf(v: f64) -> f64 {
    let p = v.max(0.0).powf(1.0 / PQ_M2);
    10000.0 * ((p - PQ_C1).max(0.0) / (PQ_C2 - PQ_C3 * p)).powf(1.0 / PQ_M1)
}

/// cd/m² to PQ signal.
pub fn pq_inverse_eotf(nits: f64) -> f64 {
    let y = (nits / 10000.0).clamp(0.0, 1.0).powf(PQ_M1);
    ((PQ_C1 + PQ_C2 * y) / (1.0 + PQ_C3 * y)).powf(PQ_M2)
}

const HLG_A: f64 = 0.178_832_77;
const HLG_B: f64 = 1.0 - 4.0 * HLG_A;
const HLG_C: f64 = 0.559_910_729_529_388_9; // 0.5 − a·ln(4a)

/// HLG signal to scene light (0–1).
pub fn hlg_inverse_oetf(v: f64) -> f64 {
    let v = v.max(0.0);
    if v <= 0.5 {
        v * v / 3.0
    } else {
        (((v - HLG_C) / HLG_A).exp() + HLG_B) / 12.0
    }
}

/// Scene light (0–1) to HLG signal.
pub fn hlg_oetf(e: f64) -> f64 {
    let e = e.max(0.0);
    if e <= 1.0 / 12.0 {
        (3.0 * e).sqrt()
    } else {
        HLG_A * (12.0 * e - HLG_B).ln() + HLG_C
    }
}

/// An encoded RGB value in `source` to the working space (linear, BT.709 primaries, 1.0 at reference white).
pub fn to_working(rgb: [f64; 3], source: Source) -> [f64; 3] {
    mul_vec(source.primaries.to_working(), light(rgb, source.transfer))
}

/// An encoded RGB value as linear display light on its own primaries, 1.0 at reference white.
fn light(rgb: [f64; 3], transfer: Transfer) -> [f64; 3] {
    match transfer {
        Transfer::Srgb => rgb.map(srgb_decode),
        Transfer::Linear => rgb,
        Transfer::Pq => rgb.map(|v| pq_eotf(v) / REFERENCE_WHITE),
        Transfer::Hlg => {
            // the scene's light through BT.2100's OOTF onto a 1000 cd/m² display
            let e = rgb.map(hlg_inverse_oetf);
            let (kr, kb) = Primaries::Bt2020.luma();
            let y = kr * e[0] + (1.0 - kr - kb) * e[1] + kb * e[2];
            let k = HLG_PEAK * y.max(0.0).powf(HLG_GAMMA - 1.0) / REFERENCE_WHITE;
            e.map(|v| v * k)
        }
        // scene light taken as the working space's light: grey at 0.18, reference white's 1.0 a little over 90 %
        // reflectance
        _ => rgb.map(|v| camera::decode(v, transfer)),
    }
}

/// HDR footage's display light (its own primaries, 1.0 at reference white) brought within an SDR output's range:
/// BT.2390's EETF (BT.2408 annex 5), a Hermite roll-off in PQ from the footage's `peak` (cd/m², Source::peak) down to
/// reference white, applied to the brightest channel with the others scaled by as much, so a colour keeps its hue and
/// no channel clips first. Below the knee (`1.5 · maxLum − 0.5` in PQ: 88 cd/m² from 1000) nothing changes; footage
/// that peaks at reference white (an SDR film written as PQ) is not changed at all. The shaders' `tone_map` is the
/// same.
pub fn tone_map(l: [f64; 3], peak: f64) -> [f64; 3] {
    let m = l[0].max(l[1]).max(l[2]) * REFERENCE_WHITE;
    if m <= 0.0 {
        return l;
    }
    let top = pq_inverse_eotf(peak);
    let e1 = pq_inverse_eotf(m.min(peak)) / top;
    let max_lum = pq_inverse_eotf(REFERENCE_WHITE) / top;
    let ks = 1.5 * max_lum - 0.5;
    let e2 = if e1 <= ks {
        e1
    } else {
        let t = (e1 - ks) / (1.0 - ks);
        let (t2, t3) = (t * t, t * t * t);
        (2.0 * t3 - 3.0 * t2 + 1.0) * ks
            + (t3 - 2.0 * t2 + t) * (1.0 - ks)
            + (-2.0 * t3 + 3.0 * t2) * max_lum
    };
    let k = pq_eotf(e2 * top) / m;
    l.map(|v| v * k)
}

/// An encoded RGB value in `source` to the working space as a frame in `out` draws it: HDR and camera Log footage in an
/// SDR output (sRGB's curve: sRGB, Display P3) is tone mapped (`tone_map`) on its way in, as the shaders'
/// source_to_working does. A Log value is `code / 1023` ([`camera`]).
pub fn to_working_in(rgb: [f64; 3], source: Source, out: Output) -> [f64; 3] {
    let l = light(rgb, source.transfer);
    let l = if (source.is_hdr() || source.is_log()) && out.transfer() == Transfer::Srgb {
        tone_map(l, source.peak())
    } else {
        l
    };
    mul_vec(source.primaries.to_working(), l)
}

/// A working-space value to `out`'s encoded RGB: what the present pass writes (straight, not premultiplied).
pub fn from_working(w: [f64; 3], out: Output) -> [f64; 3] {
    let rgb = mul_vec(out.primaries().from_working(), w);
    match out.transfer() {
        Transfer::Srgb => rgb.map(|v| srgb_encode(v.clamp(0.0, 1.0))),
        Transfer::Linear => rgb,
        Transfer::Pq => rgb.map(|v| pq_inverse_eotf(v.max(0.0) * REFERENCE_WHITE)),
        Transfer::Hlg => {
            let d = rgb.map(|v| (v.max(0.0) * REFERENCE_WHITE / HLG_PEAK).min(1.0));
            let (kr, kb) = Primaries::Bt2020.luma();
            let yd = kr * d[0] + (1.0 - kr - kb) * d[1] + kb * d[2];
            if yd <= 0.0 {
                return [0.0; 3];
            }
            // the OOTF undone: display light back to scene light, Ys = Yd^(1/γ)
            let k = yd.powf((1.0 - HLG_GAMMA) / HLG_GAMMA);
            d.map(|v| hlg_oetf(v * k))
        }
        // no output is written in a camera's Log; its curve, should one be
        log => rgb.map(|v| camera::encode(v, log)),
    }
}

fn wgsl_mat(name: &str, m: Mat3) -> String {
    // WGSL's mat3x3 takes columns
    let c = |j: usize| format!("vec3<f32>({:.9}, {:.9}, {:.9})", m[0][j], m[1][j], m[2][j]);
    format!(
        "const {name} = mat3x3<f32>({}, {}, {});\n",
        c(0),
        c(1),
        c(2)
    )
}

/// Shared colour functions with the constants written from this module's own matrices.
pub fn wgsl() -> String {
    let mut s = String::from("// written by engine/src/colour.rs (wgsl)\n");
    s += &wgsl_mat("P3_TO_WORKING", Primaries::DisplayP3.to_working());
    s += &wgsl_mat("BT2020_TO_WORKING", Primaries::Bt2020.to_working());
    // every other source's primaries (a camera's gamut) by their id, colour.wgsl primaries_to_working
    s += "fn camera_gamut_to_working(id: u32) -> mat3x3<f32> {\n  switch id {\n";
    for p in Primaries::ALL {
        if p.id() >= 3.0 {
            let m = wgsl_mat("M", p.to_working());
            let m = m.trim_start_matches("const M = ").trim_end_matches(";\n");
            s += &format!("    case {}u: {{ return {m}; }}\n", p.id() as u32);
        }
    }
    s += "    default: { return mat3x3<f32>(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, 1.0)); }\n  }\n}\n";
    // any gamut by its id to BT.709's linear light and back: a colour space transform's ends (a camera's gamut, or
    // BT.2020, Apple Log's)
    for (name, to) in [("gamut_to_bt709", true), ("bt709_to_gamut", false)] {
        s += &format!("fn {name}(id: u32) -> mat3x3<f32> {{\n  switch id {{\n");
        for p in Primaries::ALL {
            if p.id() >= 1.0 {
                let m = wgsl_mat("M", if to { p.to_working() } else { p.from_working() });
                let m = m.trim_start_matches("const M = ").trim_end_matches(";\n");
                s += &format!("    case {}u: {{ return {m}; }}\n", p.id() as u32);
            }
        }
        s += "    default: { return mat3x3<f32>(vec3(1.0, 0.0, 0.0), vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, 1.0)); }\n  }\n}\n";
    }
    s += &camera::wgsl();
    s += &format!(
        "const REFERENCE_WHITE: f32 = {REFERENCE_WHITE:.1};\nconst HLG_PEAK: f32 = {HLG_PEAK:.1};\nconst HLG_GAMMA: f32 = {HLG_GAMMA:.2};\nconst HDR_PEAK: f32 = {HDR_PEAK:.1};\nconst LOG_PEAK: f32 = {LOG_PEAK:.1};\n"
    );
    s += &format!(
        "const BT2020_KR: f32 = {:.4};\nconst BT2020_KB: f32 = {:.4};\n",
        Primaries::Bt2020.luma().0,
        Primaries::Bt2020.luma().1
    );
    s += include_str!("colour.wgsl");
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64, eps: f64) -> bool {
        (a - b).abs() <= eps
    }

    #[test]
    fn bt709_to_xyz_is_the_published_matrix() {
        // IEC 61966-2-1's, to its four places
        let m = Primaries::Bt709.to_xyz();
        let want = [
            [0.4124, 0.3576, 0.1805],
            [0.2126, 0.7152, 0.0722],
            [0.0193, 0.1192, 0.9505],
        ];
        for r in 0..3 {
            for c in 0..3 {
                assert!(close(m[r][c], want[r][c], 1e-4), "{r},{c}: {}", m[r][c]);
            }
        }
    }

    #[test]
    fn bt2020_to_bt709_is_bt2087s() {
        // BT.2087's matrix the other way round (BT.2020 to BT.709)
        let m = Primaries::Bt2020.to_working();
        let want = [
            [1.6605, -0.5876, -0.0728],
            [-0.1246, 1.1329, -0.0083],
            [-0.0182, -0.1006, 1.1187],
        ];
        for r in 0..3 {
            for c in 0..3 {
                assert!(close(m[r][c], want[r][c], 1e-3), "{r},{c}: {}", m[r][c]);
            }
        }
    }

    #[test]
    fn white_stays_white_in_every_space() {
        for p in [Primaries::Bt709, Primaries::DisplayP3, Primaries::Bt2020] {
            let w = mul_vec(p.to_working(), [1.0, 1.0, 1.0]);
            assert!(w.iter().all(|v| close(*v, 1.0, 1e-9)), "{p:?}: {w:?}");
        }
    }

    #[test]
    fn p3_red_is_outside_srgb() {
        let w = to_working(
            [1.0, 0.0, 0.0],
            Source {
                primaries: Primaries::DisplayP3,
                transfer: Transfer::Srgb,
                peak: 0,
            },
        );
        assert!(w[0] > 1.0 && w[1] < 0.0 && w[2] < 0.0, "{w:?}");
        // and comes back out of a Display P3 output as it went in
        let back = from_working(w, Output::DisplayP3);
        assert!(
            close(back[0], 1.0, 1e-9) && close(back[1], 0.0, 1e-9),
            "{back:?}"
        );
    }

    #[test]
    fn pq_reference_white_is_58_percent() {
        let v = pq_inverse_eotf(REFERENCE_WHITE);
        assert!(close(v, 0.5807, 1e-3), "{v}");
        assert!(close(pq_eotf(v), REFERENCE_WHITE, 1e-6));
        let out = from_working([1.0, 1.0, 1.0], Output::Pq);
        assert!(out.iter().all(|c| close(*c, v, 1e-9)), "{out:?}");
    }

    #[test]
    fn hlg_reference_white_is_75_percent() {
        let out = from_working([1.0, 1.0, 1.0], Output::Hlg);
        assert!(out.iter().all(|c| close(*c, 0.75, 2e-3)), "{out:?}");
        let back = to_working(
            out,
            Source {
                primaries: Primaries::Bt2020,
                transfer: Transfer::Hlg,
                peak: 0,
            },
        );
        assert!(back.iter().all(|c| close(*c, 1.0, 1e-6)), "{back:?}");
    }

    #[test]
    fn hlg_and_pq_round_trip_colours() {
        for out in [Output::Pq, Output::Hlg, Output::DisplayP3] {
            let s = Source {
                primaries: out.primaries(),
                transfer: out.transfer(),
                peak: 0,
            };
            for w in [[0.2, 0.5, 0.9], [0.05, 0.02, 0.01], [0.9, 0.8, 0.1]] {
                let back = to_working(from_working(w, out), s);
                for i in 0..3 {
                    assert!(close(back[i], w[i], 1e-6), "{out:?} {w:?} → {back:?}");
                }
            }
        }
    }

    #[test]
    fn srgb_is_mirrored_and_round_trips() {
        for v in [-1.5, -0.5, -0.01, 0.0, 0.002, 0.3, 1.0, 2.5] {
            assert!(close(srgb_decode(srgb_encode(v)), v, 1e-12));
        }
        assert!(close(srgb_encode(-0.5), -srgb_encode(0.5), 1e-12));
    }

    #[test]
    fn ffmpeg_tags_read_back() {
        for out in [Output::Srgb, Output::DisplayP3, Output::Pq, Output::Hlg] {
            let [p, t, _] = out.ffmpeg_tags();
            let s = Source::from_ffmpeg(Some(p), Some(t));
            assert_eq!(s.primaries, out.primaries(), "{out:?}");
            assert_eq!(s.transfer, out.transfer(), "{out:?}");
        }
        assert!(Source::from_ffmpeg(None, None).is_srgb());
    }

    #[test]
    fn tone_map_keeps_what_is_under_the_knee_and_rolls_the_peak_onto_reference_white() {
        // BT.2390: below KS = 1.5·maxLum − 0.5 (in PQ, normalised to the source's peak) the EETF is the identity
        let top = pq_inverse_eotf(HDR_PEAK);
        let ks = 1.5 * pq_inverse_eotf(REFERENCE_WHITE) / top - 0.5;
        let knee = pq_eotf(ks * top);
        assert!(close(knee, 87.8, 0.5), "knee at {knee} cd/m²");
        for nits in [0.0, 1.0, 20.0, 60.0, knee - 0.01] {
            let l = nits / REFERENCE_WHITE;
            assert!(close(tone_map([l; 3], HDR_PEAK)[0], l, 1e-12), "{nits}");
        }
        // the source's peak, and anything over it, lands on reference white
        for nits in [HDR_PEAK, 4000.0, 10000.0] {
            let out = tone_map([nits / REFERENCE_WHITE; 3], HDR_PEAK);
            assert!(close(out[0], 1.0, 1e-9), "{nits}: {out:?}");
        }
        // continuous and rising through the knee, never past white
        let mut last = 0.0;
        for i in 0..=2000 {
            let nits = i as f64 * 0.5 + 50.0;
            let v = tone_map([nits / REFERENCE_WHITE; 3], HDR_PEAK)[0];
            assert!(
                v >= last - 1e-12 && v <= 1.0 + 1e-12,
                "{nits}: {v} after {last}"
            );
            last = v;
        }
        // reference white itself comes down to about 150 cd/m²
        let w = tone_map([1.0; 3], HDR_PEAK)[0] * REFERENCE_WHITE;
        assert!(w > 140.0 && w < 160.0, "{w}");
    }

    #[test]
    fn tone_map_keeps_a_colour_s_hue() {
        let c = [5.0, 1.0, 0.25];
        let out = tone_map(c, HDR_PEAK);
        assert!(close(out[0], 1.0, 1e-9), "{out:?}");
        assert!(
            close(out[1] / out[0], 0.2, 1e-12) && close(out[2] / out[0], 0.05, 1e-12),
            "{out:?}"
        );
    }

    #[test]
    fn only_hdr_footage_in_an_sdr_output_is_tone_mapped() {
        let pq = Source {
            primaries: Primaries::Bt2020,
            transfer: Transfer::Pq,
            peak: 0,
        };
        let hdr = [pq_inverse_eotf(1000.0); 3];
        assert!(close(to_working_in(hdr, pq, Output::Srgb)[0], 1.0, 1e-6));
        assert!(close(
            to_working_in(hdr, pq, Output::DisplayP3)[0],
            1.0,
            1e-6
        ));
        for out in [Output::Pq, Output::Hlg, Output::ExtendedLinear] {
            assert_eq!(to_working_in(hdr, pq, out), to_working(hdr, pq), "{out:?}");
        }
        let srgb = Source::SRGB;
        assert_eq!(
            to_working_in([0.5; 3], srgb, Output::Srgb),
            to_working([0.5; 3], srgb)
        );
    }

    #[test]
    fn camera_log_highlights_roll_off_into_sdr_and_are_kept_in_hdr() {
        let slog3 = Source::interpret("slog3-sgamut3cine").unwrap();
        // S-Log3's top code: about 38× reference white of scene light
        let top = to_working([1.0; 3], slog3);
        assert!(top.iter().all(|v| *v > 30.0), "{top:?}");
        let sdr = to_working_in([1.0; 3], slog3, Output::Srgb);
        assert!(sdr.iter().all(|v| *v <= 1.0 + 1e-6), "{sdr:?}");
        for out in [Output::Pq, Output::Hlg, Output::ExtendedLinear] {
            assert_eq!(to_working_in([1.0; 3], slog3, out), top, "{out:?}");
        }
        // grey (code 420) is under the knee: the same in SDR as in HDR, scene light as it was
        let grey = [420.0 / 1023.0; 3];
        let g = to_working_in(grey, slog3, Output::Srgb);
        let scene = to_working(grey, slog3);
        assert!(
            (0..3).all(|c| close(g[c], scene[c], 1e-9)),
            "{g:?} vs {scene:?}"
        );
        assert!(g.iter().all(|v| close(*v, 0.18, 1e-3)), "{g:?}");
        assert_eq!(slog3.peak(), LOG_PEAK);
        assert!(slog3.is_log() && !slog3.is_hdr());
    }

    #[test]
    fn a_clip_s_own_peak_is_where_its_tone_mapping_starts() {
        let pq = Source::from_ffmpeg(Some("bt2020"), Some("smpte2084"));
        assert_eq!(pq.peak(), HDR_PEAK);
        // MaxCLL first, else the mastering display's; HLG and SDR keep none
        assert_eq!(pq.with_light(Some(4000.0), Some(1000.0)).peak, 4000);
        assert_eq!(pq.with_light(Some(0.0), Some(1000.0)).peak, 1000);
        assert_eq!(pq.with_light(None, None).peak(), HDR_PEAK);
        let hlg = Source::from_ffmpeg(Some("bt2020"), Some("arib-std-b67"));
        assert_eq!(hlg.with_light(Some(4000.0), None).peak(), HDR_PEAK);
        // an SDR film written as PQ (MaxCLL at reference white) comes back as it was, its whites white
        let film = pq.with_light(Some(203.0), Some(1000.0));
        for nits in [10.0, 100.0, 150.0, 203.0] {
            let v = to_working_in([pq_inverse_eotf(nits); 3], film, Output::Srgb);
            let want = mul_vec(Primaries::Bt2020.to_working(), [nits / REFERENCE_WHITE; 3]);
            assert!(close(v[1], want[1], 1e-6), "{nits}: {v:?}");
        }
        // a 4000 cd/m² clip rolls 4000 onto white and keeps more of 1000 than a 1000 cd/m² clip would
        let bright = pq.with_light(Some(4000.0), None);
        assert!(close(
            tone_map([4000.0 / REFERENCE_WHITE; 3], bright.peak())[0],
            1.0,
            1e-9
        ));
        assert!(tone_map([1000.0 / REFERENCE_WHITE; 3], bright.peak())[0] < 1.0);
        // the shader reads the peak back from the transfer's id
        let [t, _] = bright.ids();
        assert!(t > 1.5 && t < 2.5 && close(((t - 2.0) * 25_000.0) as f64, 4000.0, 0.5));
        assert_eq!(pq.ids()[0], 2.0);
    }
}

#[cfg(test)]
mod icc_tests {
    use super::*;

    /// Compact ICC profiles (saucecontrol/Compact-ICC-Profiles, CC0): the ones a phone or an editor embeds.
    #[test]
    fn embedded_profiles_are_read_as_the_colours_they_are() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("fixture/icc");
        let read = |f: &str| Source::from_icc(&std::fs::read(dir.join(f)).unwrap());
        let p3 = Source {
            primaries: Primaries::DisplayP3,
            transfer: Transfer::Srgb,
            peak: 0,
        };
        assert_eq!(read("DisplayP3.icc"), Some(p3));
        assert_eq!(read("DisplayP3-v2.icc"), Some(p3));
        assert_eq!(read("sRGB.icc"), Some(Source::SRGB));
        // Adobe RGB's gamma 2.2: a curve the renderer has not
        assert_eq!(read("AdobeCompat.icc"), None);
        // BT.2020 with BT.709's camera curve, not sRGB's
        assert_eq!(read("Rec2020.icc"), None);
        assert_eq!(Source::from_icc(b"not a profile"), None);
    }
}
