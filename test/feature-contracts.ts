// Each name selects a surface and a reviewed workflow independently of its storage classification.
// Keeping the two independent lets a test catch an edit newly hidden from agents or a local operation
// that now writes shared files. See docs/agents/collaboration.md for the review and replay procedure.
type Surface = 'both' | 'external' | 'person';
type Delivery = {
  retry: string;
  offline: string;
  permission: string;
  undo: string;
  recovery: string;
};
export type Contract = Delivery & {
  keep: string;
  overwrite: string;
  journey: string;
  model: string;
  monkey: string;
};
const room: Delivery = {
  retry: 'Resend the same copy and sequence. Do not run the operation again.',
  offline: 'Keep the unsent change on its copy and rebase after reconnect.',
  permission: 'Check write access at the room. Keep rejected edits off other copies.',
  undo: 'Only reverse local history entries and spare intervening peer writes.',
  recovery: 'Inspect the affected files and the overwritten values before restoring a local change.',
};
const service: Delivery = {
  retry: 'Read the authoritative result before attempting another mutation.',
  offline: 'Require a connection for a Hub decision. Do not queue the command as a file edit.',
  permission: 'Recheck access to the current space and resource on the Hub.',
  undo: 'Local editing history does not roll back a Hub decision.',
  recovery: 'Refresh from the Hub and report failure to the person before retrying.',
};
export const contracts = {
  document: {
    ...room,
    keep: 'Independent files, keys and distinct item ids.',
    overwrite: 'Room order decides competing writes to the same scalar or opaque file.',
    journey: 'cloud-projects',
    model: 'formal/sync/Room',
    monkey: 'live-sync-order',
  },
  structure: {
    ...room,
    keep: 'Unrelated element ids and independent attributes on surviving elements.',
    overwrite: 'An intentional deletion wins over a stale edit. Never attach the edit to an unrelated replacement.',
    journey: 'surfaces',
    model: 'formal/tsx/Tsx',
    monkey: 'tsx-sync-monkey',
  },
  refactor: {
    ...room,
    keep: 'An independent attribute edit on a surviving, explicitly relocated subtree.',
    overwrite: 'Never redirect edits on the basis of matching content or a reused id alone.',
    journey: 'surfaces',
    model: 'formal/tsx/Refactor',
    monkey: 'tsx-refactor-sync',
  },
  keyframes: {
    ...room,
    keep: 'Other properties and independent recording intervals with a proven common base.',
    overwrite: 'Competing writes to one range use room order when the curve cannot be merged safely.',
    journey: 'performance-keys',
    model: 'formal/keys/Ranges',
    monkey: 'collaboration-keyframes',
  },
  reversal: {
    ...room,
    keep: 'Independent peer values during undo, redo and recovery of an interrupted desktop batch.',
    overwrite: 'Reverse a local change only where its expected value and the room history still allow it.',
    recovery: 'Reopen the same project on the original device and inspect skipped changes before editing.',
    journey: 'branch-review',
    model: 'formal/sync/MultiFile',
    monkey: 'collaboration-batch',
  },
  history: {
    ...room,
    keep: 'Newer peer values even when a peer restored the same bytes.',
    overwrite: 'Skip a stale inverse. Apply independent fields in the same batch.',
    recovery: 'Check the skipped changes against history before making a new explicit edit.',
    journey: 'branch-review',
    model: 'formal/sync/Reversal',
    monkey: 'collaboration-schedule',
  },
  branches: {
    ...room,
    keep: 'Immutable branch records, objects and pinned revision order.',
    overwrite: 'A later edit creates a new version. Only an explicit adoption changes the main composition.',
    recovery: 'Recover missing objects or show the broken reference. Never substitute the latest version.',
    journey: 'version-grid',
    model: 'formal/sync/BranchPins',
    monkey: 'collaboration-branches',
  },
  feedback: {
    ...room,
    keep: 'Distinct reply ids, independent tags and read marks per reader.',
    overwrite: 'Conflicting edits to a status use room order. An unselected option is not a negative judgement.',
    journey: 'feedback',
    model: 'formal/sync/Collections',
    monkey: 'collaboration-schedule',
  },
  translation: {
    ...room,
    keep: 'Different source strings even on first creation.',
    overwrite: 'The last translation of the same key wins.',
    journey: 'cloud-projects',
    model: 'formal/sync/Collections',
    monkey: 'collaboration-schedule',
  },
  media: {
    ...room,
    keep: 'Referenced bytes, independent paths and reservations in other projects.',
    overwrite: 'The reference at one path may change. Never replace bytes behind a content hash.',
    recovery: 'Show pending media. Retry missing chunks after freeing space and verify hashes.',
    journey: 'media-packages',
    model: 'formal/media/MediaProjects',
    monkey: 'collaboration-media',
  },
  chat: {
    ...room,
    keep: 'Distinct requests, turns and their chat identity.',
    overwrite: 'A late reply must not restart a cancelled turn.',
    retry: 'Use the same request id. Check prior tool results before reissuing work after a crash.',
    offline: 'Keep chat edits on their copy. Verify the home device before handing a request back.',
    undo: 'An edit may be reversed locally. That does not cancel the running agent.',
    recovery: 'Inspect the conversation and its commits before resuming interrupted work.',
    journey: 'agent-conversation',
    model: 'formal/agent/Handoff',
    monkey: 'live-agent-monkey',
  },
  save: {
    ...service,
    keep: 'The last published snapshot and supported project format during a failed upload.',
    overwrite: 'Only an authorized compatible save can publish a new snapshot.',
    offline: 'A local snapshot can remain local. Recheck the published base on reconnection.',
    recovery: 'Compare snapshots and download into a fresh directory before resolving an outdated base.',
    journey: 'cloud-projects',
    model: 'formal/sync/Save',
    monkey: 'monkey-cloud',
  },
  lifecycle: {
    ...service,
    keep: 'Current ownership and unrelated projects.',
    overwrite: 'Moving changes the owning space. A stale writer cannot recreate a deleted project.',
    recovery: 'Keep unsent work locally. Check the current owner before saving a separate copy.',
    journey: 'cloud-projects',
    model: 'formal/move/Transfer',
    monkey: 'collaboration-move',
  },
  sharing: {
    ...service,
    keep: 'Existing private copies and unrelated links.',
    overwrite: 'Revocation or rotation invalidates the prior link.',
    journey: 'cloud-projects',
    model: 'formal/share/Share',
    monkey: 'collaboration-move',
  },
  membership: {
    ...service,
    keep: 'The owner and other active memberships.',
    overwrite: 'The current role supersedes previously granted rights.',
    recovery: 'Check the membership again. A new invitation must pass a fresh access check.',
    journey: 'organizations',
    model: 'formal/access/InFlight',
    monkey: 'room-inflight',
  },
  reconnect: {
    ...room,
    keep: 'The current copy identity, unacknowledged batch and independent edits.',
    overwrite: 'The room replaces the agreed state. Restoring local content requires an explicit decision.',
    journey: 'cloud-projects',
    model: 'formal/sync/Room',
    monkey: 'live-sync-order',
  },
  session: {
    ...room,
    keep: 'Unsent changes on the original copy and credentials for one account at a time.',
    overwrite: 'A change of identity pauses editing. Do not send local changes as a different user.',
    recovery: 'Restore the original account or access and retry storage writes after freeing space.',
    journey: 'cloud-projects',
    model: 'formal/opfs/TabRecovery',
    monkey: 'live-read',
  },
  participants: {
    ...service,
    keep: 'Current participants scoped to this project.',
    overwrite: 'The latest observation supersedes an older one for the same participant.',
    offline: 'Indicate local visibility only when disconnected. Do not replay stale presence.',
    recovery: 'Refresh the participant list after joining again.',
    journey: 'agent-conversation',
    model: 'formal/presence/Remote',
    monkey: 'collaboration-agent',
  },
} satisfies Record<string, Contract>;

