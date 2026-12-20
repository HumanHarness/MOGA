//! A `<Shader>`'s fragment shader: GLSL as WebGL 1 writes it (`gl_FragCoord` from the bottom left, `gl_FragColor`,
//! loose `uniform`s), turned into a GLSL 450 module naga reads, checked, and written out as WGSL for wgpu.
//!
//! What it sees: `uRes` (the size it draws at, px), `uT` (seconds, the element's own time) and each `uniform` it
//! declares, given by the element's attribute of the same name (an array's element i by `name_i`). Numbers, vectors
//! and colours (sRGB, straight, 0–1). What it writes is premultiplied, as in a WebGL canvas (`vec4(col * a, a)`).
//!
//! A filter (a `<Shader in={ref(..)}>`, an effect of its layer) also declares `uniform sampler2D uIn;`, the one picture
//! it takes: `texture2D(uIn, uv)` gives it as a WebGL texture would (premultiplied sRGB, uv from the bottom left over
//! `uRes`, the layer's bounds), and what it writes goes back into the layer in linear light.
//!
//! A filter drawn in several steps reads each `<Step>`'s picture as a `sampler2D` of any other `u…` name, exactly as the
//! step wrote it: half floats, neither clamped nor encoded ([`Role`]). `uPx`, when declared, is how many of the pixels it
//! draws are one of the layer's, so a size in pixels looks the same at every preview quality.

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
    /// it reads its layer's picture, `uIn` (a texture and a sampler at set 1, bindings 0 and 1); a filter writes linear
    /// premultiplied light, and the block ends with `moga_box` (the bounds' top left in the layer's texture, px, and that texture's size)
    pub takes_in: bool,
    /// the steps' pictures it reads, by the `sampler2D` naming each: textures at the set after `uIn`'s (1 when it reads
    /// no `uIn`), bindings 0 up, and their one sampler after them; each has its [`PICTURE`] uniform in the block
    pub pictures: Vec<String>,
}

/// How a shader's picture is read and what it writes is kept.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Role {
    /// Use the layer's bounds and output even when the last shader does not declare `uIn`.
    pub filter: bool,
    /// a step of a filter: what it writes is kept as written, for a later step to read
    pub step: bool,
    /// `uIn` is read, and a filter's last shader writes, as premultiplied linear light that may pass 1, in place of sRGB
    pub linear: bool,
}

impl Role {
    pub fn final_shader(has_steps: bool, linear: bool) -> Self {
        // Before steps, only declaring uIn selected the layer's coordinates and sRGB decode.
        Self {
            filter: has_steps || linear,
            step: false,
            linear,
        }
    }
}

/// What names the uniform saying where a step's picture lies in its texture: the share of it used (x, y), and half a
/// texel (x, y), which a read stays inside.
pub const PICTURE: &str = "moga_at_";
/// The most pictures of steps one shader reads.
pub const MOST_PICTURES: usize = 4;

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
    prepare_as(frag, Role::default())
}

/// As [`prepare`], for a filter's step or a filter in linear light.
pub fn prepare_as(frag: &str, role: Role) -> Result<Prepared, String> {
    check_as(frag, role).map_err(|e| e.to_string())
}

/// As [`prepare`], with the line of `frag` an error is on: the wrapped source's line found again in `frag` by its
/// text (the lifted `uniform`s and the wrapper never hold an error of the author's).
pub fn check(frag: &str) -> Result<Prepared, ShaderError> {
    check_as(frag, Role::default())
}

