// What lint says beside the compiler's own findings (engine/format) and the project's rules (lint/rules.json): only what
// stops a film from being drawn as it is written, and what a person marked. How a picture should look is not MOGA's to
// judge (issue #2847).
import type { Severity } from './types.ts';

// Every rule has an id, a severity and what it means, so an agent can act on the report without a person.
export const RULES: Record<string, { sev: Severity; doc: string }> = {
  'i18n/missing': { sev: 'warn', doc: 'A readable string has no translation in the language being checked; it falls back to the source language.' },
  'media/missing': { sev: 'error', doc: 'An element shows a file that is gone from where it was: relink_media it, or refetch_media.' },
  'media/unknown': { sev: 'error', doc: 'An element names a file by an id ("media:<id>") the project does not have, or in TSX, which takes its path.' },
  'font/missing': {
    sev: 'warn',
    doc: 'A text names a font the project does not carry, so it is drawn in Noto Sans SC: add_font copies an installed one into the project.',
  },
  'example/repeat': { sev: 'error', doc: 'An element a person marked as a bad example is back, unchanged.' },
  'composition/label': { sev: 'error', doc: "A composition's label or icon (its meta) is not one MOGA has, so the Studio shows the default." },
};
