# Backlog — Leagues Roundup (n8n_implementation)

This file is the source of truth for **which use cases exist**. Each use case has one card on the Trello board
**"03 — LRI"**, named `[LRI-NNN] Title`. Card ids follow the BRD/SAD numbering; branches are `lri-NNN-short-slug` and
commits start with `[LRI-NNN]`.

Status values match the board lists: Backlog, Ready, Needs action, Blocked, In progress, Dev completed, Review, Done.
A use case is **Blocked** when it waits on an owner decision or on another use case that is not done; the open
questions (BRD `Q-nn`, SAD `Q-Ann`) are listed with each entry and must not be decided by engineering.

Source documents: [BRD](BRD.md) (requirements FR/NFR/BR, KPIs, open questions Q-01..Q-19) and [SAD](SAD.md)
(architecture, technical debt TD-01..TD-18, open questions Q-A01..Q-A12).

## Index

| ID | Title | Status |
|---|---|---|
| LRI-001 | [Make main the source of truth: merge the work branch and refresh exports and docs](#lri-001) | Blocked |
| LRI-002 | [Review and resolve pending n8n drafts on live workflows](#lri-002) | Blocked |
| LRI-003 | [Continuous integration for tests and workflow exports](#lri-003) | Backlog |
| LRI-004 | [Alert the owner when workflows fail](#lri-004) | Backlog |
| LRI-005 | [Scheduled pipeline health check and logging coverage](#lri-005) | Backlog |
| LRI-006 | [Data Table backup, restore and access audit](#lri-006) | Backlog |
| LRI-007 | [Emergency stop: publishing kill switches as settings rows](#lri-007) | Backlog |
| LRI-008 | [Revalidate lineups and statistics after a reschedule (T04)](#lri-008) | Backlog |
| LRI-009 | [Look up content by content_id in WF-16](#lri-009) | Backlog |
| LRI-010 | [Data integrity audit: queue/publication consistency and duplicate detection (T14)](#lri-010) | Backlog |
| LRI-011 | [Handle results missed after the 8-hour catch-up window](#lri-011) | Backlog |
| LRI-012 | [Never publish placeholder venue, city or date values](#lri-012) | Backlog |
| LRI-013 | [Harden workflow settings: timeouts, caller policy, error workflow, execution data](#lri-013) | Backlog |
| LRI-014 | [Secure dashboard access (key out of the URL)](#lri-014) | Backlog |
| LRI-015 | [API-Football usage budget tracking and report](#lri-015) | Backlog |
| LRI-016 | [Publishing SLA report: latency, coverage, misses and failures](#lri-016) | Backlog |
| LRI-017 | [V2-R1 renderer workflow, media store and shadow run](#lri-017) | Backlog |
| LRI-018 | [V2-M1 authorised media delivery webhook](#lri-018) | Backlog |
| LRI-019 | [Upcoming fixtures story format](#lri-019) | Blocked |
| LRI-020 | [V2 planners and queue chain: shadow validation against V1](#lri-020) | Blocked |
| LRI-021 | [Non-production environment: staging n8n and test Instagram account](#lri-021) | Blocked |
| LRI-022 | [V1 → V2 cutover plan and G3 go-live gate](#lri-022) | Blocked |
| LRI-023 | [Audience analytics from Instagram Insights](#lri-023) | Backlog |
| LRI-024 | [Licensing, platform policy and hosting compliance review](#lri-024) | Blocked |
| LRI-025 | [Approval policy for live posts (auto vs human review)](#lri-025) | Backlog |

## Use cases

<a id="lri-001"></a>

### LRI-001 — Make main the source of truth: merge the work branch and refresh exports and docs

- **Status:** Blocked

#### Business outcome
The repository describes what is running in production, so every later change, review and rollback starts from `main`. Losing the unmerged branch can no longer lose the source of truth.

#### Acceptance criteria
- A PR from `claude/vigilant-maxwell-i0q276` into `main` is opened, reviewed and merged with owner approval (the agent does not merge).
- After merge, a fresh export (`scripts/n8n_export.py`) is committed so `activeVersion` blocks match what is live; `workflows/INDEX.md` lists all workflows including WF-C22 and WF-C23.
- Stale status headers are corrected: fixture-rescheduling tracker "0/15", ADR-02 "proposed" (deployed; step 4 still open, see LRI-010), V2-R1 plan checkboxes for Tasks 1-6.
- `main` is protected against direct pushes; the duplicate `master` branch and the subsumed `fix/fixture-rescheduling-end-to-end` branch are deleted only after owner agreement.
- `docs/BRD.md` and `docs/SAD.md` are on `main`.

#### BRD / SAD refs
BRD: R-01, R-08, D-07, A-06, section 18, FR-105 (implemented tooling). SAD: §1.4, TD-01, TD-03, TD-17, top recommendation (1).

#### Dependencies
None. Most other cards assume this is done first.

#### Open questions
- Owner agreement to delete `master` and the fix branch.
- Who is the reviewer/approver of the PR (BRD Q-01).

<a id="lri-002"></a>

### LRI-002 — Review and resolve pending n8n drafts on live workflows

- **Status:** Blocked

#### Business outcome
The next publish of a live workflow ships only the change that was intended, never a forgotten or foreign draft.

#### Acceptance criteria
- A fresh export lists every active workflow whose saved draft differs from its published version (docs name WF-02, WF-14, WF-19, WF-20, WF-21, WF-25, WF-36, WF-C01; export shows 19 of 46).
- For each, the diff is summarised and the owner decides publish or discard; the decision, published version id and rollback version id are recorded in `docs/`.
- Description-only differences are cleared without behaviour change.
- WF-36's draft from another author is not published without explicit owner approval.

#### BRD / SAD refs
BRD: R-09, Q-11, BR-019, section 18. SAD: §1.4, TD-16, §8.5 "Unreviewed n8n drafts shipping".

#### Dependencies
LRI-001 (fresh export on `main`).

#### Open questions
- BRD Q-11: publish or discard WF-36's draft and the other pending drafts?

<a id="lri-003"></a>

### LRI-003 — Continuous integration for tests and workflow exports

- **Status:** Backlog

#### Business outcome
Regressions in publishing logic are caught automatically on every change instead of by hand or by followers.

#### Acceptance criteria
- A CI job runs on every PR: all `tests/*.test.js` with Node 22 and `python3 -m unittest tests/test_n8n_publish.py`; any failure fails the check.
- A lint step checks that every `workflows/*.json` parses and that `workflows/INDEX.md` matches the files present.
- Identity tests (stored Code-node bodies byte-identical to `src/`) run in CI.
- No secrets are needed or stored by the job.
- README documents how to run the same checks locally.

#### BRD / SAD refs
BRD: NFR-014, NFR-015, NFR-016, R-03. SAD: §9 "Recommended CI", TD-03 (INDEX generation), TD-04, top recommendation (3).

#### Dependencies
LRI-001 (tests and workflows must be on `main`).

#### Open questions
- None blocking. Branch protection rules on `main` need the repository owner.

<a id="lri-004"></a>

### LRI-004 — Alert the owner when workflows fail

- **Status:** Backlog

#### Business outcome
Failures (publishing errors, stuck queues, ingestion outages, approaching quotas) reach a human within minutes, instead of being noticed only when the feed goes quiet.

#### Acceptance criteria
- One notification workflow (replacing or reviving archived WF-C05 "Delivery Not Configured") delivers alerts to a configurable channel; the channel and recipient are settings, not hard-coded.
- WF-C02 (global error handler) calls it for workflow failures, with de-duplication/rate limiting so one outage does not flood the channel.
- Alerts also fire for: queue rows stuck in UNKNOWN or needs_review beyond a configurable age, Instagram quota near `IG_DAILY_CAP`, API-Football usage near plan.
- Until a channel is decided, the workflow ships in DRY_RUN (logs what it would send) with a clear placeholder.
- Tests cover the alert decision logic in `src/`.

#### BRD / SAD refs
BRD: FR-102, FR-103, NFR-009, R-03, Q-06. SAD: §10 Observability, TD-05, Q-A05, top recommendation (2).

#### Dependencies
LRI-001. Feeds LRI-005 and LRI-015.

#### Open questions
- BRD Q-06 / SAD Q-A05: which alert channel (email, chat, other) and who is on call?

<a id="lri-005"></a>

### LRI-005 — Scheduled pipeline health check and logging coverage

- **Status:** Backlog

#### Business outcome
The owner can tell at any time whether ingestion and publishing are healthy, and incidents can be investigated the next day.

#### Acceptance criteria
- `scripts/live_data_health.py` checks (data freshness, last successful run per scheduled workflow) run on a schedule inside n8n or CI and report through LRI-004.
- Completion logging for the 5-minute workflows is switchable via a `16_settings` row (default per owner decision on Q-10), so the ~1,000 extra sub-executions/day are opt-in.
- Pipeline availability (share of scheduled runs succeeding) is computed daily and stored for KPI-10.
- An execution-data retention policy is documented (how long, which workflows) so investigations are possible beyond ~10 h.
- An incident runbook (restore, token expiry, n8n outage) is added to `docs/`.

#### BRD / SAD refs
BRD: FR-101, FR-106, KPI-10, NFR-010, Q-10. SAD: §10, §11 availability, Q-A12.

#### Dependencies
LRI-004 (alert delivery).

#### Open questions
- BRD Q-10: turn on completion logs for 5-minute workflows?
- SAD Q-A12: execution data retention period.
- KPI-10 target is TBD (Q-03).

<a id="lri-006"></a>

### LRI-006 — Data Table backup, restore and access audit

- **Status:** Backlog

#### Business outcome
Accidental or unauthorised deletions (as happened to `06_match_statistics` and blob cache rows) can be recovered, and changes to data can be attributed.

#### Acceptance criteria
- A scheduled backup exports the key Data Tables (fixtures, pipeline chain, settings, publications) to storage outside the n8n database, throttled and run in the quiet hour.
- A documented and rehearsed restore procedure exists; one restore is tested on a non-live table.
- Backup frequency, retention and destination are configurable settings (placeholders until decided).
- n8n accounts and API keys are inventoried; access is reduced to need; audit logging is enabled if the n8n version supports it.
- Backing database type, encryption and n8n version are recorded in `docs/`.

#### BRD / SAD refs
BRD: NFR-008, DR-05, R-04, Q-04, Q-12. SAD: TD-06, TD-18, §8.5 "Unauthorized data deletion", Q-A01, Q-A02, Q-A04, top recommendation (2).

#### Dependencies
LRI-001.

#### Open questions
- BRD Q-12: backup and restore strategy (destination, frequency, retention)?
- SAD Q-A01/Q-A02: n8n version, backing DB, encryption.
- SAD Q-A04: who has n8n accounts and API keys?
- Note: owner decided no archive before retention deletion (2 Dec); confirm backups do not conflict with that.

<a id="lri-007"></a>

### LRI-007 — Emergency stop: publishing kill switches as settings rows

- **Status:** Backlog

#### Business outcome
The owner can stop all live publishing immediately by changing one setting, without editing and publishing a workflow.

#### Acceptance criteria
- `AUTO_PUBLISH_ENABLED` (WF-23) and `LIVE_PUBLISHING_ENABLED` (WF-22) are read from `16_settings` mode rows (newest enabled row wins, BR-017).
- Fail closed: a missing, unreadable or non-LIVE value blocks publishing with zero social requests.
- Behaviour is covered by tests in `src/` with a regression test against the old constant-based code.
- The runbook documents how to stop and resume publishing.
- Owner approves the workflow publish; published and rollback version ids are recorded.

#### BRD / SAD refs
BRD: FR-049, BR-017, BR-019. SAD: §8.3, TD-07, Q-A09, top recommendation (4).

#### Dependencies
LRI-001.

#### Open questions
- SAD Q-A09: confirm the kill switches should move to `16_settings`.

<a id="lri-008"></a>

### LRI-008 — Revalidate lineups and statistics after a reschedule (T04)

- **Status:** Backlog

#### Business outcome
After a fixture is rescheduled, posts never use lineups or statistics captured for the old kickoff.

#### Acceptance criteria
- When WF-05 records a schedule change (`schedule_version` increments), lineups and statistics tied to the previous schedule are marked stale and re-fetched/re-derived for the new kickoff.
- Derived unpublished content built from stale lineups/statistics is withdrawn through WF-C13; in-flight queue rows go to `needs_review` (BR-014).
- No extra API calls beyond the existing gating budget (FR-004, FR-008).
- Regression test reproduces the stale-data case on the old code and passes on the new code.
- Fixture-rescheduling tracker updated.

#### BRD / SAD refs
BRD: FR-065, OBJ-02, BP-04, BR-014, R-11. SAD: TD-14, §16 (FR-065..FR-068), §5.1.

#### Dependencies
LRI-001.

#### Open questions
- None recorded.

<a id="lri-009"></a>

### LRI-009 — Look up content by content_id in WF-16

- **Status:** Backlog

#### Business outcome
The media plan always renders the exact content version that was approved, not whichever row with the same draft key happens to be last.

#### Acceptance criteria
- WF-16 resolves content by `content_id` (and content version) instead of `draft_key` with last-row-wins.
- If the referenced content is missing or not current, the slot fails closed with a logged reason.
- Regression test reproduces the last-row-wins bug with two rows sharing a `draft_key`.
- Stored Code-node body matches `src/` (identity test).

#### BRD / SAD refs
BRD: FR-066, R-11. SAD: TD-14, §16.

#### Dependencies
LRI-001.

#### Open questions
- None recorded.

<a id="lri-010"></a>

### LRI-010 — Data integrity audit: queue/publication consistency and duplicate detection (T14)

- **Status:** Backlog

#### Business outcome
Inconsistencies (duplicate fixtures, queue rows without publications, publications without queue rows) are found automatically across all competitions before they cause wrong or missing posts.

#### Acceptance criteria
- A read-only audit (scheduled, DRY_RUN reporting) checks all competitions for: duplicate rows where uniqueness is by convention (fixtures, queue, publications), queue/publication mismatches, and `fixture_id` type mismatches.
- Findings are written to a report/log and alerted via LRI-004; repairs need owner approval.
- Decision on ADR-02 step 4 (`FIXTURE_INSERT` lease in WF-03) is recorded; if accepted, implemented with tests.
- Plan for normalising `fixture_id` types at write time is documented (migration is a separate approved change).

#### BRD / SAD refs
BRD: FR-067, DR-03, BR-012, R-06. SAD: TD-08, TD-15, §13.1 ADR-02, Q-A08.

#### Dependencies
LRI-001; alerting via LRI-004.

#### Open questions
- SAD Q-A08: accept WF-03 as sole non-overlapping inserter, or add the WF-C14 `FIXTURE_INSERT` lease?

<a id="lri-011"></a>

### LRI-011 — Handle results missed after the 8-hour catch-up window

- **Status:** Backlog

#### Business outcome
A result that could not be posted within the catch-up window (e.g. during an n8n outage) is handled by an explicit, owner-chosen policy instead of being silently dropped.

#### Acceptance criteria
- Results that pass the catch-up limit unpublished are recorded (fixture, competition, reason) and visible on the dashboard/report.
- The retry behaviour (none, later single post, include in day carousel, or other) is a configurable setting; default keeps current behaviour (drop) until the owner decides.
- Any retry respects `IG_DAILY_CAP` and competition priority (BR-004, BR-006).
- Tests in `src/wf26/` cover the window boundary and the chosen policy.

#### BRD / SAD refs
BRD: FR-068, BR-009, KPI-01, KPI-03, R-11, Q-19. SAD: TD-14, §11 availability (8 h catch-up).

#### Dependencies
LRI-001. Blocked on Q-19 for anything beyond recording.

#### Open questions
- BRD Q-19: should a lost result be retried after the 8 h window, and how?

<a id="lri-012"></a>

### LRI-012 — Never publish placeholder venue, city or date values

- **Status:** Backlog

#### Business outcome
Followers never see placeholder text such as "Official Stadium", "Host City" or fixed default dates in a post.

#### Acceptance criteria
- `extractMatchMeta` in `src/wf26/select-slots.js` (and any other placeholder fallback in caption/render paths) fails the slot with a logged reason when required data is missing, instead of substituting a placeholder.
- Optional fields are omitted cleanly from captions and cards rather than filled with defaults.
- Regression test reproduces a post built with placeholders on the old code.
- Failed slots are visible (log/alert) so missing data can be fixed.

#### BRD / SAD refs
BRD: R-14, OBJ-01, OBJ-02, FR-021, FR-023. SAD: §11 Degradation (fail closed), I-06.

#### Dependencies
LRI-001.

#### Open questions
- Which fields are mandatory vs optional on each post type (owner to confirm).

<a id="lri-013"></a>

### LRI-013 — Harden workflow settings: timeouts, caller policy, error workflow, execution data

- **Status:** Backlog

#### Business outcome
No workflow can run away on the single host, fail silently, be called from outside, or fill the database with saved execution payloads.

#### Acceptance criteria
- WF-27, WF-36 and WF-C16 have execution timeouts.
- Every active workflow explicitly sets `callerPolicy` (same-owner unless it is a webhook/schedule entry point with a documented reason) and the WF-C02 error workflow.
- High-frequency workflows save errors only (`saveDataSuccessExecution`), per the documented execution-data policy.
- Archived test webhooks (`lr-v3-font-probe-…`, `lr-v4-render-test-…`) are confirmed deregistered.
- A test/lint in CI asserts these settings on all active workflow exports.

#### BRD / SAD refs
BRD: NFR-001, NFR-013, NFR-021, R-13, Q-18. SAD: TD-10, TD-11, TD-12, §8.1, §8.4, Q-A07, Q-A12.

#### Dependencies
LRI-001, LRI-003 (lint in CI).

#### Open questions
- BRD Q-18: keep or delete the archived Snapchat, TikTok and reels experiments?
- SAD Q-A12: execution data retention.

<a id="lri-014"></a>

### LRI-014 — Secure dashboard access (key out of the URL)

- **Status:** Backlog

#### Business outcome
The operations dashboard stays private: its access key cannot leak through browser history, proxies or logs.

#### Acceptance criteria
- The dashboard authenticates via a header or n8n webhook auth instead of `?k=` in the query string.
- The current key is rotated; the secret stays redacted in exports (BR-022).
- Dashboard remains read-only, Arabic RTL, with today's matches, live scores, pipeline stages and image links (FR-100, RP-01) — checked after the change.
- Any new or changed operator-facing text is available in Arabic (RTL) as today.

#### BRD / SAD refs
BRD: FR-100, FR-010, NFR-012, NFR-018, R-12, INT-05, BR-022. SAD: TD-13, §8.1, §8.5 "Dashboard key leakage", Q-A03.

#### Dependencies
LRI-001.

#### Open questions
- SAD Q-A03: is there a reverse proxy where auth/rate limiting could live?

<a id="lri-015"></a>

### LRI-015 — API-Football usage budget tracking and report

- **Status:** Backlog

#### Business outcome
The owner sees daily API-Football usage against the plan and is warned before the limit, so data never stops because the quota ran out.

#### Acceptance criteria
- Daily calls per endpoint are aggregated from `25_provider_usage` into a report (dashboard section or daily summary).
- A configurable warning threshold (margin is a setting; value TBD by owner) triggers an alert via LRI-004.
- WF-C12 budget behaviour (advisory vs enforcing) is documented; any enforcing mode is fail-safe and switchable.
- Tests cover the aggregation and threshold logic.

#### BRD / SAD refs
BRD: FR-104, FR-009, RP-03, KPI-05, NFR-004, BR-020, C-03. SAD: §7 INT-01, §10 Quotas.

#### Dependencies
LRI-004.

#### Open questions
- KPI-05 / NFR-004: what safety margin under the 7,500/day plan? (Q-03)

<a id="lri-016"></a>

### LRI-016 — Publishing SLA report: latency, coverage, misses and failures

- **Status:** Backlog

#### Business outcome
The owner can see whether the account is meeting its promise (timely previews and results, no stale posts) per competition and over time.

#### Acceptance criteria
- A daily/weekly report computes: result latency (full time to published), preview lead time before first kickoff, coverage of finished fixtures with a result post, withdrawn/stale incidents, publish failures auto-resolved vs manual.
- Computed from `04_fixtures`, `12_publishing_queue`, `13_publications` before retention removes them (or from a retained summary table; any new table is added to BRD §10 / SAD §6 data entities).
- Targets are configurable and shown as TBD until the owner sets them.
- Tests cover the metric calculations.

#### BRD / SAD refs
BRD: RP-05, KPI-01, KPI-02, KPI-03, KPI-04, KPI-07, DR-01, Q-03, Q-13. SAD: §10, Q-A10.

#### Dependencies
LRI-001. Retention of evidence depends on Q-13.

#### Open questions
- BRD Q-03: KPI targets (latency, coverage, stale posts).
- BRD Q-13 / SAD Q-A10: how long must publication evidence be kept (today 7 days)?

<a id="lri-017"></a>

### LRI-017 — V2-R1 renderer workflow, media store and shadow run

- **Status:** Backlog

#### Business outcome
V2 queue rows can be turned into the same branded images as V1, proven safely in shadow mode before any V2 post goes live.

#### Acceptance criteria
- `scripts/build_v2_r1.py` builds the V2-R1 n8n workflow from `src/v2r1/*.js` and the render core (plan Task 7); identity test pins the injected code.
- `V2_media_blobs` and `render_attempts` tables and the queue column exist and are documented in the data model.
- Renderer moves rows `DRAFT → RENDERED` with CAS writes and honours the V2 kill switch (fails closed unless `SHADOW/false`).
- V2 media blob retention per FR-084 (queue row older than 7 d or terminal), switchable DRY_RUN/LIVE.
- Shadow run (plan Task 8) completed with outputs reviewed by the owner; images match V1 look (D-LOOK); throttled, quiet hour.
- All `tests/v2r1-*.test.js` pass.

#### BRD / SAD refs
BRD: FR-125, FR-084, BR-018, NFR-019, D-06, R-10. SAD: §4.3 (V2-R1 planned), §6.4, §13.2 D-V2R1, D-LOOK, TD-09.

#### Dependencies
LRI-001. Required before LRI-018 and LRI-022.

#### Open questions
- Owner approval for the shadow run and the workflow publish.

<a id="lri-018"></a>

### LRI-018 — V2-M1 authorised media delivery webhook

- **Status:** Backlog

#### Business outcome
Instagram can fetch V2-rendered images through a URL that serves only the current, approved asset and leaks nothing else.

#### Acceptance criteria
- An n8n webhook workflow `GET /webhook/leaguesroundup-v2-media/<asset_key>.jpg` built from `src/v2m1/authorize.js` and `validate-key.js`.
- Serves only when the 32-hex key is valid, exactly one blob exists, SHA-256 matches and the queue row is live; otherwise 404 with no detail; `Cache-Control: no-store`; no listing.
- Inactive until the owner approves activation (Q-15).
- `tests/v2m1-delivery.test.js` passes; identity test pins the injected code.

#### BRD / SAD refs
BRD: FR-126, FR-026 (V1 equivalent), BR-021, NFR-012, Q-15. SAD: §7 INT-08, §8.1, Q-A11.

#### Dependencies
LRI-017.

#### Open questions
- BRD Q-15: approve activation of V2-M1.
- SAD Q-A11: should images move off n8n (object store/CDN) for V2?

<a id="lri-019"></a>

### LRI-019 — Upcoming fixtures story format

- **Status:** Blocked

#### Business outcome
Followers get a new 1080×1920 story summarising upcoming fixtures, once the owner approves the design.

#### Acceptance criteria
- The owner approves (or requests changes to) the preview images in `docs/v2-r1/`.
- The story is produced by the V2-R1 renderer for planned rows, gated by `upcoming_story_enabled` (default off).
- Output passes size/dimension checks (NFR-019); `tests/v2r1-upcoming-story.test.js` passes.
- Counts against `IG_DAILY_CAP` / V2 cap 45 and respects competition priority.
- Content is English-only (BR-002) unless Q-17 decides otherwise.

#### BRD / SAD refs
BRD: FR-127, BR-002, BR-004, BR-005, NFR-019, Q-15, Q-17. SAD: §13.2 D-LOOK.

#### Dependencies
LRI-017; going live depends on LRI-022.

#### Open questions
- BRD Q-15: approve the upcoming-story preview.
- BRD Q-17: target markets/languages (Arabic content?).

<a id="lri-020"></a>

### LRI-020 — V2 planners and queue chain: shadow validation against V1

- **Status:** Blocked

#### Business outcome
The V2 planners (upcoming/postponed, results, standings, yesterday reels) and queue chain are shown to plan the same or better posts than V1, without publishing anything.

#### Acceptance criteria
- V2-01, V2-02, V2-03, V2-06, Q0–Q4 and U1 run in SHADOW on live data over an agreed period; `publish_enabled = false` throughout (BR-018).
- A comparison report V2 plan vs V1 actual posts per day (missing, extra, timing differences) is produced.
- Q1 enforces the 45-item cap (BR-005); Q2 claim/dry-run publish, Q3 reaper and Q4 adapter behave correctly on real rows.
- V2-03 is not run without the standings approver's sign-off (FR-122).
- V2-06 quarantines fixtures with inconsistent events (`tests/v2-06.test.js`).

#### BRD / SAD refs
BRD: FR-120, FR-121, FR-122, FR-123, FR-124, BR-005, BR-018, OBJ-06, Q-16. SAD: §4.3, §2.1 (path to V2), §16.

#### Dependencies
LRI-001. Feeds LRI-022.

#### Open questions
- BRD Q-16: does the V2-03 shadow run need re-confirmation by the standings approver?
- BRD Q-01: roles of the V2 standings approver and V2 queue owner relative to the business owner.
- Shadow validation period and pass criteria (owner).

<a id="lri-021"></a>

### LRI-021 — Non-production environment: staging n8n and test Instagram account

- **Status:** Blocked

#### Business outcome
Changes and the V2 cutover can be tried end to end without touching the real account or production data.

#### Acceptance criteria
- A staging n8n (separate instance or isolated project on the same host) with its own Data Tables and credentials is documented and reachable by the sync tooling (`n8n_publish.py` targets selectable by environment).
- A test Instagram account (or a documented alternative) is connected to staging only.
- Runbook describes promoting a workflow version from staging to production with owner approval.
- No production credentials or secrets are copied into staging or git.

#### BRD / SAD refs
BRD: NFR-017, C-02, R-02, Q-05. SAD: §9 Environments, TD-02, Q-A06, top recommendation (5).

#### Dependencies
LRI-001. Strongly recommended before LRI-022.

#### Open questions
- BRD Q-05: stand up staging n8n and/or a test Instagram account? Hosting and cost owner?
- BRD Q-04 / SAD Q-A03: host ownership and reverse proxy.

<a id="lri-022"></a>

### LRI-022 — V1 → V2 cutover plan and G3 go-live gate

- **Status:** Blocked

#### Business outcome
Publishing moves from V1 to V2 without missed, duplicate or stale posts, with a tested way back.

#### Acceptance criteria
- A written cutover plan in `docs/`: sequence, go/no-go criteria for G3, owner sign-off, monitoring during the switch, and rollback to V1.
- Duplicate-post protection across V1 and V2 during the switch (one publisher per fixture/slot at any time; `IG_DAILY_CAP` shared).
- Decision recorded on the shared renderer sub-workflow (approach "ب") at cutover, with identity tests until then.
- Decision recorded on image hosting for V2 (n8n webhook vs object store/CDN).
- G3 is executed only after owner approval; V2 `mode`/`publish_enabled` flipped via settings rows and version ids recorded.

#### BRD / SAD refs
BRD: FR-128, OBJ-06, BR-018, R-10, R-16, D-06, Q-14. SAD: §2.1, TD-09, Q-A06, Q-A11, top recommendation (5).

#### Dependencies
LRI-017, LRI-018, LRI-020; recommended LRI-021, LRI-004, LRI-007.

#### Open questions
- BRD Q-14: approve the cutover and G3; what is the plan?
- SAD Q-A06: G3 go/no-go criteria; staging before cutover?
- SAD Q-A11: move images off n8n?

<a id="lri-023"></a>

### LRI-023 — Audience analytics from Instagram Insights

- **Status:** Backlog

#### Business outcome
The owner can see reach, engagement and follower growth per post and per competition, to decide what content and competitions to prioritise.

#### Acceptance criteria
- The V2 Insights reader (`gXDwFS5JgvxvKrRS`, inactive) is completed and scheduled to write `14_analytics` within API limits.
- An audience report (per post, per competition, per week) is available (dashboard section or periodic summary).
- KPI targets are configurable and shown as TBD until set.
- Analytics retention is defined separately from the 7-day pipeline retention.
- Tests cover the metric mapping.

#### BRD / SAD refs
BRD: FR-129, RP-04, KPI-09, OBJ-05, Q-03, Q-17. SAD: §16 (FR-129), Q-A10.

#### Dependencies
LRI-001.

#### Open questions
- BRD Q-03: business KPIs and targets (reach, engagement, follower growth).
- BRD Q-17: target markets and languages.
- How long analytics must be kept.

<a id="lri-024"></a>

### LRI-024 — Licensing, platform policy and hosting compliance review

- **Status:** Blocked

#### Business outcome
The account publishes football data, crests and league names with confirmed rights and within Instagram policy, so it is not exposed to takedowns or account loss.

#### Acceptance criteria
- API-Football licence terms on redistributing data in social posts are reviewed and the outcome recorded (CPL-01).
- Rights for team/league crests from `media.api-sports.io` are confirmed; `media_rights_confirmed` is set accordingly, and rendering can be switched to no-crest mode if rights are not confirmed (CPL-02).
- League trademark/name usage position is recorded (CPL-04).
- Instagram/Meta automated publishing policy review is recorded (CPL-03); personal-data position confirmed (CPL-05).
- Hosting jurisdiction, VPS contract owner and n8n version are recorded (CPL-06).
- No legal text is written by engineering; outcomes are owner/legal decisions recorded in `docs/`.

#### BRD / SAD refs
BRD: CPL-01..CPL-07, A-07, R-15, Q-04, Q-08, Q-09. SAD: §6.5, Q-A01, Q-A03.

#### Dependencies
None (decision work); engineering follow-ups become separate cards.

#### Open questions
- BRD Q-08: licence, crest rights, trademarks confirmed?
- BRD Q-09: platform policy and personal-data position?
- BRD Q-04: VPS contract owner, jurisdiction, n8n version.

<a id="lri-025"></a>

### LRI-025 — Approval policy for live posts (auto vs human review)

- **Status:** Backlog

#### Business outcome
The owner decides, per post type, whether posts go live automatically or wait for human review, and the system and its documentation say the same thing.

#### Acceptance criteria
- The owner's decision on Q-07 is recorded.
- Approval mode is configurable per post type (upcoming, result single, result carousel, standings story) via settings rows; default keeps current auto-approval (`HOURLY_AUTO_SCHEDULER`) until decided.
- If review is required for a type, posts wait in a reviewable state, approval stays bound to the exact content version (FR-040), and timeliness rules (BR-008, BR-009) are respected or explicitly relaxed.
- The WF-13 description ("All drafts require review") and WF-26 behaviour are made consistent.
- Tests cover the approval gate for each mode.

#### BRD / SAD refs
BRD: FR-040, FR-041, R-07, A-04, Q-07. SAD: §8.3 Human approval, I-05.

#### Dependencies
LRI-001. If review is chosen, review notifications depend on LRI-004.

#### Open questions
- BRD Q-07: keep auto-approval in the live path, or require human review for some post types?

## Notes

- The board also keeps a **Legacy (old plan)** list with 41 `[OLD-LRI-nnn]` cards from the earlier V2 plan
  (including board-level BRD, SAD, HW & SW Structure and BRG docs cards). They are kept for history and are not use cases
  in this backlog; their still-relevant scope is covered by LRI-017..LRI-022.
