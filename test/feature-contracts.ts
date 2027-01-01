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
  cache: {
    keep: 'Checking local frames preserves the project, history and disk eviction order.',
    overwrite: 'Only a current sample can replace coverage for this window and composition.',
    retry: 'Check the latest visible names again after a timeout or a missed write.',
    offline: 'Read local disk files even when the room is disconnected.',
    permission: 'The Studio asks about frame names in the current project cache only.',
    undo: 'The query creates no history entry.',
    recovery: 'Clear unverified spans and sample again. Close the watcher on project change.',
    journey: 'timeline-cache',
    model: 'formal/cache-strip/CacheStrip',
    monkey: 'timeline-cache',
  },
  'disk caches': {
    keep: 'Media, compositions, history and exports, and any cached file used in the last five minutes.',
    overwrite: 'One process sweeps or empties at a time. A file is looked at again just before it goes.',
    retry: 'Empty again: what already went is not there, and nothing else is touched.',
    offline: "The caches are this computer's. Nothing waits for the room or the Hub.",
    permission: 'The person asks in Settings and confirms. Agents are not offered it.',
    undo: 'No history entry. What went is made again when it is needed.',
    recovery: 'Open the project again. A preview or an export draws what is missing.',
    journey: 'disk-caches',
    model: 'formal/frame-supply/DiskTotal',
    monkey: 'cache-sweep',
  },
  exports: {
    keep: 'The parts of a film already made, and the composition as it was when the export began.',
    overwrite: 'One process works on an export at a time. A finished film replaces the file of its name.',
    retry: 'Render the same again: only the frames no part has are drawn.',
    offline: 'The parts are on this computer, beside the film. Nothing waits for the room or the Hub.',
    permission: 'Who may render may go on with an export or remove it.',
    undo: 'No history entry. A removed export is made again from its beginning.',
    recovery: 'Refused with why when what it was made of changed: finish it as it was, or start over.',
    journey: 'unfinished-exports',
    model: 'formal/export/Resume',
    monkey: 'export-run',
  },
  document: {
    ...room,
    keep: 'Independent files, keys and distinct item ids.',
    overwrite: 'Room order decides competing writes to the same scalar or opaque file.',
    journey: 'cloud-projects',
    model: 'formal/sync/Room',
    monkey: 'live-sync-order',
  },
  layers: {
    ...room,
    keep: 'Layer order, the motion on each side of a split and the source version selected for paste.',
    overwrite: 'Delete only the picked layers. A later edit to the source leaves the clipboard snapshot intact.',
    journey: 'keyframe-curves',
    model: 'formal/layer-edits/LayerEdits',
    monkey: 'layer-edits-monkey',
  },
  structure: {
    ...room,
    keep: 'Unrelated element ids and independent attributes on surviving elements.',
    overwrite: 'An intentional deletion wins over a stale edit. Never attach the edit to an unrelated replacement.',
    journey: 'surfaces',
    model: 'formal/tsx/Tsx',
    monkey: 'tsx-sync-monkey',
  },
  frame: {
    ...room,
    keep: 'The composition, the moment and the camera its own drag read, and a field open on the frame until it closes.',
    overwrite: 'One gesture has the frame. A late answer or a write coming back never replaces a newer gesture. A stale transform base is refused.',
    undo: 'One gesture is one change. Escape, the responder taken away or a read-only copy let go without writing.',
    recovery: 'Another tab writes what was drawn into the composition it began on. Undo takes it back.',
    journey: 'depth-space',
    model: 'formal/frame-gesture/FrameGesture',
    monkey: 'frame-gesture',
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
    retry: 'Use the same request id as the message id. A lease lost after a tool ran or a change landed leaves the outcome unknown until a person confirms it.',
    offline: 'Keep chat edits on their copy. Hand back only an untaken request; a taken one finishes on its home or becomes unknown.',
    permission: 'Recheck the asker membership and edit seat, the home seat and the lease before the run and each tool. Fence results under a lease that ended.',
    undo: 'An edit may be reversed locally. That does not cancel the running agent.',
    recovery: 'Inspect the conversation and the commits under the lease, then confirm it (chat_send confirm) or give it up (stop_chat).',
    journey: 'agent-conversation',
    model: 'formal/agent/Takeover',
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
  // kept on this computer and never synced: the copies are the processes and windows of one computer
  consent: {
    keep: 'What the person accepted for other projects and other extensions. An update keeps what they accepted while it asks for the same.',
    overwrite: 'Taking access away wins over a call already made, up to the check under the project lock just before its write.',
    retry: 'Enabling, disabling and installing again answer the same state. A refused call is not run again.',
    offline: 'Works the same: nothing here is asked of the Hub or sent to it.',
    permission: 'Read again on each call, under the lock before a write and before a read is answered. Disabling answers once no write can land.',
    undo: 'Disabling does not undo edits already made. Each keeps its own undo.',
    recovery: 'Enable it again after reading what it asks for. extensions says why one is off, waiting or incompatible.',
    journey: 'extensions',
    model: 'formal/extension/Grant',
    monkey: 'extension-access',
  },
} satisfies Record<string, Contract>;

