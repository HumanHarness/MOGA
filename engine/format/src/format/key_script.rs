// Explicit generation only. No project or scene is in scope when lowering a formula.
use super::*;
use wasm_bindgen::prelude::*;

struct Formula {
    names: HashMap<String, (Expr, usize)>,
    remaining: usize,
}

impl Formula {
    fn bind(&mut self, name: &str, value: Expr, size: usize) -> Result<(), String> {
        if name == "t" || self.names.contains_key(name) {
            return Err(format!("Repeated or reserved name {name}"));
        }
        self.names.insert(name.into(), (value, size));
        Ok(())
    }

    fn lower(&mut self, x: &Expression, depth: usize) -> Result<Expr, String> {
        let limit = "Expression too complex";
        if depth > 48 || self.remaining == 0 {
            return Err(limit.into());
        }
        self.remaining -= 1;
        let mut child = |x| self.lower(x, depth + 1);
        Ok(match x {
            Expression::NumericLiteral(n) if n.value.is_finite() => Expr::Num(n.value),
            Expression::ParenthesizedExpression(p) => child(&p.expression)?,
            Expression::Identifier(i) if i.name == "t" => Expr::T,
            Expression::Identifier(i) => {
                let (v, cost) = self
                    .names
                    .get(i.name.as_str())
                    .ok_or_else(|| format!("Unknown parameter {}", i.name))?;
                // Charge the expanded size before cloning a local, including nested references.
                self.remaining = self.remaining.checked_sub(*cost).ok_or(limit)?;
                v.clone()
            }
            Expression::UnaryExpression(u) if u.operator == UnaryOperator::UnaryNegation => {
                Expr::Neg(Box::new(child(&u.argument)?))
            }
            Expression::BinaryExpression(b) => Expr::Bin(
                numeric_op(b.operator).ok_or("Unsupported operator")?,
                Box::new(child(&b.left)?),
                Box::new(child(&b.right)?),
            ),
            Expression::ConditionalExpression(c) => Expr::Cond(
                Box::new(child(&c.test)?),
                Box::new(child(&c.consequent)?),
                Box::new(child(&c.alternate)?),
            ),
            Expression::CallExpression(c) if !c.optional => {
                let Expression::Identifier(name) = &c.callee else {
                    return Err("Use a numeric function by name".into());
                };
                let (_, f, _) = FUNCS
                    .iter()
                    .find(|(n, f, arity)| {
                        *n == name.name.as_str()
                            && *arity == c.arguments.len()
                            && !matches!(f, Func::Rand | Func::Noise | Func::Hash | Func::Seeded)
                    })
                    .ok_or_else(|| format!("Unsupported function or arity: {}", name.name))?;
                Expr::Call(
                    *f,
                    c.arguments
                        .iter()
                        .map(|a| child(a.as_expression().ok_or("Expected a number")?))
                        .collect::<Result<_, String>>()?,
                )
            }
            _ => return Err("Use only t, numeric parameters and arithmetic".into()),
        })
    }

    fn program(&mut self, source: &str) -> Result<Program, String> {
        let alloc = Allocator::default();
        let parsed = oxc_parser::Parser::new(&alloc, source, SourceType::mjs()).parse();
        let bad = "Expected t => expression or t => { const ...; return ...; }";
        if parsed.diagnostics.errors().next().is_some() || !parsed.program.directives.is_empty() {
            return Err(bad.into());
        }
        let [Statement::ExpressionStatement(st)] = parsed.program.body.as_slice() else {
            return Err(bad.into());
        };
        let Expression::ArrowFunctionExpression(f) = &st.expression else {
            return Err(bad.into());
        };
        if f.r#async
            || f.params.rest.is_some()
            || f.params.items.len() != 1
            || !matches!(&f.params.items[0].pattern,BindingPattern::BindingIdentifier(b) if b.name=="t")
            || f.params.items[0].initializer.is_some()
        {
            return Err(bad.into());
        }
        let expr = if let Some(x) = f.body.as_expression() {
            x
        } else {
            let body = f.body.as_function_body().ok_or(bad)?;
            if !body.directives.is_empty() {
                return Err(bad.into());
            }
            let Some((Statement::ReturnStatement(ret), decls)) = body.statements.split_last()
            else {
                return Err(bad.into());
            };
            for st in decls {
                let Statement::VariableDeclaration(v) = st else {
                    return Err(bad.into());
                };
                if v.kind != VariableDeclarationKind::Const {
                    return Err(bad.into());
                }
                for d in &v.declarations {
                    let BindingPattern::BindingIdentifier(name) = &d.id else {
                        return Err(bad.into());
                    };
                    let before = self.remaining;
                    let val = self.lower(d.init.as_ref().ok_or(bad)?, 0)?;
                    self.bind(name.name.as_str(), val, before - self.remaining)?;
                }
            }
            ret.argument.as_ref().ok_or(bad)?
        };
        Ok(Program::new(&self.lower(expr, 0)?))
    }
}

