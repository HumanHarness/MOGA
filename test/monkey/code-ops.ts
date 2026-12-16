// Row 7 of the audit (docs/decisions/render-graph.md): a code element's page and param, the script it loads from the
// project, a project component's source, schema, tag and attrs, and a kept site's piece and its picture.
import { EASES, edit, other, OUTSIDE, pick, type Operation } from './catalogue.ts';
import * as fixture from './fixture.ts';

export const CODE: Operation[] = [
  {
    category: 'code',
    name: 'page',
    on: ['code'],
    enabled: (_, e) => !!e,
    // The page itself, given again (add_code with the element's id replaces its page and keeps its box).
    make: (s, e) => ({ op: 'add_code', input: { composition: s.name, id: e!.id, html: fixture.PAGES.find((p) => p !== e!.props?.html) } }),
  },
  {
    category: 'code',
    name: 'param',
    on: ['code'],
    enabled: (_, e) => !!e,
    // A value the page reads (MOGA_CODE.params, seek's second argument): at rest, keyframed, or its track cleared.
    make: (s, e, r) => {
      const k = r();
      if (k < 0.4) return edit(s, e!, { props: { 'param:level': other(r, [0, 0.3, 0.5, 1], e!.props?.['param:level']) } });
      if (k < 0.8)
        return edit(s, e!, {
          keyframes: {
            'param:level': [
              { t: 0, v: pick(r, [0, 0.2]) },
              { t: pick(r, [1, 2]), v: pick(r, [0.6, 1]), ease: pick(r, EASES) },
            ],
          },
        });
      return edit(s, e!, { keyframes: { 'param:level': null } });
    },
  },
  {
    category: 'code',
    name: 'paint',
    enabled: () => true,
    // The script the page loads from the project, saved again by hand with another colour.
    make: (_, __, r) => ({ op: OUTSIDE, input: { write: 'media/lib/paint.js', data: Buffer.from(pick(r, fixture.PAINTS)).toString('base64') } }),
  },
  {
    category: 'code',
    name: 'component-code',
    enabled: () => true,
    // The project component's source, put again: another version, or the same one.
    make: (_, __, r) => ({ op: OUTSIDE, input: { write: 'components/mk-chip/component.js', data: Buffer.from(pick(r, fixture.CHIPS)).toString('base64') } }),
  },
  {
    category: 'code',
    name: 'component-schema',
    enabled: () => true,
    // Its props' defaults: what an element that sets no size draws.
    make: (_, __, r) => ({
      op: OUTSIDE,
      input: {
        write: 'components/' + pick(r, ['mk-chip', 'mk-dot']) + '/schema.json',
        data: Buffer.from(JSON.stringify(pick(r, fixture.SCHEMAS))).toString('base64'),
      },
    }),
  },
  {
    category: 'code',
    name: 'tag',
    on: ['component'],
    enabled: (_, e) => !!e,
    // Which component the element draws: another of the project's own, or one started or brought in since.
    make: (s, e, r) => {
      const others = s.library.components.filter((t) => t !== e!.props?.tag);
      return edit(s, e!, { props: { tag: others.length ? pick(r, others) : 'mk-chip' } });
    },
  },
  {
    category: 'code',
    name: 'attr',
    on: ['component'],
    enabled: (_, e) => !!e,
    // An attr at rest (or none: the schema's default), or keyframed as "attr:size".
    make: (s, e, r) => {
      const k = r();
      const attrs = { ...(e!.props?.attrs as Record<string, unknown> | undefined) };
      if (k < 0.3) return edit(s, e!, { props: { attrs: { ...attrs, fill: other(r, ['#e91e63', '#fdd835', '{md.sys.color.primary}'], attrs.fill) } } });
      if (k < 0.5) {
        const { size: _size, ...rest } = attrs;
        return edit(s, e!, { props: { attrs: attrs.size === undefined ? { ...attrs, size: pick(r, [0.3, 1]) } : rest } });
      }
      if (k < 0.8)
        return edit(s, e!, {
          keyframes: {
            'attr:size': [
              { t: 0, v: 0.2 },
              { t: pick(r, [1, 2]), v: pick(r, [0.7, 1]), ease: pick(r, EASES) },
            ],
          },
        });
      return edit(s, e!, { keyframes: { 'attr:size': null } });
    },
  },
  {
    category: 'code',
    name: 'piece',
    enabled: () => true,
    // The kept site's piece, or its picture, saved again by hand.
    make: (s, _, r) =>
      r() < 0.5
        ? { op: OUTSIDE, input: { write: 'sites/demo/html/piece.html', data: Buffer.from(pick(r, fixture.PIECES)).toString('base64') } }
        : { op: OUTSIDE, input: { write: 'sites/demo/img/dot.png', data: pick(r, s.variants.image) } },
  },
];
