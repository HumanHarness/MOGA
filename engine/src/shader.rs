//! A `<Shader>`'s fragment shader: GLSL as WebGL 1 writes it (`gl_FragCoord` from the bottom left, `gl_FragColor`,
//! loose `uniform`s), turned into a GLSL 450 module naga reads, checked, and written out as WGSL for wgpu.
//!
//! What it sees: `uRes` (the size it draws at, px), `uT` (seconds, the element's own time) and each `uniform` it
//! declares, given by the element's attribute of the same name (an array's element i by `name_i`). Numbers, vectors
//! and colours (sRGB, straight, 0–1). What it writes is premultiplied, as in a WebGL canvas (`vec4(col * a, a)`).
//!
//! A filter (a `<Shader in={ref(..)}>`, an effect of its layer) also declares `uniform sampler2D uIn;`, the picture
//! it takes: `texture2D(uIn, uv)` gives it as a WebGL texture would (premultiplied sRGB, uv from the bottom left over
//! `uRes`, the layer's bounds), and what it writes goes back into the layer in linear light. An optional `uMap` samples a
//! second node of that layer in the same coordinates.

use std::collections::HashMap;
use std::sync::Arc;

/// One uniform in the block, where std140 puts it.
#[derive(Debug, Clone, PartialEq)]
pub struct Uniform {
    pub name: String,
    /// floats in one element: 1 to 4 (an int is 1)
    pub width: usize,
    pub int: bool,
    /// elements: 1 unless an array
    pub count: usize,
    /// bytes from the block's start, and between an array's elements
    pub offset: usize,
    pub stride: usize,
}

/// A shader ready to draw: its WGSL, and the block its uniforms fill.
#[derive(Debug)]
pub struct Prepared {
    pub wgsl: String,
    pub uniforms: Vec<Uniform>,
    /// the block's size in bytes (a multiple of 16)
    pub size: usize,
    /// a filter: it reads `uIn` (a texture and a sampler at set 1, bindings 0 and 1), and writes linear premultiplied
    /// light; the block ends with `moga_box` (the bounds' top left in the layer's texture, px, and that texture's size)
    pub takes_in: bool,
    /// A second picture, drawn into its own layer texture and bound at set 2.
    pub takes_map: bool,
}

/// The uniform a filter's block ends with: where its bounds sit in the layer's texture.
pub const BOX: &str = "moga_box";

impl Prepared {
    /// The block's bytes: `uRes`, `uT`, and each uniform from `values` by name (an array's element i from
    /// `name_i`, or from `name` for all of them in a row), zero where none is given.
    pub fn block(&self, res: [f32; 2], time: f32, values: &[(String, Vec<f64>)]) -> Vec<u8> {
        let mut out = vec![0u8; self.size];
        let mut put = |at: usize, v: f32, int: bool| {
            let b = if int {
                (v as i32).to_le_bytes()
            } else {
                v.to_le_bytes()
            };
            out[at..at + 4].copy_from_slice(&b);
        };
        let given: HashMap<&str, &[f64]> = values
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_slice()))
            .collect();
        for u in &self.uniforms {
            let row = |i: usize| -> Option<Vec<f32>> {
                if u.name == "uRes" {
                    return Some(res.to_vec());
                }
                if u.name == "uT" {
                    return Some(vec![time]);
                }
                if u.count > 1
                    && let Some(v) = given.get(format!("{}_{i}", u.name).as_str())
                {
                    return Some(v.iter().map(|&x| x as f32).collect());
                }
                let all = given.get(u.name.as_str())?;
                let w = u.width;
                Some(
                    all.get(i * w..(i + 1) * w)
                        .or(if i == 0 { Some(all) } else { None })?
                        .iter()
                        .map(|&x| x as f32)
                        .collect(),
                )
            };
            for i in 0..u.count {
                if let Some(v) = row(i) {
                    for (j, x) in v.iter().take(u.width).enumerate() {
                        put(u.offset + i * u.stride + j * 4, *x, u.int);
                    }
                }
            }
        }
        out
    }
}

