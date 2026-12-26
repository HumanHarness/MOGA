// What a server answers about one film in TSX, for a test that opens the whole Studio on answers of its own.
const ok = (result: unknown) => ({ body: { ok: true, result } });
const attrs = { width: '{1920}', height: '{1080}', fps: '{30}', duration: '{10}' };
const tree = { $tsx: 1, tops: [], form: 'value', root: [{ tag: 'Composition', id: 'film', attrs, children: [] }] };

/** `film`: ten seconds long, with nothing in it. */
export const FILM = {
  'POST */api/ops/read_tsx': ok({ origin: 'film', tree, text: '', lines: [] }),
  'POST */api/ops/timeline_rows': ok({ version: 'v1', layout: 'layers', fps: 30, duration: 10, rows: [] }),
};
export const FILM_TAB = 'id:tab-tsx-compositions/film.tsx';
