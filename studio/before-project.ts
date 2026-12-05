// Opening the app reads no project: the start screen shows first, and a project is read once it is opened from there
// (App.tsx start). Until then what follows a project (the library, the panels, what waits for a look) asks for nothing.
import { projectId } from './api';
import { info, launching } from './store';

/** The start screen is showing (or not yet known to) and no project has been read behind it. */
export const beforeProject = () => launching() !== false && !info() && !projectId();
