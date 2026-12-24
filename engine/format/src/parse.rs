//! A MOGA 1.0 TSX file read into the tree live sync carries ([`crate::tree`]), with oxc's parser: the engine's own
//! reading of what ops/tsx-parse.ts reads, giving the same tree. A file that is not the format is an error with a code,
//! a message and where it is (in UTF-16 units, as JavaScript counts), held on its copy and not sent.

use std::collections::HashSet;

use oxc_allocator::Allocator;
use oxc_ast::ast::*;
use oxc_span::{GetSpan, SourceType, Span};
use serde::Serialize;

use crate::time::Rate;
use crate::tree::{Attrs, El, Shared, Top, Tree, canon_value, free_id, some};

/// Why a file is not the format: a code (`syntax`, `unknown-element`, `bad-id`, `unsupported-syntax`,
/// `unsupported-child`, `duplicate-id`, `no-export`, `duplicate-import`), what is wrong, and where.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TsxError {
    pub code: &'static str,
    pub message: String,
    /// where it is, in UTF-16 units from the start of the file
    pub at: usize,
}

struct Comment {
    start: u32,
    end: u32,
    line: bool,
    value: String,
}

/// A comment's text as lines, without its markers.
fn lines_of(c: &Comment) -> Vec<String> {
    if c.line {
        return vec![c.value.trim().to_string()];
    }
    let parts: Vec<String> = c
        .value
        .split('\n')
        .map(|l| {
            let l = l.trim_start();
            let l = l.strip_prefix('*').unwrap_or(l);
            let mut cs = l.chars();
            let l = match cs.clone().next() {
                Some(ch) if ch.is_whitespace() => {
                    cs.next();
                    cs.as_str()
                }
                _ => l,
            };
            l.trim_end().to_string()
        })
        .collect();
    let n = parts.len();
    parts
        .into_iter()
        .enumerate()
        .filter(|(i, l)| !l.is_empty() || (*i > 0 && *i + 1 < n))
        .map(|(_, l)| l)
        .collect()
}

/// Where one element of the tree is written, in bytes: the whole element and each attribute (`id` too), in the order
/// the tree's elements come, depth first ([`marks`]).
#[derive(Debug, Clone, PartialEq)]
pub struct Mark {
    pub start: u32,
    pub end: u32,
    pub attrs: Vec<(String, u32, u32)>,
    pub keys: Vec<(String, Vec<KeySpan>)>,
}

struct Reader<'s> {
    text: &'s str,
    comments: Vec<Comment>,
    ci: usize,
    marks: Vec<Mark>,
    focused: &'s [u32],
    rate: Rate,
}

type R<T> = Result<T, TsxError>;