// Each space-separated name is a deliberate decision, never inferred from a tool filter.
// "person" includes the harness's private actions (account, approval and session management).
// "external" is available to the person's MCP client but not to a model inside a chat.
type Access = Partial<Record<Surface, string>>;
export const reviewed = {
  cache: { person: 'cached_frames' },
  'disk caches': { person: 'caches empty_caches' },
  document: {
    person: [
      'link_codebase put_token import_tokens put_tool_panel remove_tool_panel accept_rule rename mark_example',
      'guard_example ci layer_dependencies pack_layer pack_preset rename_project project_settings page_domains page_domains_seen',
      'set_cover e2ee_project unlink_codebase delete_token add_code convert_project',
      'delete_lint_rule folder make_folder move_to_folder rename_folder remove_folder tag remove remove_example',
      'delete_document',
    ].join(' '),
    both: 'save_preset describe transcribe transcript',
  },
  save: {
    person: 'cloud_pull snapshot cloud_save cloud_sync cloud_open',
  },
  media: {
    person: [
      'hub_import import_item update_original set_media_info link_reference relink_reference refetch_media',
      'export_captions clip_height clip_stills clean interpret_media colour_hint import_package move_media delete_reference set_project_colour reset_project_colour set_delivery_view',
    ].join(' '),
    both: 'fetch_media relink_media import_file',
    // a film an outside agent writes names fonts installed here, whose files are outside what it may read
    external: 'add_font',
  },
  // a gesture on the preview's frame writes one of these when the hand lets go (#1801); an agent moves the camera too
  exports: { external: 'unfinished_exports' },
  frame: { both: 'move_camera', person: 'transform_elements' },
  // an agent edits the composition's file (issue #1856): the element-by-element edits are the person's, in the Studio
  refactor: { both: 'convert_text', person: 'convert_path edit_tsx move_element' },
  layers: { both: 'split_element', person: 'delete_elements paste_elements' },
  structure: {
    both: 'nest_elements look_at slip_elements separate_audio bake_control cut add_captions',
    person: [
      'edit_elements apply_look set_props write_tsx_nodes set_tsx_attr set_tsx_attrs close_gaps insert_gap',
      'put_composition new_composition set_format set_label add_adjustment add_sound add_camera add_null',
      'link_value set_parent set_speed freeze_frame trim_elements move_elements set_layers',
      'set_track add_track move_track delete_track group_elements ungroup_elements set_group',
      'add_elements delete_composition apply_preset apply_tool_console',
      'apply_tool_gesture place_nodes bake_expression expression_bake_target',
      'normalize_loudness measure_loudness add_sound_effect add_voice_preset list_sound_effects duck_music',
    ].join(' '),
  },
  keyframes: {
    person: 'set_param set_keyframe move_keyframes paste_keyframes delete_keyframes ease_keyframes apply_take',
  },
  history: {
    person: 'edit_change review_change restore revert restore_whole',
  },
  reversal: {
    person: 'undo redo',
  },
  branches: { person: 'fork_branch set_branch_attr read_branch adopt_branch' },
  translation: {
    person: 'put_strings',
  },
  feedback: {
    external: 'inbox wait_feedback',
    both: 'note',
    person: [
      'hand_feedback edit_held_note set_note_status tag_note seen_rebuilt judge_feedback review_note mark_read add_note',
      'resolve_note reply_note',
    ].join(' '),
  },
  chat: {
    person: [
      'create_assignment send_to_assignment resolve_assignment new_chat chat_send withdraw_message answer_agent',
      'rename_chat delete_chat stop_chat',
    ].join(' '),
  },
  lifecycle: {
    person: 'cloud_move cloud_delete',
  },
  reconnect: {
    person: 'live_sync live_sync_reconnect live_sync_restore live_sync_seen',
    // what reached the room, redacted, so an agent never says synced while a change waits or is unconfirmed (#2051)
    both: 'sync_state',
  },
  session: {
    person: 'set_cloud_sync',
  },
  sharing: {
    person: 'cloud_share cloud_unshare cloud_share_reset share_open copy_shared hub_org_share_policy',
  },
  membership: {
    person: [
      'hub_org_create hub_org_checkout hub_org_cancel hub_org_rename hub_org_delete hub_org_invite',
      'hub_org_revoke hub_org_role hub_org_remove hub_org_leave hub_org_ending',
    ].join(' '),
  },
  participants: { person: 'presence presence_set' },
  consent: { person: 'extensions install_extension enable_extension disable_extension uninstall_extension open_panel panel_event close_panel' },
} satisfies Record<keyof typeof contracts, Access>;

