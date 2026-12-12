// What a project takes from outside itself and keeps pointing at there: a video on disk linked where it is
// (link_reference), shown by a video element, written over or moved by hand, found again (relink_reference) and let
// go (delete_reference); and a web page taken for its look (add_site), whose colours become tokens the film can name.
// The video is real (ffprobe reads it when it is linked), made with ffmpeg; the page is served from this process.
import fs from 'node:fs';
import type { Layer } from '../../core/types.ts';
import { edit, OUTSIDE, pick, type Operation, type Scope } from './catalogue.ts';

/** Where the linked video is now (one of its two places), if anywhere. */
const here = (s: Scope) => s.elsewhere.linked.find((f) => fs.existsSync(f));
/** A link whose file is not where moga.json says. */
const lost = (s: Scope) => s.references.filter((f) => s.elsewhere.linked.includes(f) && !fs.existsSync(f));
const INKS = ['c62828', '2e7d32', '6a1b9a'];

export const ELSEWHERE: Operation[] = [
  {
    category: 'elsewhere',
    name: 'link',
    needs: 'ffmpeg',
    enabled: (s) => !!here(s) && !s.references.includes(here(s)!),
    // the video used where it is, not copied in
    make: (s) => ({ op: 'link_reference', input: { path: here(s)! } }),
  },
  {
    category: 'elsewhere',
    name: 'linked-src',
    needs: 'ffmpeg',
    on: ['video'],
    enabled: (s, e) => !!e && s.references.some((f) => s.elsewhere.linked.includes(f)) && !s.references.includes(String(e.props?.src)),
    // a video element shows it, by its absolute path
    make: (s, e, r) =>
      edit(s, e as Layer, {
        props: {
          src: pick(
            r,
            s.references.filter((f) => s.elsewhere.linked.includes(f)),
          ),
        },
      }),
  },
  {
    category: 'elsewhere',
    name: 'linked-write',
    needs: 'ffmpeg',
    enabled: (s) => !!here(s),
    // written over by hand, with the other video or the same one again
    make: (s, _, r) => ({ op: OUTSIDE, input: { write: here(s)!, data: pick(r, s.elsewhere.videos) } }),
  },
  {
    category: 'elsewhere',
    name: 'linked-move',
    needs: 'ffmpeg',
    enabled: (s) => !!here(s),
    // moved on disk by hand: what names it draws nothing until it is relinked
    make: (s) => ({ op: OUTSIDE, input: { from: here(s)!, to: s.elsewhere.linked.find((f) => f !== here(s))! } }),
  },
  {
    category: 'elsewhere',
    name: 'relink',
    needs: 'ffmpeg',
    enabled: (s) => lost(s).length > 0 && !!here(s) && !s.references.includes(here(s)!),
    make: (s, _, r) => ({ op: 'relink_reference', input: { from: pick(r, lost(s)), to: here(s)! } }),
  },
  {
    category: 'elsewhere',
    name: 'unlink',
    needs: 'ffmpeg',
    enabled: (s) => s.references.length > 0,
    // the link let go (the file stays where it is); an element may still name it
    make: (s, _, r) => ({ op: 'delete_reference', input: { path: pick(r, s.references) } }),
  },
  {
    category: 'elsewhere',
    name: 'site',
    enabled: () => true,
    // a page's look kept, under a name the film's colours use ({site.brand.ink}), one nothing uses, or a new one
    make: (s, _, r) => ({ op: 'add_site', input: { url: `${s.elsewhere.site}/?ink=${pick(r, INKS)}`, name: pick(r, ['brand', 'spare', 'shop']) } }),
  },
];
