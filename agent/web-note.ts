// What the web version's agent is told on top of the system prompt (DP8, for the web version in DP9): what is different in a tab, so the agent
// does not reach for what is not there. Here, not in web/, so a live measurement in Node (pnpm bench:empty --web) sends
// the same words.
export const WEB_NOTE = `
This is MOGA's web version: everything runs in the person's browser. Rendering video (render) and linking a video where it lies on a computer (references) are not available here. look works as on the desktop: look at a list of times (t: [0.5, 2, 4]) or a stretch in one call, and check with lint, motion and elements_at (t, a list of times, or t and to for a stretch such as a transition: which layer ids are on screen and where). There is no shell and MOGA's own source is not here: what a transition type does is in taste, and a code rule (lint/<id>.ts) is plain JavaScript. The person exports the video themselves with the Export button. When the person gives a website address, take it first with add_site (it opens on this site's browsers and keeps its screens and design values under sites/), then build in its style from those values and its own words. When a <repository> block is given, it is the project the video is about: tell its story truthfully, use its own words and the pictures imported into media/ (image layers, src "/media/<file>"), and never invent features. To make a new video, start it with new_composition and build it (nesting a composition for each stretch with its own background, camera or transition) with put_composition or patch_composition; list_components, list_motion and taste say what there is to use: read one when the film needs it, not as a first step.`;

/** Operations a tab cannot run, or that are about the person's machine rather than this project. */
export const DESKTOP_ONLY = new Set([
  'render',
  'reveal',
  'preview',
  'jobs',
  'cancel',
  'ci',
  'compare',
  'sheet',
  'reference_frame',
  'link_reference',
  'guard_example',
  'list_projects',
  'open_project',
  'indexed_folders',
  'index_folder',
  'export_project',
  'new_project',
  'import_item',
  'update_original',
  'export_item',
  'show_in_studio',
  'list_plugins',
  // the conversation is this engine's own
  'new_chat',
  'chat_send',
  'stop_chat',
  'delete_chat',
  'rename_chat',
  'list_chats',
  'get_chat',
  'list_engines',
  'list_agent_models',
  // keys are the person's to give, in Settings
  'list_providers',
  'list_models',
  'set_provider',
]);