impl Reader<'_> {
    fn error(&self, code: &'static str, message: impl Into<String>, at: u32) -> TsxError {
        let at = self.text[..(at as usize).min(self.text.len())]
            .encode_utf16()
            .count();
        TsxError {
            code,
            message: message.into(),
            at,
        }
    }
    /// The comments starting before `pos` not yet taken, as lines.
    fn before(&mut self, pos: u32) -> Vec<String> {
        let mut out = vec![];
        while self.ci < self.comments.len() && self.comments[self.ci].start < pos {
            out.extend(lines_of(&self.comments[self.ci]));
            self.ci += 1;
        }
        out
    }
    /// Skips the comments inside [start, end) (they stay in that source text).
    fn inside(&mut self, end: u32) {
        while self.ci < self.comments.len() && self.comments[self.ci].start < end {
            self.ci += 1;
        }
    }
    fn has_comment(&self, s: Span) -> bool {
        self.comments
            .iter()
            .any(|c| c.start >= s.start && c.end <= s.end)
    }
    fn src(&self, s: Span) -> &str {
        &self.text[s.start as usize..s.end as usize]
    }

    fn el(&mut self, n: &JSXElement, lead: Vec<String>) -> R<El> {
        let o = &n.opening_element;
        let tag = match &o.name {
            JSXElementName::Identifier(i) => i.name.to_string(),
            JSXElementName::IdentifierReference(i) => i.name.to_string(),
            JSXElementName::ThisExpression(_) => "this".to_string(),
            _ => {
                return Err(self.error(
                    "unknown-element",
                    "an element is named by one identifier",
                    o.span.start,
                ));
            }
        };
        let mark = self.marks.len();
        if mark == 0 && !self.focused.is_empty() && tag == "Composition" {
            self.rate = composition_rate(n);
        }
        self.marks.push(Mark {
            start: n.span.start,
            end: n.span.end,
            attrs: vec![],
            keys: vec![],
        });
        let mut id: Option<String> = None;
        let mut attrs = Attrs::default();
        let mut between = vec![];
        for item in &o.attributes {
            between.extend(self.before(item.span().start));
            let JSXAttributeItem::Attribute(a) = item else {
                return Err(self.error(
                    "unsupported-syntax",
                    "spread attributes are not the format",
                    item.span().start,
                ));
            };
            let name = match &a.name {
                JSXAttributeName::Identifier(i) => i.name.to_string(),
                other => self.src(other.span()).to_string(),
            };
            self.marks[mark]
                .attrs
                .push((name.clone(), a.span.start, a.span.end));
            if self.focused.binary_search(&(mark as u32)).is_ok()
                && let Some(keys) = key_spans(a, self.rate)
            {
                self.marks[mark].keys.push((name.clone(), keys));
            }
            if name == "id" {
                let lit = match &a.value {
                    Some(JSXAttributeValue::StringLiteral(s)) => {
                        Some(s.value.display().to_string())
                    }
                    Some(JSXAttributeValue::ExpressionContainer(c)) => match &c.expression {
                        JSXExpression::StringLiteral(s) => Some(s.value.display().to_string()),
                        _ => None,
                    },
                    _ => None,
                };
                let Some(lit) = lit else {
                    return Err(self.error("bad-id", "an id is a string literal", a.span.start));
                };
                id = Some(lit);
                self.inside(a.span.end);
                continue;
            }
            let v = match &a.value {
                Some(v) => canon_value(self.src(v.span()), self.has_comment(v.span())),
                None => "{true}".into(),
            };
            attrs.insert(name, v);
            self.inside(a.span.end);
        }
        between.extend(self.before(o.span.end));
        let mut children: Vec<El> = vec![];
        let mut pending: Vec<String> = vec![];
        for c in &n.children {
            match c {
                JSXChild::Text(t) => {
                    if !t.value.trim().is_empty() {
                        return Err(self.error(
                            "unsupported-child",
                            "text goes in a <Text> element’s `text`",
                            t.span.start,
                        ));
                    }
                    continue;
                }
                JSXChild::ExpressionContainer(x)
                    if matches!(x.expression, JSXExpression::EmptyExpression(_)) =>
                {
                    pending.extend(self.before(x.span.end));
                    continue;
                }
                JSXChild::ExpressionContainer(x) => {
                    if let Some((list, params, body)) =
                        x.expression.as_expression().and_then(mapped)
                    {
                        // `{items.map((item, i) => <… />)}`: its one element, under a `{map}` node that names the list
                        // and the function's parameters
                        let mut lead = std::mem::take(&mut pending);
                        lead.extend(self.before(x.span.start));
                        self.marks.push(Mark {
                            start: x.span.start,
                            end: x.span.end,
                            attrs: vec![],
                            keys: vec![],
                        });
                        let inner = match body {
                            Expression::JSXFragment(f) => {
                                let mut v = vec![];
                                for y in &f.children {
                                    if let JSXChild::Element(y) = y {
                                        let l = self.before(y.span.start);
                                        v.push(self.el(y, l)?);
                                    }
                                }
                                v
                            }
                            Expression::JSXElement(e) => {
                                let l = self.before(e.span.start);
                                vec![self.el(e, l)?]
                            }
                            _ => unreachable!(),
                        };
                        self.inside(x.span.end);
                        let mut a = Attrs::default();
                        a.insert("list".into(), list.clone());
                        a.insert("params".into(), params);
                        children.push(El {
                            id: format!("{{map}}{list}"),
                            tag: "{map}".into(),
                            attrs: a,
                            lead: some(lead),
                            children: inner,
                            tail: None,
                        });
                        continue;
                    }
                }
                JSXChild::Element(e) => {
                    let mut lead = std::mem::take(&mut pending);
                    lead.extend(self.before(e.span.start));
                    children.push(self.el(e, lead)?);
                    continue;
                }
                _ => {}
            }
            return Err(self.error(
                "unsupported-child",
                "a child is an element or `{list.map((item, i) => <… />)}`; other computed children are not the format",
                c.span().start,
            ));
        }
        let mut tail = pending;
        tail.extend(self.before(n.span.end));
        // an element with no id gets one, the same on every copy (lint's fix, written back when the file is printed)
        let mut taken: HashSet<String> = children.iter().map(|c| c.id.clone()).collect();
        for c in children.iter_mut() {
            if c.id.starts_with('\0') {
                c.id = free_id(&c.tag.to_lowercase(), &taken);
                taken.insert(c.id.clone());
            }
        }
        let mut ids = HashSet::new();
        for c in &children {
            if !ids.insert(c.id.clone()) {
                let parent = id.clone().unwrap_or_else(|| tag.clone());
                return Err(self.error(
                    "duplicate-id",
                    format!("two children of \"{parent}\" have the id \"{}\"", c.id),
                    n.span.start,
                ));
            }
        }
        let mut lines = lead;
        lines.extend(between);
        Ok(El {
            id: id.unwrap_or_else(|| format!("\0{tag}")),
            tag,
            attrs,
            lead: some(lines),
            children,
            tail: some(tail),
        })
    }
}