/// Why a shader does not compile, and the line of its own source (from 1) the compiler stopped at, when it can tell.
#[derive(Debug, Clone, PartialEq)]
pub struct ShaderError {
    pub message: String,
    pub line: Option<usize>,
}

impl std::fmt::Display for ShaderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self.line {
            Some(l) => write!(f, "line {l}: {}", self.message),
            None => f.write_str(&self.message),
        }
    }
}

/// GLSL as WebGL writes it, ready for wgpu; or why it is not.
pub fn prepare(frag: &str) -> Result<Prepared, String> {
    check(frag).map_err(|e| e.to_string())
}

/// As [`prepare`], with the line of `frag` an error is on: the wrapped source's line found again in `frag` by its
/// text (the lifted `uniform`s and the wrapper never hold an error of the author's).
pub fn check(frag: &str) -> Result<Prepared, ShaderError> {
    prepare_inner(frag).map_err(|(message, at)| {
        let line = at.and_then(|text| {
            let text = text.trim();
            (!text.is_empty())
                .then(|| frag.lines().position(|l| l.trim() == text).map(|i| i + 1))
                .flatten()
        });
        ShaderError { message, line }
    })
}

/// The work of [`check`]: an error with the text of the wrapped source's line it points at, when it points at one.
fn prepare_inner(frag: &str) -> Result<Prepared, (String, Option<String>)> {
    let mut uniforms: Vec<(String, String, usize)> = vec![
        ("vec2".into(), "uRes".into(), 1),
        ("float".into(), "uT".into(), 1),
    ];
    let mut body = String::new();
    let mut takes_in = false;
    let mut takes_map = false;
    for statement in split_statements(frag) {
        let s = statement.trim();
        if s.starts_with("precision ") || s.starts_with("#version") {
            continue;
        }
        if let Some(decl) = s.strip_prefix("uniform ") {
            let decl = decl.trim_end_matches(';').trim();
            let (ty, rest) = decl.split_once(char::is_whitespace).ok_or_else(|| {
                (
                    format!("`uniform {decl}` names no uniform"),
                    Some(s.to_owned()),
                )
            })?;
            for name in rest.split(',') {
                let name = name.trim();
                let (name, count) = match name.split_once('[') {
                    Some((n, c)) => (
                        n.trim(),
                        c.trim_end_matches(']')
                            .trim()
                            .parse::<usize>()
                            .map_err(|_| {
                                (
                                    format!("`{name}`: an array's length is a number"),
                                    Some(s.to_owned()),
                                )
                            })?,
                    ),
                    None => (name, 1),
                };
                if ty == "sampler2D" {
                    match name {
                        "uIn" if !takes_in && !decl.contains('[') => takes_in = true,
                        "uMap" if !takes_map && !decl.contains('[') => takes_map = true,
                        _ => {
                            return Err((
                                format!(
                                    "invalid sampler2D `{name}`: declare `uIn` and optionally `uMap`, each once, without arrays"
                                ),
                                Some(s.to_owned()),
                            ));
                        }
                    }
                    continue;
                }
                if !matches!(ty, "float" | "vec2" | "vec3" | "vec4" | "int") {
                    return Err((
                        format!(
                            "uniform `{name}` is a {ty}; a shader takes float, vec2, vec3, vec4 and int uniforms"
                        ),
                        Some(s.to_owned()),
                    ));
                }
                if name == "uRes" || name == "uT" {
                    continue;
                }
                uniforms.push((ty.into(), name.into(), count.max(1)));
            }
            continue;
        }
        body.push_str(&statement);
    }
    if takes_map && !takes_in {
        return Err((
            "a filter with `uMap` also needs `uniform sampler2D uIn;`".into(),
            None,
        ));
    }
    if takes_in {
        uniforms.push(("vec4".into(), BOX.into(), 1));
    }
    // std140: a vec3 or vec4 at 16, a vec2 at 8; an array's elements 16 apart
    let mut layout = vec![];
    let mut at = 0usize;
    for (ty, name, count) in &uniforms {
        let width = match ty.as_str() {
            "vec2" => 2,
            "vec3" => 3,
            "vec4" => 4,
            _ => 1,
        };
        let align = if *count > 1 {
            16
        } else {
            [4, 4, 8, 16, 16][width]
        };
        let stride = if *count > 1 { 16 } else { width * 4 };
        at = at.div_ceil(align) * align;
        layout.push(Uniform {
            name: name.clone(),
            width,
            int: ty == "int",
            count: *count,
            offset: at,
            stride,
        });
        at += if *count > 1 {
            stride * count
        } else {
            width * 4
        };
    }
    let size = at.div_ceil(16).max(1) * 16;
    let members: String = uniforms
        .iter()
        .map(|(ty, name, count)| {
            if *count > 1 {
                format!("  {ty} {name}[{count}];\n")
            } else {
                format!("  {ty} {name};\n")
            }
        })
        .collect();
    // a filter's picture: the layer's texture (linear, premultiplied) as WebGL would give it, premultiplied sRGB
    let map = if takes_map {
        "layout(set = 2, binding = 0) uniform texture2D uMap;\n"
    } else {
        ""
    };
    let input = if takes_in {
        "layout(set = 1, binding = 0) uniform texture2D uIn;\n\
         layout(set = 1, binding = 1) uniform sampler moga_in_s;\n\
         vec3 moga_encode(vec3 c) {\n\
           c = clamp(c, 0.0, 1.0);\n\
           return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));\n\
         }\n\
         vec3 moga_decode(vec3 c) {\n\
           return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));\n\
         }\n\
         vec2 moga_uv(vec2 uv) {\n\
           vec2 px = moga_box.xy + vec2(uv.x, 1.0 - uv.y) * uRes;\n\
           return px / moga_box.zw;\n\
         }\n\
         vec4 moga_sample(vec4 c) {\n\
           vec3 s = c.a > 0.0 ? moga_encode(c.rgb / c.a) : vec3(0.0);\n\
           return vec4(s * c.a, c.a);\n\
         }\n\
         #define texture2D(s, uv) moga_sample(texture(sampler2D(s, moga_in_s), moga_uv(uv)))\n"
    } else {
        ""
    };
    let at = if takes_in { "moga_box.xy" } else { "vec2(0.0)" };
    let out = if takes_in {
        // back into the layer: linear, premultiplied (clamped to 0-1 first, as WebGL clamps what it writes)
        "moga_out = c.a > 0.0 ? vec4(moga_decode(min(c.rgb / c.a, vec3(1.0))) * c.a, c.a) : vec4(0.0);"
    } else {
        // WebGL's canvas holds what it writes premultiplied (clamped to 0-1, as WebGL clamps it); the texture is laid
        // down as a straight picture, so it is unpremultiplied here
        "moga_out = c.a > 0.0 ? vec4(min(c.rgb / c.a, vec3(1.0)), c.a) : vec4(0.0);"
    };
    let src = format!(
        "#version 450\n\
         layout(set = 0, binding = 0) uniform MogaUniforms {{\n{members}}};\n\
         layout(location = 0) out vec4 moga_out;\n\
         {map}{input}\
         vec4 moga_FragCoord;\n\
         vec4 moga_FragColor;\n\
         #define gl_FragCoord moga_FragCoord\n\
         #define gl_FragColor moga_FragColor\n\
         #define main moga_main\n\
         {body}\n\
         #undef main\n\
         #undef gl_FragCoord\n\
         #undef gl_FragColor\n\
         void main() {{\n\
           vec2 p = gl_FragCoord.xy - {at};\n\
           moga_FragCoord = vec4(p.x, uRes.y - p.y, gl_FragCoord.z, gl_FragCoord.w);\n\
           moga_FragColor = vec4(0.0);\n\
           moga_main();\n\
           vec4 c = clamp(moga_FragColor, 0.0, 1.0);\n\
           {out}\n\
         }}\n"
    );
    let module = naga::front::glsl::Frontend::default()
        .parse(
            &naga::front::glsl::Options::from(naga::ShaderStage::Fragment),
            &src,
        )
        .map_err(|e| {
            let message = e
                .emit_to_string(&src)
                .lines()
                .find(|l| l.starts_with("error"))
                .unwrap_or("the shader does not compile")
                .to_owned();
            let at = e
                .errors
                .first()
                .map(|x| source_line(&src, x.meta.location(&src).line_number));
            (message, at)
        })?;
    let info = naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::default(),
    )
    .validate(&module)
    .map_err(|e| {
        let message = e
            .emit_to_string(&src)
            .lines()
            .next()
            .unwrap_or("the shader is not valid")
            .to_owned();
        let at = e.location(&src).map(|l| source_line(&src, l.line_number));
        (message, at)
    })?;
    let wgsl =
        naga::back::wgsl::write_string(&module, &info, naga::back::wgsl::WriterFlags::empty())
            .map_err(|e| (e.to_string(), None))?;
    Ok(Prepared {
        wgsl,
        uniforms: layout,
        size,
        takes_in,
        takes_map,
    })
}

