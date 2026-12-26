# Lay out words that change

For components, cards, titles and captions whose words get longer: another language, new copy.

The copy in a video changes after it is laid out. Someone rewrites a line, the English is half again as long as the Chinese, a number grows a digit. A layout that fixes where each word goes breaks on the first change. Fix the box, and let everything inside it flow.

## 1. One component or separate elements

| The parts                                                                                                                            | Make them                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sit beside or under each other and make room for each other (a title, subtitle and chips; a card's number, label and bar)            | **One component**, laid out with `<Row>` and `<Column>`, so a longer title pushes the subtitle down instead of landing on it.                        |
| Move on their own paths, or will be retimed, restyled or swapped one at a time                                                       | **Separate elements**, each with its own keyframes.                                                                                                  |
| Stay on screen across a cut, or travel from one shot into the next (a logo that flies into the corner, a card that becomes a header) | **One element in the outer composition**, over both shots, keyframed from where it starts to where it lands. Never a copy in each shot faded across. |

For the third row, leave the room empty in the shot it lands in: a slot of the element's final size. The two then agree when the copy on either side changes.

## 2. Size from the box

- Give the container a `w` and `h`, and place what it holds with `gap`, `padding`, `justify` and `align`, never with fixed offsets for parts that hold words.
- In a web page (`<Html>`), size in `%`, `fr`, `vmin` or container units (`cqmin`), so one page works as a full-frame card and as a small tile. Clamp type at both ends: `font-size: clamp(48px, 9cqmin, 112px)`.
- Type made for a phone's interface reads small in a video. At 1080p, about 32 px for body text and 48 px for a headline are comfortable starting points.

## 3. Wrap first, shrink second, never clip

1. **Wrap.** Give a `<Text>` a `w`, so a longer translation wraps. In a page, use `text-wrap: balance` for headlines, `text-wrap: pretty` for body and `overflow-wrap: anywhere` for addresses, code and long names. Korean wants `word-break: keep-all`.
2. **Shrink** only what must stay on one line (a number, a name) or a block that still does not fit. Measure the final content: the number at its target, the typed line in full, every word a swap will show. Fit once when the words or the box change, not on every frame, or the layout jitters.
3. **Still too long:** the copy is too long for this element. Shorten it. Nobody can hover over a video to read the rest of a cut-off line.

In a page, wait for `document.fonts.ready` before the first measure, or the widths are the fallback font's.

## 4. Lay out the end state, move with transforms

Lay every part out where it lands and keep that layout for its whole life. Move it with position, scale, rotation and opacity on top, so words that arrive letter by letter or a number counting up do not push their neighbours around. Make the room for the longest state from the start.

## 5. Check with long copy

Put the longest words you expect into each text parameter, switch the preview to each of the film's languages, and look at the moments where the words are at rest.