/// The shared values a top-level `const` declares (docs/decisions/tsx-expressions.md): each name given a written value
/// (an array, an object, a number, a negative number or a string, in brackets or not), with its value's span, or why an
/// attribute naming it is refused. The engine reads them here, and the tree carries them to the editor, so the two
/// agree on every form.
pub(crate) fn shared_form<'a>(
    v: &VariableDeclaration<'a>,
    comments: &[oxc_ast::Comment],
) -> Vec<(&'a str, Result<Span, &'static str>)> {
    if v.kind != VariableDeclarationKind::Const {
        return vec![];
    }
    let mut out = vec![];
    for d in &v.declarations {
        let (BindingPattern::BindingIdentifier(b), Some(init)) = (&d.id, &d.init) else {
            continue;
        };
        let written = match unparen(init) {
            Expression::ArrayExpression(_)
            | Expression::ObjectExpression(_)
            | Expression::NumericLiteral(_)
            | Expression::StringLiteral(_) => true,
            // a negative number; `+1` or `!x` is a computed value, which an attribute refuses
            Expression::UnaryExpression(u) => {
                u.operator == UnaryOperator::UnaryNegation
                    && matches!(u.argument, Expression::NumericLiteral(_))
            }
            _ => false,
        };
        if written {
            let value = if v.declarations.len() > 1 {
                Err("is declared with other names in one `const`")
            } else if d.type_annotation.is_some() {
                Err("is declared with a type")
            } else if comments
                .iter()
                .any(|c| c.span.start >= init.span().start && c.span.end <= init.span().end)
            {
                // an editor writes the value back in its canonical form, which a comment in it would not survive
                Err("has a comment in its value (put it above the `const`)")
            } else {
                Ok(init.span())
            };
            out.push((b.name.as_str(), value));
        }
    }
    out
}

fn unparen<'b, 'a>(mut e: &'b Expression<'a>) -> &'b Expression<'a> {
    while let Expression::ParenthesizedExpression(p) = e {
        e = &p.expression;
    }
    e
}

