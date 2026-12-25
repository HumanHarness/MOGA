use super::*;

impl Compiler<'_, '_> {
    pub(super) fn text_marks(
        &mut self,
        arr: &ArrayExpression,
        el: &str,
        path: &str,
    ) -> Option<Param> {
        let mut marks = vec![];
        for entry in &arr.elements {
            let Some((text, color, span)) = entry.as_expression().and_then(pair) else {
                self.error(
                    "bad-marks",
                    "each mark needs nonempty text and a colour",
                    entry.span(),
                    Some(el),
                    Some("marks"),
                    Some(r##"marks={[{text: "red", color: "#f00"}]}"##.into()),
                );
                return None;
            };
            self.string(
                &color,
                span,
                &p("marks", Type::Color, false, None),
                el,
                path,
            )?;
            let color = self.own_css(&color).unwrap_or(color);
            let text = self.words(&text, path);
            marks.push((collapse_spaces(&text), color));
        }
        Some(Param::Fixed(Value::Marks(Arc::new(marks))))
    }
}

fn pair(x: &Expression) -> Option<(String, String, Span)> {
    let Expression::ObjectExpression(obj) = unparen(x) else {
        return None;
    };
    let (mut text, mut color) = (None, None);
    for field in &obj.properties {
        let ObjectPropertyKind::ObjectProperty(prop) = field else {
            return None;
        };
        let Expression::StringLiteral(s) = unparen(&prop.value) else {
            return None;
        };
        let v = s.value.as_str()?;
        match key_name(&prop.key).as_str() {
            "text" if text.is_none() && !v.trim().is_empty() => text = Some(v.to_owned()),
            "color" if color.is_none() => color = Some((v.to_owned(), s.span)),
            _ => return None,
        }
    }
    let (color, span) = color?;
    Some((text?, color, span))
}

impl Node {
    pub(super) fn text_marks(&self, text: &str) -> Vec<crate::scene::TextMark> {
        let Some(Param::Fixed(Value::Marks(marks))) = self.prop("marks") else {
            return vec![];
        };
        let mut next = std::collections::HashMap::new();
        let mut out = vec![];
        for (word, color) in marks.iter() {
            let from = next.entry(word).or_insert(0usize);
            if let Some(i) = text[*from..].find(word) {
                let start = *from + i;
                *from = start + word.len();
                out.push(crate::scene::TextMark {
                    range: start..*from,
                    color: crate::color(&shown(color)).unwrap_or_default(),
                });
            }
        }
        out
    }
}
