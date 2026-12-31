// What the preview notes of one load of its stage (preview-stage.ts keeps the newest in `trace`).

/** How the last load went, step by step: the preview's own state (loading, slow, failed) and the diagnosis a person
 * copies to report it. `document` is the web version reading the document to hand over; `sent` is the load reaching
 * the stage's frame; `drawn` is the stage's answer. */
export type LoadStep = 'document' | 'sent' | 'drawn';
export type LoadTrace = {
  seq: number;
  what: string;
  started: number;
  steps: { step: LoadStep; ms: number }[];
  error?: { step: 'document' | 'stage'; message: string; ref: string; noGpu: boolean };
};