// Each space-separated name is a deliberate decision, never inferred from a tool filter.
// "person" includes the harness's private actions (account, approval and session management).
// "external" is available to the person's MCP client but not to a model inside a chat.
type Access = Partial<Record<Surface, string>>;
export const reviewed = {
  document: {
    person: 'rename_project project_settings set_cover e2ee_project',
    both: [
      'link_codebase unlink_codebase put_token delete_token import_tokens add_code convert_project put_tool_panel',
      'remove_tool_panel put_asset delete_asset save_preset accept_rule delete_lint_rule folder make_folder move_to_folder',
      'rename_folder remove_folder tag remove rename mark_example remove_example guard_example promote_example describe',
      'add_site delete_site delete_document',
    ].join(' '),
    external: 'ci',
  },
  save: {
    both: 'cloud_pull snapshot cloud_save cloud_sync cloud_open',
  },
  media: {
    both: [
      'import_package hub_import import_item update_original set_media_info link_reference',
      'move_media fetch_media relink_reference relink_media refetch_media import_file delete_reference',
    ].join(' '),
    external: 'add_font',
    person: 'clip_height clean interpret_media',
  },
  // an agent edits the composition's file (issue #1856): the element-by-element edits are the person's, in the Studio
  refactor: { both: 'convert_text', person: 'edit_tsx move_element' },
  structure: {
    both: [
      'separate_compositions put_composition new_composition set_format set_label nest_composition nest_elements',
      'add_adjustment add_sound add_camera add_null link_value set_parent move_camera look_at set_speed freeze_frame trim_elements move_elements delete_elements',
      'split_element set_layers set_track add_track move_track delete_track group_elements ungroup_elements set_group',
      'paste_elements slip_elements separate_audio add_elements transform_elements delete_composition',
      'apply_preset apply_tool_console apply_tool_gesture bake_control use_template',
      'place_nodes cut',
    ].join(' '),
    person: 'edit_elements set_props write_tsx_nodes set_tsx_attr set_tsx_attrs close_gaps',
  },
  keyframes: {
    person: 'set_param set_keyframe',
    both: 'move_keyframes paste_keyframes delete_keyframes ease_keyframes apply_take',
  },
  history: {
    person: 'edit_change review_change',
    both: 'restore revert',
  },
  reversal: {
    both: 'undo redo',
  },
  branches: {
    person: 'adopt_branch',
    both: 'fork_branch set_branch_attr read_branch',
  },
  translation: {
    person: 'put_strings',
  },
  feedback: {
    both: 'inbox mark_read add_note resolve_note note reply_note',
    external: 'wait_feedback',
    person: 'hand_feedback set_note_status tag_note seen_rebuilt judge_feedback review_note',
  },
  chat: {
    person: 'new_chat chat_send withdraw_message answer_agent rename_chat delete_chat stop_chat',
    external: 'create_assignment send_to_assignment resolve_assignment',
  },
  lifecycle: {
    person: 'cloud_move',
    both: 'cloud_delete',
  },
  reconnect: {
    person: 'live_sync live_sync_reconnect live_sync_restore live_sync_seen',
  },
  session: {
    person: 'set_cloud_sync',
  },
  sharing: {
    person: 'cloud_share cloud_unshare cloud_share_reset share_open copy_shared hub_org_share_policy',
  },
  membership: {
    person: [
      'hub_org_create hub_org_checkout hub_org_cancel hub_org_rename hub_org_delete hub_org_invite hub_org_revoke',
      'hub_org_role hub_org_remove hub_org_leave',
    ].join(' '),
  },
  participants: {
    both: 'presence',
    person: 'presence_set',
  },
} satisfies Record<keyof typeof contracts, Access>;