/// `items.map((item, i) => <… />)`: the list, the function's parameters as written, and the element it draws (one, or
/// where two copies' merge left the template two, a fragment of them).
fn mapped<'b, 'a>(x: &'b Expression<'a>) -> Option<(String, String, &'b Expression<'a>)> {
    let Expression::CallExpression(call) = x else {
        return None;
    };
    if call.arguments.len() != 1 {
        return None;
    }
    let Some(Expression::ArrowFunctionExpression(f)) = call.arguments[0].as_expression() else {
        return None;
    };
    let Expression::StaticMemberExpression(m) = &call.callee else {
        return None;
    };
    let Expression::Identifier(list) = &m.object else {
        return None;
    };
    if m.property.name != "map" {
        return None;
    }
    let body = unparen(f.body.as_expression()?);
    if !matches!(body, Expression::JSXElement(_) | Expression::JSXFragment(_)) {
        return None;
    }
    if f.params.rest.is_some() {
        return None;
    }
    let mut names = vec![];
    for p in &f.params.items {
        let BindingPattern::BindingIdentifier(b) = &p.pattern else {
            return None;
        };
        if p.initializer.is_some() {
            return None;
        }
        names.push(b.name.to_string());
    }
    Some((list.name.to_string(), names.join(", "), body))
}

/// Resolve frame literals before reading any timed attributes, regardless of where fps is written.
pub(crate) fn composition_rate(e: &JSXElement) -> Rate {
    let fps = e.opening_element.attributes.iter().rev().find_map(|item| {
        let JSXAttributeItem::Attribute(a) = item else {
            return None;
        };
        if !matches!(&a.name, JSXAttributeName::Identifier(i) if i.name == "fps") {
            return None;
        }
        match a.value.as_ref()? {
            JSXAttributeValue::StringLiteral(s) => string_number(s.value.as_str()?),
            JSXAttributeValue::ExpressionContainer(c) => {
                match unparen(c.expression.as_expression()?) {
                    Expression::StringLiteral(s) => string_number(s.value.as_str()?),
                    Expression::TemplateLiteral(t) => string_number(t.single_quasi()?.as_str()?),
                    x => number(x),
                }
            }
            _ => None,
        }
    });
    Rate::from_f64(fps.unwrap_or(30.0))
}

pub(crate) fn string_number(v: &str) -> Option<f64> {
    v.trim().trim_end_matches("px").trim().parse().ok()
}

pub(crate) fn frame_seconds(v: &str, rate: Rate) -> Option<f64> {
    let count = v.strip_suffix('f')?.parse::<i64>().ok()?;
    Some(rate.seconds(count))
}

/// Local seconds for both the engine and source selections by keyframe time.
pub(crate) fn time(x: &Expression, rate: Rate) -> Option<f64> {
    match unparen(x) {
        Expression::StringLiteral(s) => frame_seconds(s.value.as_str()?, rate),
        x => number(x),
    }
}

pub(crate) fn number(x: &Expression) -> Option<f64> {
    match x {
        Expression::NumericLiteral(n) => Some(n.value),
        Expression::UnaryExpression(u) if u.operator == UnaryOperator::UnaryNegation => {
            number(unparen(&u.argument)).map(|n| -n)
        }
        Expression::ParenthesizedExpression(p) => number(&p.expression),
        _ => None,
    }
}

type KeySpan = (f64, u32, u32);

/// Keep the original object boundaries, including strings, comments and nested easing data.
fn key_spans(a: &JSXAttribute, rate: Rate) -> Option<Vec<KeySpan>> {
    let JSXAttributeValue::ExpressionContainer(c) = a.value.as_ref()? else {
        return None;
    };
    let Expression::ArrayExpression(list) = unparen(c.expression.as_expression()?) else {
        return None;
    };
    if list.elements.is_empty() {
        return None;
    }
    list.elements
        .iter()
        .map(|item| {
            let Expression::ObjectExpression(obj) = unparen(item.as_expression()?) else {
                return None;
            };
            let mut at = None;
            let mut value = false;
            for p in &obj.properties {
                let ObjectPropertyKind::ObjectProperty(p) = p else {
                    return None;
                };
                match p.key.static_name()?.as_str()? {
                    "at" => at = time(&p.value, rate),
                    "value" => value = true,
                    _ => {}
                }
            }
            let time = at?;
            (value && time.is_finite()).then_some((time, obj.span.start, obj.span.end))
        })
        .collect()
}