/// The text of line `n` (from 1) of `src`.
fn source_line(src: &str, n: u32) -> String {
    src.lines()
        .nth(n.saturating_sub(1) as usize)
        .unwrap_or("")
        .to_owned()
}

/// The source in top-level statements (a declaration up to its `;`, a function up to its closing brace, a
/// preprocessor line up to its end), so loose `uniform`s can be lifted out; comments kept with what follows them.
fn split_statements(src: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    let mut depth = 0i32;
    let mut chars = src.chars().peekable();
    while let Some(c) = chars.next() {
        cur.push(c);
        match c {
            '/' if chars.peek() == Some(&'/') => {
                for d in chars.by_ref() {
                    cur.push(d);
                    if d == '\n' {
                        break;
                    }
                }
            }
            '/' if chars.peek() == Some(&'*') => {
                let mut last = ' ';
                for d in chars.by_ref() {
                    cur.push(d);
                    if last == '*' && d == '/' {
                        break;
                    }
                    last = d;
                }
            }
            '#' if depth == 0 && cur.trim() == "#" => {
                for d in chars.by_ref() {
                    cur.push(d);
                    if d == '\n' {
                        break;
                    }
                }
                out.push(std::mem::take(&mut cur));
            }
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    out.push(std::mem::take(&mut cur));
                }
            }
            ';' if depth == 0 => out.push(std::mem::take(&mut cur)),
            _ => {}
        }
    }
    out.push(cur);
    // a statement's leading comment lines stay with it, so `uniform` is found after them
    out.into_iter()
        .flat_map(|s| {
            let trimmed = strip_comments(&s);
            if trimmed.trim_start().starts_with("uniform ")
                || trimmed.trim_start().starts_with("precision ")
            {
                vec![trimmed]
            } else {
                vec![s]
            }
        })
        .collect()
}

