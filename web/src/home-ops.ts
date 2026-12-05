// Operations that read nothing of the project they run in, so they do not make the tab read it from browser storage:
// what the start screen asks before a project is opened (its list, the Marketplace's projects, the AI's activity, the
// account), and the MOGA home's settings. Any other operation reads its project first (store.ts ensureProject): an
// operation missing here only reads a project sooner, never finds one half there. hub_search, hub_info and
// hub_items read only moga.json (what was imported), which is always read.
export const HOME_OPS = new Set(
  (
    'list_projects working_projects new_project indexed_folders record_activity activity track analytics set_analytics usage ' +
    'list_engines list_providers list_models list_agent_models list_prices set_provider doctor hub_search hub_info hub_items hub_hot_tags hub_me ' +
    'hub_favorites hub_sign_in hub_sign_in_check hub_sign_out cloud_projects beta beta_tags beta_related_tags beta_redeem ' +
    'beta_invites beta_apply beta_sign_out'
  ).split(' '),
);
