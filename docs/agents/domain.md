# Domain docs

How the engineering skills (Matt Pocock's and pstack's) read and record MOGA's domain language and decisions.

## Before exploring, read these

- **[`GLOSSARY.md`](../../GLOSSARY.md)** at the repo root. It owns the product's words: one term per concept, with the words to avoid. MOGA is a single context, so there is no `GLOSSARY-MAP.md`.
- **[`docs/decisions/`](../decisions/)**: the decisions whose area you are about to touch. Older decisions are numbered files (`0001-architecture-and-shell.md` … `0010-code-layers.md`); new ones are topic documents (`docs/decisions/<topic>.md`, one section per decision, such as `document-model.md`).
- **[`docs/design.md`](../design.md)** (generated from `design/axioms.json`): the FRs and DPs. A change names the FR it serves (see "Axiomatic design" in `AGENTS.md`).

## Use the glossary's vocabulary

When your output names a domain concept (an issue title, an operation or field name, a refactor proposal, a hypothesis, a test name, UI copy), use the term as `GLOSSARY.md` defines it. Don't drift to synonyms the glossary lists as words to avoid.

If the concept you need isn't in the glossary yet, either you're inventing language the project doesn't use (reconsider) or there's a real gap: add it with `/domain-modeling` in the same change.

## Record decisions

Record a new decision with `/domain-modeling` as a section in the matching `docs/decisions/<topic>.md` (create the topic file when none fits): the decision, a brief why, and what enforces it. Leave the numbered files as they are; when a new decision replaces part of one, say so in both places.

## Flag decision conflicts

If your output contradicts an existing decision, surface it explicitly rather than silently overriding:

> _Contradicts ADR 0004 (frame-time previews), but worth reopening because…_