/// As [`check`], for a filter's step or a filter in linear light.
pub fn check_as(frag: &str, role: Role) -> Result<Prepared, ShaderError> {
    prepare_inner(frag, role).map_err(|(message, at)| {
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
fn prepare_inner(frag: &str, role: Role) -> Result<Prepared, (String, Option<String>)> {
    let mut uniforms: Vec<(String, String, usize)> = vec![
        ("vec2".into(), "uRes".into(), 1),
        ("float".into(), "uT".into(), 1),
    ];
    let mut body = String::new();
    let mut takes_in = false;
    let mut pictures: Vec<String> = vec![];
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
                    if name == "uIn" {
                        takes_in = true;
                        continue;
                    }
                    if count != 1 || !crate::format::is_uniform(name) {
                        return Err((
                            format!(
                                "uniform `{name}` is a sampler2D; a shader reads its layer's picture as `uniform sampler2D uIn;` and a step's as one named `u…`, such as `uBlur`"
                            ),
                            Some(s.to_owned()),
                        ));
                    }
                    if pictures.len() == MOST_PICTURES {
                        return Err((
                            format!(
                                "uniform `{name}` is one picture too many; a shader reads `uIn` and up to {MOST_PICTURES} steps"
                            ),
                            Some(s.to_owned()),
                        ));
                    }
                    if !pictures.iter().any(|p| p == name) {
                        pictures.push(name.to_owned());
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
    let filter = !role.step && (takes_in || role.filter);
    if takes_in || filter {
        uniforms.push(("vec4".into(), BOX.into(), 1));
    }
    for p in &pictures {
        uniforms.push(("vec4".into(), format!("{PICTURE}{p}"), 1));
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
    let mut input = if takes_in {
        "layout(set = 1, binding = 0) uniform texture2D moga_in_t;\n\
         layout(set = 1, binding = 1) uniform sampler moga_in_s;\n\
         vec3 moga_encode(vec3 c) {\n\
           c = clamp(c, 0.0, 1.0);\n\
           return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));\n\
         }\n\
         vec4 moga_texture2D(vec2 uv) {\n\
           vec2 px = moga_box.xy + vec2(uv.x, 1.0 - uv.y) * uRes;\n\
           vec4 c = texture(sampler2D(moga_in_t, moga_in_s), px / moga_box.zw);\n\
           MOGA_GIVEN\
         }\n"
        .replace(
            "MOGA_GIVEN",
            if role.linear {
                "return c;\n"
            } else {
                "vec3 s = c.a > 0.0 ? moga_encode(c.rgb / c.a) : vec3(0.0);\n\
                     return vec4(s * c.a, c.a);\n"
            },
        )
    } else {
        String::new()
    };
    if filter {
        input.push_str(
            "vec3 moga_decode(vec3 c) {\n\
               return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));\n\
             }\n",
        );
    }
    // each call of `texture2D` reads the picture it names. One picture is a macro, its source untouched; with several
    // the calls are rewritten, each line kept a line so an error is still found in the author's
    let written = body.clone();
    if pictures.is_empty() {
        if takes_in {
            input.push_str("#define texture2D(s, uv) moga_texture2D(uv)\n");
        }
    } else {
        let set = if takes_in { 2 } else { 1 };
        let n = pictures.len();
        for (i, p) in pictures.iter().enumerate() {
            input.push_str(&format!(
                "layout(set = {set}, binding = {i}) uniform texture2D moga_{p}_t;\n"
            ));
        }
        input.push_str(&format!(
            "layout(set = {set}, binding = {n}) uniform sampler moga_step_s;\n"
        ));
        for p in &pictures {
            input.push_str(&format!(
                "vec4 moga_read_{p}(vec2 uv) {{\n\
                   vec2 q = vec2(uv.x, 1.0 - uv.y) * {PICTURE}{p}.xy;\n\
                   q = clamp(q, {PICTURE}{p}.zw, {PICTURE}{p}.xy - {PICTURE}{p}.zw);\n\
                   return texture(sampler2D(moga_{p}_t, moga_step_s), q);\n\
                 }}\n"
            ));
        }
        body = read_by_name(&body, takes_in, &pictures).map_err(|(m, at)| (m, Some(at)))?;
    }
    let given = |line: String| -> String {
        body.lines()
            .position(|l| l == line)
            .and_then(|i| written.lines().nth(i))
            .map_or(line, str::to_owned)
    };
    // a step draws from the corner of a picture of its own
    let at = if filter { "moga_box.xy" } else { "vec2(0.0)" };
    let keep = if role.step || (filter && role.linear) {
        "vec4 c = moga_FragColor;"
    } else {
        "vec4 c = clamp(moga_FragColor, 0.0, 1.0);"
    };
    let out = if role.step {
        "moga_out = c;"
    } else if filter && role.linear {
        // linear already, with room above 1; a pixel has no negative light and no more than all of its cover
        "moga_out = vec4(max(c.rgb, vec3(0.0)), clamp(c.a, 0.0, 1.0));"
    } else if filter {
        // back into the layer: linear, premultiplied (clamped to 0-1 first, as WebGL clamps what it writes)
        "moga_out = c.a > 0.0 ? vec4(moga_decode(min(c.rgb / c.a, vec3(1.0))) * c.a, c.a) : vec4(0.0);"
    } else {
        // WebGL's canvas holds what it writes premultiplied (clamped to 0-1, as WebGL clamps it), and so does every
        // picture texture the engine draws (pictures.wgsl): kept premultiplied, never divided and multiplied again
        "vec4 k = clamp(c, 0.0, 1.0); moga_out = vec4(min(k.rgb, vec3(k.a)), k.a);"
    };
    let src = format!(
        "#version 450\n\
         layout(set = 0, binding = 0) uniform MogaUniforms {{\n{members}}};\n\
         layout(location = 0) out vec4 moga_out;\n\
         {input}\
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
           {keep}\n\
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
                .map(|x| given(source_line(&src, x.meta.location(&src).line_number)));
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
        let at = e
            .location(&src)
            .map(|l| given(source_line(&src, l.line_number)));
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
        pictures,
    })
}

/// `body` with each `texture2D(uName, …)` calling the function that reads that picture; an error, with its line, for one
/// that names no picture the shader declares.
fn read_by_name(
    body: &str,
    takes_in: bool,
    pictures: &[String],
) -> Result<String, (String, String)> {
    const CALL: &str = "texture2D";
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    let mut out = String::with_capacity(body.len());
    let mut rest = body;
    while let Some(at) = rest.find(CALL) {
        let (before, from) = rest.split_at(at);
        out.push_str(before);
        let after = &from[CALL.len()..];
        if out.ends_with(word) || after.starts_with(word) {
            out.push_str(CALL);
            rest = after;
            continue;
        }
        let read = after.trim_start().strip_prefix('(').and_then(|a| {
            let a = a.trim_start();
            let end = a.find(|c| !word(c))?;
            Some((&a[..end], a[end..].trim_start().strip_prefix(',')?))
        });
        let to = match read {
            Some(("uIn", args)) if takes_in => Some(("moga_texture2D(".to_owned(), args)),
            Some((name, args)) if pictures.iter().any(|p| p == name) => {
                Some((format!("moga_read_{name}("), args))
            }
            _ => None,
        };
        let Some((call, args)) = to else {
            let start = body[..body.len() - from.len()]
                .rfind('\n')
                .map_or(0, |i| i + 1);
            let line = body[start..].lines().next().unwrap_or("").to_owned();
            let name = read.map_or("", |r| r.0);
            return Err((
                format!(
                    "`texture2D({name}…)` reads no picture this shader declares: write `uniform sampler2D` and the name it is read by"
                ),
                line,
            ));
        };
        // a call broken over lines keeps them, so the lines after it stay where they are
        let cut = &from[..from.len() - args.len()];
        out.push_str(&call);
        out.extend(cut.chars().filter(|c| *c == '\n'));
        rest = args;
    }
    out.push_str(rest);
    Ok(out)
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
pub struct Cache(HashMap<Role, HashMap<Arc<str>, Result<Arc<Prepared>, String>>>);

impl Cache {
    pub fn get(&mut self, frag: &str) -> Result<Arc<Prepared>, String> {
        self.get_as(frag, Role::default())
    }

    /// As [`Cache::get`], for a filter's step or a filter in linear light.
    pub fn get_as(&mut self, frag: &str, role: Role) -> Result<Arc<Prepared>, String> {
        let of = self.0.entry(role).or_default();
        if let Some(p) = of.get(frag) {
            return p.clone();
        }
        let p = prepare_as(frag, role).map(Arc::new);
        of.insert(Arc::from(frag), p.clone());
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

    const TWO: &str = "uniform sampler2D uIn;\nuniform sampler2D uBlur;\nvoid main() {\n  vec2 uv = gl_FragCoord.xy / uRes;\n  vec4 b = texture2D( uBlur , uv);\n  gl_FragColor = texture2D(uIn, uv) + b;\n}";

    #[test]
    fn a_filter_reads_its_steps_by_name() {
        let p = prepare(TWO).unwrap();
        assert!(p.takes_in);
        assert_eq!(p.pictures, ["uBlur"]);
        assert_eq!(
            p.uniforms.last().map(|u| u.name.as_str()),
            Some("moga_at_uBlur")
        );
        assert!(p.wgsl.contains("@group(2) @binding(1)"), "{}", p.wgsl);
        // one that reads no layer's picture has the steps' in its place
        let only =
            "uniform sampler2D uA;\nvoid main() { gl_FragColor = texture2D(uA, vec2(0.5)); }";
        let step = Role {
            step: true,
            ..Role::default()
        };
        let p = prepare_as(only, step).unwrap();
        assert!(!p.takes_in);
        assert!(p.wgsl.contains("@group(1) @binding(1)"), "{}", p.wgsl);
    }

    #[test]
    fn an_error_beside_a_steps_picture_is_found_at_its_own_line() {
        let wrong = TWO.replace("uv) + b", "uv) + nope");
        assert_eq!(check(&wrong).unwrap_err().line, Some(6));
        // on the line that was rewritten too, and for a picture never declared
        let wrong = TWO.replace("uBlur , uv)", "uBlur , uv) * nope");
        assert_eq!(check(&wrong).unwrap_err().line, Some(5));
        let wrong = TWO.replace("texture2D( uBlur", "texture2D( uBlurr");
        let e = check(&wrong).unwrap_err();
        assert_eq!(e.line, Some(5));
        assert!(e.to_string().contains("uBlurr"), "{e}");
    }

    #[test]
    fn a_shader_reads_a_bounded_number_of_steps() {
        let of = |n: usize| {
            let d: String = (0..n)
                .map(|i| format!("uniform sampler2D uP{i};\n"))
                .collect();
            prepare(&format!("{d}void main() {{ gl_FragColor = vec4(1.0); }}"))
        };
        assert!(of(MOST_PICTURES).is_ok());
        assert!(of(MOST_PICTURES + 1).unwrap_err().contains("too many"));
    }
}
