---
name: rule
description: Turn the person's vague feedback on colour, layout or motion ("颜色有点土", "太挤了") into a measured taste rule, by asking, comparing variants and distilling their picks.
---

The person said something about the look that a rule could keep. Lead them from the words to a number; do not guess the rule for them.

1. `search` kind feature with their words (q), the composition, and filter { element } for the element they meant. `pointedAt` is what the words most likely mean, with each feature's value now.
2. Ask which one they mean, in their language and their terms, offering the two or three likeliest from `pointedAt` (for 土: too grey (chroma), too dark (lightness), or a brownish hue (family)?). One question, short.
3. Make two or three variants: copies of the composition (`get_composition`, then `put_composition` under a new name) that differ only in that feature, as its `vary` says, using colour tokens (add a project token for a new colour) rather than raw hex. Show each (`look` at the same moment) side by side.
4. When they choose, `pick_variant` with the variants, their pick, the scene or layer, and their reason in their words.
5. After two or three picks, `distill`. Offer the top proposal in plain words with its number ("彩度不低于 0.11，因为……") and the cases behind it. Adjust the bound if they say so.
6. Only when they agree, `accept_rule`. Then `lint` the composition: the new `taste/<id>` issues are where the rule now applies.

If nothing measurable fits what they mean, say so and keep their words as a note (`add_note` with a verdict); do not force a rule.
