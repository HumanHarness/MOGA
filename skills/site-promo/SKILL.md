---
name: site-promo
description: Make a promo film of a website the person @-mentioned - what the site sells and says, told as hook, problem, answer, features and call to action, rebuilt from the page's own elements, words, fonts and colours rather than screenshots.
---

The person @-mentioned a website (`<mention kind="site">`) and wants its promo: a short film that sells what the site sells. The site is the subject. Its own words, product, numbers and elements are the content; do not swap in another product unless the message names one, and then the site only lends its look.

A promo is not a tour of screenshots and not a deck. It tells a short story in moving type and shapes, and shows the product's real pieces (its logo, its main button, its cards, its input) as live elements that assemble, move and get used.

1. Read the site. The mention lists its `<part>`s (each band of the page as real markup: `html` is what an html element takes, with its heading and words) and inside each its `<element>`s (a heading, a button, an input, a card, a logo, each its own `html`, with its size). Look at a `<picture>` (`path`) to see how it looks, but never put a picture in the film. Write down, in your reply:
   - the promise: the hero heading and its line under it, in the site's words;
   - the problem it answers (say it from the site's own words; if the site never names one, the plain opposite of its promise);
   - three or four features, each with the words its part uses and the element that shows it;
   - the call to action (its main button) and the address.
     Keep their wording; shorten, never rewrite.
2. Plan five beats, 20 to 30 s in all, one composition, 1920x1080 at 30 fps unless asked:
   - **Hook** (2 to 4 s): one short line, word by word (`split: "word"`, `chars-rise` or `chars-in`), big, on the site's ground colour. One word may swap in place for the next (fade-out one, rise the other at the same x, y).
   - **Problem** (3 to 5 s): the problem in two or three short lines, one at a time, with a simple line drawing that moves under them (thin bars (shapes with no path) that `draw` out, small circles or rings that orbit or pulse, `idle` drift). The words sit in the site's ink; at most one line on screen at a time.
   - **Answer** (4 to 6 s): the logo element arrives (`grow` or `pop`), then the hero part builds itself (`build`), and the promise types or rises in the site's own font.
   - **Features** (8 to 14 s): for each feature, its element or part comes in (`build` for a part, `pop` for a card or button, `typing` text into an input element's place), its heading rises beside it, and a line or shape links it to the next. Carry one thing across each change: the camera keeps its direction, or an element moves and rescales into the next beat.
   - **CTA** (3 to 4 s): the main button element (its real markup) settles in the centre, is pressed once (`squish`, with a `tap` pointer if there is one), then the address under it; end on a `fade`.
3. Build it, layout first, then motion:
   - **Elements, not pictures.** A piece of the page is an html element: `{ "type": "html", "props": { "src": "<part or element html>", "x": .., "y": .., "w": .. } }`. x, y is its centre; w scales it (keep it near its own w, or at most 1.6 times for a button or logo); `build: <s>` makes a part's blocks enter one after another. Animate the whole layer with presets (`pop`, `grow`, `rise`, `glide`, `squish`) and `anim` on x, y, scale, opacity.
   - **Fill the frame.** The frame is 1920x1080 and a beat is about one thing, centred near y 540 of its place in the world: that thing fills half to four fifths of the frame's width. Scale elements up to get there (a button or input at w 640 to 900, a card at w 900 to 1300, a part at w 1500 to 1800, or push the camera's zoom to 1.6 to 2.4 onto it); a page element at its own small size in a big empty frame is a failure. A line sits next to its element, never alone in the top third over an empty frame.
   - **Type in the site's font.** Text elements take the site's font family by name in `font` when its `<fonts loaded="true">`, and its colours as `{site.<name>.*}` tokens (a colour is one string). Big kinetic lines (`fontSize` 96 to 160 for the hook, 64 to 88 for lines after it), split by word or character.
   - **Shapes for motion.** Lines (a `shape` with no `d`, `h` 2 to 4 and `draw`), dots and rings (a `shape` with no `d` and `radius` half its size; a ring has `stroke` and `strokeWidth` and no fill), drawn in the site's accent. They move all the time: `idle: true`, or an `anim` on x, y, rotate, scale.
   - **One camera.** Lay the beats out in one world (one composition, or a few compositions nested in it and joined by `push` / `zoom`) and move the camera between them (`camera.anim` on x, y, zoom with `{video.motion.spring.soft}` or `glide`; never linear), so beats flow into each other instead of cutting.
   - **Overlap.** The next move starts about a third of the way into the last one's settle; words arrive while the camera still eases. Nothing holds still for more than about 1.5 s.
     The shape of it, so there is nothing to probe (the camera's x, y is the world point at the frame's centre):

   ```json
   {
     "id": "film",
     "type": "composition",
     "start": 0,
     "end": 24,
     "background": "{site.<name>.bg}",
     "camera": {
       "props": { "x": 960, "y": 540, "zoom": 1 },
       "anim": [
         { "prop": "x", "to": 2880, "at": 4.2, "ease": "{video.motion.spring.glide}" },
         { "prop": "x", "to": 4800, "at": 9.5, "ease": "{video.motion.spring.glide}" }
       ]
     },
     "elements": [
       {
         "id": "hook",
         "type": "text",
         "props": { "text": "<hook line>", "x": 960, "y": 540, "fontSize": 140, "split": "word", "font": "<site font>", "color": "{site.<name>.ink}" },
         "motion": [{ "use": "chars-rise", "at": 0.3 }]
       },
       {
         "id": "rule",
         "type": "shape",
         "idle": true,
         "props": { "x": 2880, "y": 660, "w": 720, "h": 3, "fill": "{site.<name>.accent}" },
         "motion": [{ "use": "draw", "at": 4.4 }]
       },
       {
         "id": "logo",
         "type": "html",
         "props": { "src": "/sites/<name>/html/part-1-1.html", "x": 4800, "y": 300, "w": 320 },
         "motion": [{ "use": "grow", "at": 9.6 }]
       },
       { "id": "hero", "type": "html", "props": { "src": "/sites/<name>/html/part-1.html", "x": 4800, "y": 640, "w": 1200, "build": 10.2 } }
     ]
   }
   ```

4. Run `lint` until it has no errors, then `sheet` and `preview` and look at them: a frame that is only a screenshot-like page band with nothing moving is a failure (build it, or move into one element of it); two neighbouring frames that look like separate slides need a camera move or a carried element between them.
5. Reply with the plan from step 1 (promise, problem, features, call to action, in the site's words), the composition name, and one line per beat on what moves.