/// A file read into its tree, or why it is not the format.
pub fn parse(text: &str) -> Result<Tree, TsxError> {
    read(text, &[]).map(|(t, _)| t)
}

/// A file read into its tree with where each element is written: one [`Mark`] for each element, in the order a walk
/// of the tree depth first meets them (the root's first, then its children's, each before its own children).
pub fn marks(text: &str) -> Result<(Tree, Vec<Mark>), TsxError> {
    read(text, &[])
}

pub(crate) fn read(text: &str, focused: &[u32]) -> Result<(Tree, Vec<Mark>), TsxError> {
    let alloc = Allocator::default();
    let parsed = oxc_parser::Parser::new(&alloc, text, SourceType::tsx()).parse();
    let comments: Vec<Comment> = parsed
        .program
        .comments
        .iter()
        .map(|c| Comment {
            start: c.span.start,
            end: c.span.end,
            line: c.is_line(),
            value: c.content_span().source_text(text).to_string(),
        })
        .collect();
    let mut r = Reader {
        text,
        comments,
        ci: 0,
        marks: vec![],
        focused,
        rate: Rate::new(30, 1),
    };
    if let Some(e) = parsed
        .diagnostics
        .iter()
        .find(|d| d.severity == oxc_diagnostics::Severity::Error)
    {
        let at = e.labels.first().map_or(0, |l| l.offset());
        return Err(r.error("syntax", e.message.to_string(), at));
    }
    let mut tops: Vec<Top> = vec![];
    let mut root: Option<El> = None;
    let mut form = "value";
    let mut name: Option<String> = None;
    let mut lets: Vec<String> = vec![];
    let mut n = 0;
    let mut trailing: Vec<String> = vec![];
    // strings standing alone at the top (`'use client';`), which the parser keeps apart from the statements
    for d in &parsed.program.directives {
        let lead = r.before(d.span.start);
        r.inside(d.span.end);
        n += 1;
        tops.push(Top {
            id: format!("stmt:{n}"),
            src: r.src(d.span).trim().to_string(),
            lead: some(lead),
            shared: None,
        });
    }
    for st in &parsed.program.body {
        let span = st.span();
        let lead = r.before(span.start);
        if let Statement::ExportDefaultDeclaration(d) = st {
            let no_export = |r: &Reader, at: u32| {
                r.error("no-export", "the default export is an element, or a function with no parameters that answers one", at)
            };
            // what the default export holds, and a component's body when it is a function with one
            let mut body: Option<&[Statement]> = None;
            // a string standing alone at the top of that body (`'use strict';`), kept apart from its statements too
            let mut directive = false;
            let mut el: Option<&Expression> = None;
            match &d.declaration {
                ExportDefaultDeclarationKind::FunctionDeclaration(f)
                    if f.params.items.is_empty() && f.params.rest.is_none() =>
                {
                    form = "fn";
                    name = f.id.as_ref().map(|i| i.name.to_string());
                    body = Some(f.body.as_ref().map_or(&[][..], |b| &b.statements[..]));
                    directive = f.body.as_ref().is_some_and(|b| !b.directives.is_empty());
                }
                other => match other.as_expression().map(unparen) {
                    Some(Expression::ArrowFunctionExpression(f))
                        if f.params.items.is_empty() && f.params.rest.is_none() =>
                    {
                        form = "fn";
                        match f.body.as_expression() {
                            Some(e) => el = Some(e),
                            None => {
                                let b = f.body.as_function_body();
                                body = Some(b.map_or(&[][..], |b| &b.statements[..]));
                                directive = b.is_some_and(|b| !b.directives.is_empty());
                            }
                        }
                    }
                    Some(e) => el = Some(e),
                    None => {}
                },
            }
            if let Some(stmts) = body {
                // `const` lines, then one return: the lines are kept as written, one statement a line
                let ok = !directive
                    && matches!(stmts.last(), Some(Statement::ReturnStatement(_)))
                    && stmts[..stmts.len() - 1].iter().all(|x| matches!(x, Statement::VariableDeclaration(v) if v.kind == VariableDeclarationKind::Const));
                if !ok {
                    let at = match &d.declaration {
                        ExportDefaultDeclarationKind::FunctionDeclaration(f) => f.span.start,
                        other => other
                            .as_expression()
                            .map_or(span.start, |e| unparen(e).span().start),
                    };
                    return Err(r.error(
                        "no-export",
                        "a component is `const` lines and one return of an element",
                        at,
                    ));
                }
                for x in &stmts[..stmts.len() - 1] {
                    lets.extend(
                        r.before(x.span().start)
                            .into_iter()
                            .map(|c| format!("// {c}")),
                    );
                    let s = r.src(x.span()).trim_end();
                    let s = s.strip_suffix(';').unwrap_or(s);
                    lets.push(canon_value(&format!("{s};"), false));
                }
                let Some(Statement::ReturnStatement(ret)) = stmts.last() else {
                    unreachable!()
                };
                lets.extend(
                    r.before(ret.span.start)
                        .into_iter()
                        .map(|c| format!("// {c}")),
                );
                el = ret.argument.as_ref();
            }
            match el.map(unparen) {
                Some(Expression::JSXElement(e)) => {
                    let mut l = lead;
                    l.extend(r.before(e.span.start));
                    let mut top = r.el(e, l)?;
                    if top.id.starts_with('\0') {
                        top.id = top.tag.to_lowercase();
                    }
                    root = Some(top);
                    trailing.extend(r.before(span.end));
                    continue;
                }
                _ => return Err(no_export(&r, span.start)),
            }
        }
        let id = match st {
            Statement::ImportDeclaration(i) => format!("import:{}", i.source.value.display()),
            Statement::ExportDeclaration(e) => match &e.declaration {
                Declaration::VariableDeclaration(v) => {
                    match v.declarations.first().map(|d| &d.id) {
                        Some(BindingPattern::BindingIdentifier(b)) => format!("export:{}", b.name),
                        _ => "export:undefined".to_string(),
                    }
                }
                _ => {
                    n += 1;
                    format!("stmt:{n}")
                }
            },
            _ => {
                n += 1;
                format!("stmt:{n}")
            }
        };
        if tops.iter().any(|t| t.id == id) {
            return Err(r.error(
                "duplicate-import",
                format!("\"{id}\" is written twice"),
                span.start,
            ));
        }
        r.inside(span.end);
        let whole = r.src(span);
        let src = whole.trim();
        let skipped = (whole.len() - whole.trim_start().len()) as u32;
        // where the shared value sits in `src`, as JavaScript counts (UTF-16 units)
        let units = |at: u32| {
            src[..(at - span.start - skipped) as usize]
                .encode_utf16()
                .count() as u32
        };
        let shared = match st {
            Statement::VariableDeclaration(v) => shared_form(v, &parsed.program.comments)
                .into_iter()
                .next()
                .map(|(name, at)| Shared {
                    name: name.to_string(),
                    at: at.as_ref().ok().map(|s| [units(s.start), units(s.end)]),
                    value: at.as_ref().ok().map(|s| canon_value(r.src(*s), false)),
                    why: at.err().map(str::to_owned),
                }),
            _ => None,
        };
        tops.push(Top {
            id,
            src: src.to_string(),
            lead: some(lead),
            shared,
        });
    }
    let mut end = trailing;
    end.extend(r.before(u32::MAX));
    Ok((
        Tree {
            tsx: 1,
            tops,
            form: form.into(),
            name,
            lets: some(lets),
            root: root.into_iter().collect(),
            end: some(end),
        },
        r.marks,
    ))
}