// Pre-existing operations outside the shared-write workflows. A new feature belongs in reviewed above.
// The access checks also cover this finite list. It cannot exempt a project writer.
export const prior = {
  both: [
    'cloud_render cloud_render_delete hub_request_public hub_creator hub_review hub_trust hub_plan doctor pack_folder',
    'pack_layer pack_component pack_project_package pack_media pin render export_html create_proxy export_item downloads link',
    'proxy_settings show_in_studio cloud_sync_status cloud_projects cloud_renders cloud_render_link hub_users',
    'market_preview hub_search hub_hot_tags hub_items hub_info hub_outdated curve_presets list_branches history diff',
    'changes lookup show list_feedback_tags list_notes features list_features cases distill check_lint_rule recall_feedback',
    'trail list_examples get_example check_examples media_credits list_references list_media find_media source_uses media_state',
    'missing_references missing_media list_codebases list_sites read_document reference_frame list_assets get_asset',
    'list_compositions get_composition list_tokens layer_dependencies folder_bundle package_tags list_packages taste',
    'list_styles list_motion used_in element_params read_item timeline search read_tsx list_presets performance_keys',
    'find_silence',
    'control_bake_target tool_console_target tool_panel tool_gesture_target browse list_templates get_template camera_rig',
    'lint motion elements_at still export_frame look profile sheet preview compare',
  ].join(' '),
  person: [
    'open_pack hub_publish hub_yank hub_checkout hub_cancel_plan hub_test_checkout hub_test_change hub_test_cancel',
    'share_feedback beta_redeem beta_apply beta_invites beta_sign_out save_curve_preset delete_curve_preset track',
    'duplicate_project export_logs export_feedback set_orchestration e2ee_setup e2ee_unlock set_provider add_model',
    'remove_model remove_provider set_memory record_activity set_analytics set_feedback_text set_price index_folder reveal',
    'move_project forget_project delete_project project_cover live_sync_status e2ee_status hub_orgs hub_org',
    'cloud_share_info hub_sign_in hub_sign_in_check hub_sign_out hub_me hub_profile hub_billing_portal hub_test_portal',
    'hub_mine hub_favorites hub_favorite hub_unfavorite hub_update hub_cover hub_unlist hub_relist hub_delete list_models',
    'list_agent_models beta beta_tags beta_related_tags list_chats get_chat orchestration undo_state feedback_state',
    'read_picture list_strings list_engines list_providers memory usage activity analytics list_prices indexed_folders',
  ].join(' '),
  external: [
    'new_project cut_still proxy_demand jobs cancel export_project pack_project open_project chat_context',
    'wait_assignments list_assignments read_assignment pending_changes upload_part info list_fonts timeline_rows',
    'list_skills logs list_projects working_projects prompt_preview',
  ].join(' '),
} satisfies Access;