#[wasm_bindgen]
pub fn formula_samples(
    source: &str,
    params: &str,
    fps: f64,
    from: u32,
    to: u32,
) -> Result<Vec<f64>, JsError> {
    if source.len() > 4096 || to <= from || to - from > 36000 || !(0.001..=1000.).contains(&fps) {
        return Err(JsError::new("Invalid formula or frame range"));
    }
    let mut formula = Formula {
        names: HashMap::new(),
        remaining: 512,
    };
    for (name, value) in serde_json::from_str::<HashMap<String, f64>>(params)? {
        formula
            .bind(&name, Expr::Num(value), 0)
            .map_err(|e| JsError::new(&e))?;
    }
    let p = formula.program(source).map_err(|e| JsError::new(&e))?;
    p.samples(Rate::from_f64(fps), from.into()..to.into())
        .map_err(|e| JsError::new(&e))
}

// Resolve the layer first. A node id can be shared by several layers.
#[wasm_bindgen]
pub fn key_values(
    entry: &str,
    files: &str,
    element: &str,
    attrs: &str,
    start: f64,
    frames: u32,
) -> Result<String, JsError> {
    let files: HashMap<String, String> = serde_json::from_str(files)?;
    let out = compile_files(entry, &|p| files.get(p).cloned());
    if let Some(d) = out
        .diagnostics
        .iter()
        .find(|d| d.severity == Severity::Error)
    {
        return Err(JsError::new(&d.message));
    }
    let c = out
        .comp
        .ok_or_else(|| JsError::new("Missing composition"))?;
    let (layer, inner) = element
        .split_once('/')
        .map_or((element, None), |(a, b)| (a, Some(b)));
    let missing = || JsError::new("Choose a numeric attribute on a drawn element");
    let layer = c.nodes.iter().find(|n| n.id == layer).ok_or_else(missing)?;
    let node = match inner {
        Some(id) => find_node(&layer.children, id).ok_or_else(missing)?,
        None => layer,
    };
    let attrs: Vec<String> = serde_json::from_str(attrs)?;
    if frames as usize * attrs.len() > 36000 {
        return Err(JsError::new("Too many frames to verify"));
    }
    // A shifted frame can round differently from the sum of two times. Verify on
    // the actual composition grid whenever the element starts on that grid.
    let first = c.rate.nearest_frame(ticks(start));
    let aligned = (c.time_of(first) - start).abs() < 1e-9;
    let mut result = serde_json::Map::new();
    for attr in attrs {
        let p = node.prop(&attr).ok_or_else(missing)?;
        let mut values = Vec::new();
        for frame in 0..frames {
            let time = if aligned {
                c.time_of(first + i64::from(frame))
            } else {
                c.time_of(frame.into()) + start
            };
            let t = if inner.is_some() {
                layer
                    .group_time(At {
                        t: time,
                        fps: c.fps,
                        ..At::default()
                    })
                    .t
            } else {
                time
            };
            values.push(match p {
                Param::Fixed(Value::Num(v)) => *v,
                Param::Keys(keys) => sample_keys(keys, t),
                _ => return Err(missing()),
            });
        }
        result.insert(attr, serde_json::json!(values));
    }
    Ok(serde_json::Value::Object(result).to_string())
}
