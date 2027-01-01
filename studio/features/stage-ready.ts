// Whether the preview's stage has drawn what is shown (preview-stage.ts keeps it), on its own so that what the stage
// itself imports, the guide among it, can wait for it.
import { scoped } from '../scope';

export const ready = scoped(false);
