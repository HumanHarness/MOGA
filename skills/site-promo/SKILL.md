---
name: site-promo
description: Make a promo film of a website the person @-mentioned - what the site sells and says, shown with its own pictures, words and colours, in one continuous camera move rather than a deck of title cards.
---

The person @-mentioned a website (`<mention kind="site">`) and wants its promo: a short film that sells what the site sells. The site is the subject. Its own words, headings, product, numbers and pictures are the content; do not swap in another product unless the message names one, and then the site only lends its look.

1. Read the site. Open its pictures (`<picture>`: the first screen in light and dark, the whole page) and its parts (`<section>`: each band of the page as its own picture, with its heading and first words). Write down, in your reply, the one thing the site promises (its hero headline) and the three to five parts that prove it, each with the words it uses. Keep their wording; shorten, never rewrite.
2. Plan one film, not slides. A promo that reads like a deck is the failure to avoid: a new background, a centred heading fading in, a cut, again. Instead:
   - One world. Lay the site's pictures out as one tall page in world space (image layers, `src` the `/sites/<name>/...` path given, `w` and `h` their real size, stacked at their page `y`), and let the scene camera travel it: a slow push into the hero, a glide down to the next part, a zoom onto the detail that matters (a price, a button, a chart), then pull back out. Camera keys: `camera.anim` with `x`, `y`, `zoom`, on the soft springs (`{video.motion.spring.soft}`, `glide`) or the `shift` bezier; never linear.
   - Carry things across. When the film does cut, something stays: the same headline layer moves and rescales into the next shot, a button flies to where it sits on the next part, the camera keeps its direction. Use `push` or `zoom` transitions that continue the camera's motion; `fade` only to end.
   - Overlap moves. The next move starts before the last one settles (about a third of the way into its settle); text arrives while the camera is still easing in, not after it stops. Nothing holds still for more than about a second and a half: keep a slow drift (`idle`, or a camera creep) under every hold.
   - Words over pictures, not instead of them. Big type (the site's own heading, split by character or word with `chars-in` / `chars-rise`) appears over or beside the real screenshot it belongs to, in the site's colours (`{site.<name>.*}` tokens); at most one line of words on screen at a time.
   - End on the site's call to action (its main button's words, drawn with its colours and corner radius) and its address.
     The shape of it, so there is nothing to probe (one scene; the camera's x, y are the world point at the frame's centre):
   ```json
   {
     "id": "world",
     "start": 0,
     "end": 20,
     "camera": {
       "props": { "x": 960, "y": 450, "zoom": 1.1 },
       "anim": [
         { "prop": "y", "to": 1400, "at": 2.2, "ease": "{video.motion.spring.glide}" },
         { "prop": "zoom", "to": 1.4, "at": 2.6, "ease": "{video.motion.spring.soft}" }
       ]
     },
     "layers": [
       { "id": "hero", "type": "image", "bleed": true, "props": { "src": "/sites/<name>/light.png", "x": 960, "y": 450, "w": 1440, "h": 900 } },
       { "id": "part2", "type": "image", "bleed": true, "props": { "src": "/sites/<name>/section-2.png", "x": 960, "y": 1400, "w": 1440, "h": 700 } },
       {
         "id": "line2",
         "type": "text",
         "props": { "text": "<its heading>", "x": 960, "y": 1180, "fontSize": 72, "split": "char", "color": "{site.<name>.ink}" },
         "motion": [{ "use": "chars-in", "at": 2.4 }]
       }
     ]
   }
   ```
   A layer's x, y is its centre; put a part at y = its page y + h / 2 (plus where the hero ends if you stack them yourself). Words that must stay put while the camera moves take `"fixed": true`.
3. Build it: one composition, 15 to 30 s, 1920x1080 at 30 fps unless asked. Lay out first, then motion; every move a preset (`list_motion`) or a camera key with a token ease. Run `lint` until it has no errors, then `sheet` and `preview` and look at them: if two neighbouring frames look like separate slides, join them with a camera move or a carried layer.
4. Reply with the plan from step 1 (promise, parts, words), the composition name and what the camera does in each part.
