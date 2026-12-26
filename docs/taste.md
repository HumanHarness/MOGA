# Taste from feedback

A person's taste is what they keep and what they reject. MOGA keeps both, with their words, so the next video starts out
knowing it. MOGA has no taste of its own to impose: it ships no rule about how a picture should look or move.

## Cases: notes with a verdict

Any review note can carry `verdict: "good"` (keep doing this) or `"bad"` (never again), plus `tags`. Anchor it to an
element when the point is about one (a card, a headline, a nested composition); a note without one is about the moment.

`add_note { composition, t, text, element?, verdict?, tags? }` writes one. A bad case is also an open note to fix; a good
case is a keeper and never counts as open. Marks in the library (`mark_example`, what the Studio's good and bad buttons
write) are cases too. `cases` lists them all, each with its words and the kind of element it is on.

A choice between variants becomes cases by marking them: the pick good, the others bad.

## A bad example must not come back

`lint` compares a composition with the elements marked bad, and reports one that is back unchanged (`example/repeat`).

## Rules lint checks

`lint/rules.json` holds the project's own rules. A rule bounds an attribute (`min`, `max`) or how much two elements may
overlap at given moments (`pair`, `at`, `max`); it can be limited to some compositions, and excused on others with a
reason. The `/rule` skill walks the agent through one: ask what should change, show it, propose the bound, and write it
only once the person agrees.

```json
{
  "rules": [
    { "id": "title-size", "tag": "Text", "attr": "size", "min": 40, "severity": "error" },
    { "id": "clear", "pair": ["title", "logo"], "at": [1, 2], "max": 0, "compositions": ["teaser"] }
  ]
}
```

Beside these, `lint` says only what keeps a film from being drawn as it is written: what the compiler refuses, a file
that is missing, a string with no translation, a page that reads the clock or the network.

## Rules kept in TASTE.md

`TASTE.md` can hold `rules:` (written by hand or with `accept_rule`), each with its reason and the cases it came from.
They are library items of kind `rule`: `browse` lists them, @ in a chat hands one to the agent with its reason, and they
travel to another project with its taste (`export_item taste`). `ci` checks that a rule still agrees with its own cases.

`lint` does not apply them, nor the rules older projects wrote as code (`lint/<id>.ts`): both read the JSON documents
compositions were before 1.0. The files are kept as they are. How a person settles a check with the agent, and how it runs
on a film, is designed again after 1.0 ([#2847](https://github.com/HumanHarness/MOGA/issues/2847)).