// Pre-existing operations outside the shared-write workflows. A new feature belongs in reviewed above.
// The access checks also cover this finite list. It cannot exempt a project writer.
export const prior = {
  person: [
    'export_sound export_item downloads curve_presets list_branches lookup',
    'list_feedback_tags cases media_credits source_uses missing_media taste',
    'tool_panel compare cut_still proxy_demand waveform export_project pack_project open_project',
    'chat_context wait_assignments list_assignments read_assignment pending_changes upload_part',
    'timeline_rows list_skills logs working_projects prompt_preview open_pack hub_publish hub_yank',
    'hub_checkout hub_cancel_plan hub_test_checkout hub_test_change hub_test_cancel share_feedback',
    'beta_redeem beta_apply beta_invites beta_sign_out save_curve_preset delete_curve_preset track',
    'duplicate_project export_logs export_feedback set_orchestration e2ee_setup e2ee_unlock set_provider',
    'add_model remove_model remove_provider set_memory set_video_memory record_activity set_analytics set_feedback_text',
    'set_price index_folder reveal move_project forget_project delete_project project_cover live_sync_status',
    'e2ee_status hub_orgs hub_org cloud_share_info hub_sign_in hub_sign_in_check hub_sign_out hub_me',
    'hub_profile hub_billing_portal hub_test_portal hub_mine hub_favorites hub_favorite hub_unfavorite',
    'hub_update hub_cover hub_unlist hub_relist hub_delete list_models list_agent_models beta beta_tags',
    'beta_related_tags list_chats get_chat orchestration undo_state feedback_state read_picture list_strings',
    'list_engines list_providers memory usage activity analytics list_prices indexed_folders cloud_render',
    'cloud_render_delete hub_request_public hub_creator hub_review hub_trust hub_plan hub_org_give hub_payments doctor pack_folder',
    'pack_component pack_project_package pack_media create_proxy proxy_settings cloud_sync_status',
    'cloud_projects cloud_renders cloud_render_link hub_users hub_search hub_hot_tags hub_items hub_info',
    'hub_outdated diff changes show list_notes recall_feedback list_examples get_example',
    'check_examples list_references list_media find_media missing_references list_codebases',
    'reference_frame list_compositions get_composition list_tokens folder_bundle',
    'package_tags list_packages list_styles list_motion used_in read_item read_tsx list_presets',
    'performance_keys tool_console_target tool_gesture_target browse elements_at',
    'still sheet preview inspect_colour_config convert_colour project_colour colour_views set_monitor_view media_look',
  ].join(' '),
  both: [
    'render link history trail media_state read_document element_params timeline search find_silence',
    'control_bake_target camera_rig lint export_frame look show_in_studio studio_map',
  ].join(' '),
  external: 'new_project open_sample jobs cancel info list_projects list_fonts',
} satisfies Access;