fn strip_comments(s: &str) -> String {
    s.lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Prepared shaders by their source, so a frame does not read the same one again.
#[derive(Default)]
pub struct Cache(HashMap<Arc<str>, Result<Arc<Prepared>, String>>);

impl Cache {
    pub fn get(&mut self, frag: &str) -> Result<Arc<Prepared>, String> {
        if let Some(p) = self.0.get(frag) {
            return p.clone();
        }
        let p = prepare(frag).map(Arc::new);
        self.0.insert(Arc::from(frag), p.clone());
        p
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_webgl_shader_reads_with_its_uniforms_where_std140_puts_them() {
        let p = prepare(
            "precision highp float;\n// a pool of colour\nuniform vec3 uBase;\nuniform vec3 uC[4];\nuniform float uSpeed;\n\
             float wave(float x) { return sin(x); }\n\
             void main() { vec2 q = gl_FragCoord.xy / uRes; gl_FragColor = vec4(uBase * wave(uT * uSpeed) + uC[1] * q.x, 1.0); }",
        )
        .unwrap();
        let at: Vec<(&str, usize)> = p
            .uniforms
            .iter()
            .map(|u| (u.name.as_str(), u.offset))
            .collect();
        assert_eq!(
            at,
            [
                ("uRes", 0),
                ("uT", 8),
                ("uBase", 16),
                ("uC", 32),
                ("uSpeed", 96)
            ]
        );
        assert_eq!(p.size, 112);
        assert!(p.wgsl.contains("fn main"), "{}", p.wgsl);
        let b = p.block(
            [100.0, 50.0],
            2.0,
            &[
                ("uC_1".into(), vec![0.5, 0.25, 1.0]),
                ("uSpeed".into(), vec![3.0]),
            ],
        );
        let f = |at: usize| f32::from_le_bytes(b[at..at + 4].try_into().unwrap());
        assert_eq!((f(0), f(4), f(8)), (100.0, 50.0, 2.0));
        assert_eq!((f(48), f(52), f(56), f(96)), (0.5, 0.25, 1.0, 3.0));
    }

    #[test]
    fn a_shader_that_does_not_compile_says_why() {
        let e = prepare("void main() { gl_FragColor = vec4(nope, 1.0); }").unwrap_err();
        assert!(!e.is_empty());
        assert!(
            prepare("uniform sampler2D tex; void main() {}")
                .unwrap_err()
                .contains("uIn")
        );
    }

    #[test]
    fn a_filter_keeps_each_texture_and_rejects_invalid_samplers() {
        let shader = prepare("uniform sampler2D uIn, uMap; void main() { vec2 uv = gl_FragCoord.xy / uRes; gl_FragColor = texture2D(uMap, uv) + texture2D(uIn, uv); }").unwrap();
        assert!(shader.takes_in && shader.takes_map);
        assert!(shader.wgsl.contains("@group(2)"), "{}", shader.wgsl);
        for decl in ["uMap", "uIn, uIn", "uIn, uMap[1]", "uIn, uMap, uOther"] {
            assert!(
                prepare(&format!("uniform sampler2D {decl}; void main() {{}}")).is_err(),
                "{decl}"
            );
        }
        assert!(
            prepare(
                "uniform sampler2D uIn; void main() { gl_FragColor = texture2D(uMap, vec2(0.0)); }"
            )
            .is_err()
        );
    }

    #[test]
    fn a_filter_reads_its_picture_as_uin_and_its_bounds_end_the_block() {
        let p = prepare(
            "precision mediump float;\nuniform sampler2D uIn;\nuniform float uAmount;\n\
             void main() { vec2 uv = gl_FragCoord.xy / uRes; vec4 c = texture2D(uIn, uv);\n\
             gl_FragColor = vec4(c.rgb * uAmount, c.a); }",
        )
        .unwrap();
        assert!(p.takes_in);
        let at: Vec<(&str, usize)> = p
            .uniforms
            .iter()
            .map(|u| (u.name.as_str(), u.offset))
            .collect();
        assert_eq!(at, [("uRes", 0), ("uT", 8), ("uAmount", 12), (BOX, 16)]);
        assert_eq!(p.size, 32);
        assert!(p.wgsl.contains("texture_2d"), "{}", p.wgsl);
        let b = p.block(
            [40.0, 20.0],
            0.0,
            &[(BOX.into(), vec![10.0, 5.0, 200.0, 100.0])],
        );
        let f = |at: usize| f32::from_le_bytes(b[at..at + 4].try_into().unwrap());
        assert_eq!((f(16), f(20), f(24), f(28)), (10.0, 5.0, 200.0, 100.0));
        assert!(
            !prepare("void main() { gl_FragColor = vec4(1.0); }")
                .unwrap()
                .takes_in
        );
    }
}
