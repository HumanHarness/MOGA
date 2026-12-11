// Whether Settings is showing, over the panels, and at which section: on their own so the shortcuts, and whatever sends
// the person to a page (the plan's, from a read-only project), can open it without importing Settings.
import { scoped } from '../scope';

export const settingsOpen = scoped(false);

export type Section =
  | 'appearance'
  | 'general'
  | 'account'
  | 'org'
  | 'billing'
  | 'notifications'
  | 'agent'
  | 'usage'
  | 'keys'
  | 'projects'
  | 'panels'
  | 'beta'
  | 'diagnostics'
  | 'about'
  | 'community';
/** The section Settings shows. */
export const section = scoped<Section>('appearance');

/** Opens Settings at a section. */
export function openSettingsAt(s: Section) {
  section.set(s);
  settingsOpen.set(true);
}
