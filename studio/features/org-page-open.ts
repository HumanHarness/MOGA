// Which organization's page is showing, over the panels (org-page.tsx): on its own so Settings and the start screen
// can open it without importing the page.
import { scoped } from '../scope';

export const orgPage = scoped<string | null>(null);
