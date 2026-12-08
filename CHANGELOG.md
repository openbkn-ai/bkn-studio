# Changelog

## Unreleased

- Add the `KnVersionImpact` extension slot to the publish dialog and the version switch confirmation: an extending build lists what uses the definitions the change updates or deletes. Community provides none, so both dialogs are unchanged and the switch confirmation reads no diff. (bkn-foundry#3028)

- Offer "Fill test data" for every Context Loader operation except the interaction start/finish tools: operations without a hand-built body keep the example or schema body and overwrite network-specific fields (`kn_id`, object type ids, object type and concept group lists, `query`) with values from the current network, and the note names the fields filled. (#450)

- Group archive history by run, filter by Logs or Trace, and page through batches to download archives or retry cleanup. Summarize archive availability and recent runs, show the reported storage status, and compact the capture policy controls.

- Show how many Trace candidates were previously retained and will be re-evaluated, and distinguish verified archives awaiting cleanup in run results. (bkn-foundry#3459)

- Page the oversized Trace interactions kept online, 20 per page, in both the run result and the retained list; state a shared archive limit once above the table; show sizes just over the limit as "just over"; format batch cleanup counts. (bkn-foundry#2948)

- Archive runs in the background: submitting returns at once, Settings shows one line per run state with progress while it runs and refreshes every 3 seconds, and each finished run opens a result with retries and the oversized Trace interactions kept online, also listed from the panel. (bkn-foundry#2947, bkn-foundry#2948)

- Show archive blockers and per-batch progress, distinguish unavailable history from empty history, and refresh task state after unsuccessful archive or cleanup requests. Prevent new same-kind archives while cleanup remains unfinished. (bkn-foundry#2947, bkn-foundry#2948)

- Add knowledge-network versioning to the workspace: a versioned network reads and edits its draft with `If-Match` / `expected_draft_revision` preconditions, a version bar shows the draft state and offers publish, compare and discard, and a Versions page lists versions and events with publish, switch, rollback, copy-to-draft and (Professional edition) deprecate, restore and purge. Metric trial and drill-through follow the version on screen, and the metric-level publish is replaced by save-and-validate on versioned networks. (bkn-foundry#1229)

- Align object-metric relationship paths with the shared `forward`/`backward` graph-query contract while continuing to read persisted legacy directions. (bkn-foundry#2984)

- Complete document candidate review with visible relationship repair blocks and explicit derivation of current-text/file-claim objects from saved, verified fields. Derived candidates remain pending individual review. (bkn-foundry#2840)

- Explain bounded Trace list summary loading in localized, actionable language without exposing internal reason codes or conflating it with execution failure or missing Spans. Keep detail diagnostics separate. (bkn-foundry#2882)

- Refill the current grantor's editable direct permissions when reselecting a metric or other object-grant subject, without copying inherited or independently authored access. (#1171)

- Edit document models in the existing project panels, including grounded examples, event participants and document relation rules; show source reasons and original locations in candidate review. (bkn-foundry#2839)

- Align data-property and logic-property display names with the backend's 128-Unicode-character limit, including visible counts and validation without silent truncation. (#1105)

- Clear the login session when token refresh fails or a refreshed token is rejected, including disabled accounts; ordinary permission denials keep the user signed in.

- Preserve independent Trace HTTP error reasons in shared request handling and local list/detail alerts, retaining shared Error fallback rules and clearing stale errors on retry. (bkn-foundry#2511)

- Trace root-service filters now offer explicitly requested, scoped service candidates while preserving exact manual queries and compatibility with older backends.

- Trace details disclose their bounded Span display window, distinguish estimated totals from loaded counts, and separate display truncation from collection gaps. Authorized users can explicitly browse live pages of up to 100 Spans without appending them to the execution graph. Older backends retain a clear limited-view fallback. (#2158)
