# Business Requirements Document — Leagues Roundup automated football publishing (n8n_implementation)

## 0. Document control

| Field | Value |
|---|---|
| Document | Business Requirements Document (BRD) |
| Project | `n8n_implementation` — "Leagues Roundup" (LR) automated football social-media pipeline on n8n |
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | **Draft** — not reviewed or approved by the business owner |
| Source | Repository analysis (read-only) of `aliabuzahra/n8n_implementation`. The content analysed is on the unmerged branch `origin/claude/vigilant-maxwell-i0q276` (58 commits ahead of `main`); `main` holds only a stub `README.md`. Key claims were spot-checked against `src/`, `workflows/` and `docs/` on that branch. |
| Author | Engineering agent (Claude), on behalf of the repository owner |
| Approver | TBD (see Q-01) |
| Related | `docs/SAD.md` (Solution Architecture Document, v0.1): architecture, components, diagrams, technical debt TD-01..TD-18 and architectural open questions Q-A01..Q-A12. Section 21 of this BRD maps the two documents. |

**Reading note.** All paths in the evidence columns are relative to the root of branch
`origin/claude/vigilant-maxwell-i0q276`, not `main`. Until that branch is merged (see section 18), those files do not
exist on the default branch. Workflow ids (e.g. `qDHcbLEBfMu7UFWA`) are n8n workflow ids; the exported JSON for each is
in `workflows/<name>__<id>.json`.

**Change log**

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-03 | First draft, reverse-engineered from the repository. |

---

## 1. Executive summary

Leagues Roundup is an automated publishing operation that turns live football (soccer) data into branded Instagram
posts and stories with no human in the daily loop. It runs entirely on a single self-hosted **n8n** instance. Every
few minutes it pulls fixtures, scores, events, statistics, lineups and standings from **API-Football**, detects what
changed, builds rule-based insights, writes English captions from **free templates (no AI, no paid generation APIs)**,
renders 1080×1350 feed cards and 1080×1920 story images in pure JavaScript, and publishes them through the
**Instagram Graph API**: a daily upcoming-matches preview per competition, results right after full time (single post
or a day carousel), and standings stories when a matchday completes.

The live system ("V1", 46 active workflows in the export) is in production and posting. The business-relevant engineering work in
November–December 2026 has been about **correctness and cost**: handling rescheduled fixtures and provider
corrections so followers never see stale posts, cutting API usage by about a third with gating, enforcing data
retention (storage down from about 120 MB to 27 MB), and recovering stuck posts automatically. A redesigned "V2"
pipeline (planner, queue, renderer, claimer, adapter) exists in **shadow mode** and is not publishing; its new
renderer and media-delivery logic are coded and tested but not yet wired into n8n.

The main business risks are operational rather than functional: there is **one production environment** with no
staging or test Instagram account, **no CI and no alerting**, data has been deleted by unknown actors, all work sits on
an **unmerged branch**, and live posts are **auto-approved** with no human review. Business KPIs (reach, engagement,
growth) and target markets are not defined anywhere in the repository.

---

## 2. Business context and problem statement

### 2.1 Context

- **Brand:** "Leagues Roundup" — an Instagram account that publishes football previews, results and standings.
  Evidence: webhook paths `leaguesroundup-media`, `leaguesroundup-v2-media`; workflow name prefix "LR".
- **Coverage:** a curated set of competitions with a fixed priority order. The top seven are Premier League (39),
  Roshn Saudi League (307), UEFA Champions League (2), La Liga (140), Serie A (135), Bundesliga (78) and Ligue 1 (61),
  followed by UEFA Europa / Conference League, Super Cup, domestic cups (FA Cup, Copa del Rey, Coppa Italia, DFB Pokal,
  Coupe de France, EFL Cup) and the EFL Championship (`src/wf26/select-slots.js`, `PRIORITY`, `COMP_NAME_EN`).
- **Time zone:** all scheduling and "match day" grouping uses **Asia/Riyadh (KSA, UTC+3)** (64 workflow settings use
  `timezone: Asia/Riyadh`). Storage uses UTC ISO timestamps.
- **Language:** Instagram content is **English only** (draft keys end `_INSTAGRAM_en`, WF-13). The internal operations
  dashboard is **Arabic, right-to-left**.
- **Operating model:** one business owner ("Ali") approves every production change, data repair and design choice.
  Engineering is done largely by Claude agent sessions working through a repo ⇄ n8n sync process (`docs/n8n-sync.md`).

### 2.2 Problem statement

Running a football results account by hand does not scale across many competitions and kickoff times spread over the
day and night. The business needs posts that are **timely** (results within an hour of full time, previews before
kickoff), **correct** (followers must not see stale kickoff times or withdrawn goals), **on-brand** (consistent visual
templates), and **cheap** (free-tier-friendly API use, no paid AI or rendering services), while staying inside the
platform limits of API-Football and Instagram.

Specific problems the repository records as having hurt the business:

1. **Stale posts after rescheduling.** Followers saw upcoming-match posts with old kickoff times, because drafts and
   "already published" checks did not account for schedule revisions
   (`docs/fixture-rescheduling/02-root-cause-analysis.md`).
2. **Corrected events never retired.** Provider corrections (goal minute changed, goal disallowed) left stale "current"
   events, so content could show wrong scorers or double-counted goals; 227 fixtures had duplicated goals before the
   backfill (`docs/v2-status-2026-12-01.md`, "Finding: WF-06 never retires corrected events").
3. **Posts stuck or lost.** Publish attempts could end in an ambiguous state, and carousels could stall without
   containers (`src/reconcile/decide.js`).
4. **Cost and capacity pressure.** Full-table reads caused out-of-memory failures; storage grew unchecked; API calls
   were made even when nothing could have changed (`docs/live-data-sync-review.md`).

---

## 3. Objectives and success metrics

### 3.1 Business objectives

| ID | Objective |
|---|---|
| OBJ-01 | Publish timely, accurate football content to Instagram for the covered competitions, fully automatically. |
| OBJ-02 | Never publish, and withdraw before publishing, content derived from data the provider has since corrected or rescheduled. |
| OBJ-03 | Keep running costs near zero: no paid AI or rendering services; stay well inside the API-Football plan and Instagram limits. |
| OBJ-04 | Keep the operation reliable and recoverable on a single n8n instance (self-healing for stuck posts, retention for storage). |
| OBJ-05 | Give the owner visibility of today's matches and the per-match post pipeline. |
| OBJ-06 | Move to the V2 pipeline (planner/queue/renderer) without disrupting live publishing — subject to owner approval. |

### 3.2 KPIs

Targets marked **TBD** are not decided anywhere in the repository and must not be assumed.

| ID | KPI | Current evidence | Target |
|---|---|---|---|
| KPI-01 | Result post latency (full time → published) | Design: within 1 h, catch-up up to 8 h (`src/wf26/select-slots.js`) | TBD (owner) |
| KPI-02 | Upcoming preview lead time before first kickoff | Design target 4 h before first kickoff of the competition's day | TBD (owner) |
| KPI-03 | Coverage: share of finished fixtures in covered competitions that get a result post | Not measured | TBD |
| KPI-04 | Stale or incorrect posts published (count per month) | Not measured; incidents recorded in docs | TBD (zero-tolerance implied but not stated) |
| KPI-05 | API-Football calls per day | ~790/day before gating, ~510 after, of a 7,500/day plan | TBD (stay under plan; margin TBD) |
| KPI-06 | Instagram publishes per rolling 24 h | Hard limit 50 on this account (`IG_DAILY_CAP = 50`) | Must stay < 50 |
| KPI-07 | Publish failures resolved automatically (UNKNOWN → PUBLISHED/re-queued) | Provider Result Reconciliation in LIVE mode | TBD |
| KPI-08 | Data Table storage | 119.8 MB → 27.3 MB after retention (3 Dec) | TBD ceiling |
| KPI-09 | Audience reach, engagement, follower growth | `14_analytics` table and inactive Insights reader exist; no targets | **TBD — not defined** |
| KPI-10 | Pipeline availability (scheduled runs succeeding) | Not measured; n8n keeps executions ~10 h | TBD |

---

## 4. Scope

### 4.1 In scope (current, V1 live)

- Ingestion of competitions, seasons, teams, fixtures, live status and scores, events, statistics, lineups and
  standings from API-Football, gated to what can have changed.
- Change detection, classification and rule-based insights.
- Template-based English Instagram drafts (no AI).
- Image rendering (feed cards 1080×1350; standings stories 1080×1920) and image hosting for Instagram via a webhook.
- Automatic approval, queueing and publishing to Instagram: upcoming previews, results (single or day carousel),
  standings stories.
- Fixture rescheduling handling, provider-correction reconciliation and withdrawal of derived content.
- Recovery and reconciliation of stuck or ambiguous publish attempts.
- Data retention for pipeline and football data; log retention.
- Read-only Arabic operations dashboard and live-scores table.
- Repo ⇄ n8n sync tooling, unit tests and regression tests run by hand.

### 4.2 Out of scope (current)

- Platforms other than Instagram: Snapchat, TikTok (archived experiments).
- Video / reels rendering via Shotstack; AI generation via OpenAI (archived).
- Breaking-news carousels from Google News RSS (archived).
- Arabic (or other non-English) Instagram content.
- Paid promotion, monetization, ad management.
- Public-facing website or app.
- External alerting / notifications (WF-C05 "Delivery Not Configured" is archived).

### 4.3 Future phases

| Phase | Content | State |
|---|---|---|
| V2 shadow → live | V2 planners (V2-01 upcoming + postponed, V2-02 results, V2-03 standings, V2-06 yesterday reels), queue chain Q0–Q4, U1 | Built, inactive, SHADOW (`V2_settings.mode = SHADOW`, `publish_enabled = false`) |
| V2-R1 renderer | Pure-JS renderer for V2 queue rows, `V2_media_blobs` table | Code and tests done; n8n workflow, table, column and build script not built (plan Tasks 7–8) |
| V2-M1 media delivery | Authorized delivery of V2 media to Instagram | Logic and tests only; no workflow |
| Upcoming fixtures story | New story format | Preview images awaiting owner approval; gated by `upcoming_story_enabled` |
| V1 → V2 cutover ("G3 LIVE") | Switch publishing to V2 | No cutover plan in the repository |
| Fixture-rescheduling remainder | T04 lineups/stats revalidation; WF-16 lookup by `content_id`; global T14 audit | Open |
| Shared renderer sub-workflow | Single renderer used by V1 and V2 (approach "ب") | Deferred to cutover |
| Audience analytics | Instagram Insights reader into `14_analytics` | Inactive probe only |

---

## 5. Stakeholders and personas

| ID | Stakeholder / persona | Role | Interest / needs | Evidence |
|---|---|---|---|---|
| SH-01 | Business owner and approver ("Ali") | Approves production publishes, data repairs, design choices and retention policy | Correct, timely posts; control over every live change; low cost | `docs/v2-status-2026-12-01.md` ("approved by Ali", "requested by Ali"); V2-R1 spec "for Ali's approval" |
| SH-02 | V2 standings approver ("عادل" / Adel) | Approver of the V2 standings planner (LR-010) | Standings story correctness before V2-03 runs | V2-03 description "approved by عادل 2026-11-18" |
| SH-03 | V2 queue owner ("Majed") | Named owner of V2-Q0..Q3 | V2 queue behaviour | V2-Q0..Q3 descriptions "Owner: Majed" |
| SH-04 | Instagram followers | End audience | Accurate, timely, readable football updates | Root-cause doc (followers saw stale posts) |
| SH-05 | Operator / dashboard viewer | Monitors today's matches and post pipeline | Arabic RTL read-only view; image links | `workflows/LR-Dashboard-…__KEwNGBflhujgQSlC.json` |
| SH-06 | Engineering agent (Claude sessions) | Builds and operates changes under owner approval | Clear runbook, tests, rollback ids | `docs/n8n-sync.md`; all commits authored "Claude" |
| SH-07 | Data provider (API-Football) | External supplier | Usage within plan and terms | WF-C03 gateway |
| SH-08 | Platform (Instagram / Meta) | External distribution channel | Compliance with publishing limits and policy | WF-23, `IG_DAILY_CAP` |

The formal business owner, the organization behind the brand, and the exact roles of SH-02 and SH-03 relative to
SH-01 are not documented (Q-01).

---

## 6. Business processes and user journeys

### BP-01 Upcoming preview (daily, per competition)

1. Fixtures are kept current by WF-03 (new fixtures and refresh requests), WF-04 (live discovery) and WF-05 (sole
   writer of status, score and kickoff on existing rows).
2. WF-10 detects changes → WF-11 classifies → WF-12 creates a pre-match insight.
3. WF-13 writes the English draft `DRAFT_INSIGHT_CLASS_PRE_MATCH_<fixture>_INSTAGRAM_en`.
4. Every 15 minutes WF-26 selects the competition's day slot, targeting 4 h before its first kickoff.
5. WF-26 calls WF-14 (approval, auto), WF-16 → WF-17 → WF-19 → WF-20 (media plan, render, register, validate), WF-21
   (final review, auto), WF-22 (queue), WF-23 (Instagram container → publish → verify).
6. Evidence lands in `13_publications`.

### BP-02 Result post

Full-time status from WF-05 → change → full-time draft → WF-26 publishes per the competition's `results_post_mode`:
**SINGLE** (one post per match, within 1 h, catch-up to 8 h) or **DAY_CAROUSEL** (one carousel per competition per
Riyadh day after its last match; parts of up to 20 slides, with a ≤10-slide fallback). Default: SINGLE for the top seven, DAY_CAROUSEL otherwise.

### BP-03 Standings story

WF-09 refreshes standings (gated to competitions with recently finished fixtures) → WF-27 detects a completed
matchday → renders a 1080×1920 story → publishes through WF-23.

### BP-04 Fixture rescheduling

Provider kickoff change → WF-03/04 write a refresh request → WF-05 updates the fixture with versioning and schedule
history → WF-13 reopens the same draft key with `content_version + 1` → WF-26 compares the announced kickoff in the
immutable queue snapshot, so an old schedule's post does not block the new one (ADR-01).

### BP-05 Provider correction

Provider revises events → WF-06 retires the stale event (`is_current = false`) → WF-C13 withdraws derived changes,
classifications, insights, drafts, content and queue rows. Queue rows already in flight move to `needs_review` and are
never cancelled.

### BP-06 Stuck-post recovery

WF-23 failure → queue row UNKNOWN → Provider Result Reconciliation checks Instagram → marks PUBLISHED, or re-queues
carousels that never got containers. WF-25 (every 3 h) expires stale claims and marks ambiguous attempts UNKNOWN.

### BP-07 Retention

Daily: WF-C22 deletes whole pipeline chains for fixtures that kicked off 7–9 days ago (skipping any chain with a
PUBLISHING or locked queue row); WF-C23 slims `04_fixtures.raw_json` at 5–7 days, deletes lineups at 7–9 days and
events/statistics at 14–16 days; WF-C16 deletes logs after 30 days. Each is switched by a `16_settings` mode row
(newest enabled row wins; anything other than LIVE means DRY_RUN). No archive before deletion (owner decision, 2 Dec).

### BP-08 Operator monitoring

Operator opens the dashboard URL with its shared key → sees today's matches, live scores (WF-C21, every 2 min),
per-match pipeline stages and "فتح الصورة" (open image) links. Read-only.

### BP-09 Change management (engineering)

`n8n_export.py` → edit `workflows/*.json` (often via `scripts/build_*.py` injecting `src/*.js`) → run tests →
`n8n_publish.py diff` → `push --yes` (saves a draft) → **owner approval** → publish with MCP `publish_workflow` →
`n8n_publish.py verify` → record published and rollback version ids in `docs/`.

---

## 7. Functional requirements

Priority uses MoSCoW (M = Must, S = Should, C = Could, W = Won't now). Status: **Implemented** (live in V1 or
complete as specified), **Partial** (code exists but not live, or only part done), **Not started**.
Priorities are inferred from what the live system depends on; the owner has not ranked them (Q-02).

### 7.1 Data ingestion

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-001 | Maintain a catalogue of competitions daily, writing only changed rows. | M | Implemented | WF-01 `tzIyIWp2Bp9cT8J8` (daily 01:00 KSA); `tests/sync-keep-changed.test.js` |
| FR-002 | Select enabled seasons per competition for downstream workflows. | M | Implemented | WF-02 `K6RfF2ojRTj1kPWT`; table `02_competition_seasons` |
| FR-003 | Ingest fixtures and teams; insert new fixtures only, and raise refresh requests for known fixtures. | M | Implemented | WF-03 `sqnauer7qMPaZ7Xt`; `src/t03/`; `tests/t03.test.js`, `tests/wf03-normalize.test.js` |
| FR-004 | Discover live fixtures every 5 minutes, calling the API only when a selected fixture is live or near kickoff, plus an hourly safety call. | M | Implemented | WF-04 `BwjpcLDAqPokIYhC`; `src/api-gating/wf04-build-workload.js`; `tests/api-gating.test.js` |
| FR-005 | Update status, score and kickoff of existing fixtures with a single writer, compare-and-set on snapshot version, and refresh-requests first. | M | Implemented | WF-05 `rWkYmbvuBymdWscS`; `tests/wf05-t03.test.js`, `tests/wf05-windowed-reads.test.js` |
| FR-006 | Re-check postponed (PST) fixtures hourly. | S | Implemented | ADR-03 in `docs/fixture-rescheduling/05-architecture-decisions.md` |
| FR-007 | Ingest events, statistics and lineups from stored snapshots without extra API calls. | M | Implemented | WF-06/07/08 |
| FR-008 | Refresh standings only for competitions with recently finished fixtures. | S | Implemented | WF-09 `y1n9NbcSrs011dcz`; `src/api-gating/wf09-build-workload.js` |
| FR-009 | Route all API-Football calls through one gateway with an endpoint allowlist and usage logging. | M | Implemented | WF-C03; WF-C12 (advisory budget) |
| FR-010 | Keep a live-scores table for the dashboard, refreshed every 2 minutes. | S | Implemented | WF-C21; table `29_live_scores` |

### 7.2 Processing and content

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-020 | Detect match changes, classify them and derive rule-based insights (no AI). | M | Implemented | WF-10, WF-11, WF-12 |
| FR-021 | Generate English Instagram drafts from free templates, with no paid APIs or AI. | M | Implemented | WF-13 `2LFhsGsrW0mX3n3u` description; `src/wf13/` |
| FR-022 | On reschedule, reopen the same draft key and increment `content_version` instead of creating a new draft. | M | Implemented | ADR-01; `tests/fixture-rescheduling.test.js`, `tests/wf13-version-expression.test.js` |
| FR-023 | Render branded feed cards (1080×1350 JPEG, "Night Pitch") from approved drafts. | M | Implemented | WF-17; `src/render/night-pitch-core.js` |
| FR-024 | Render standings stories (1080×1920). | S | Implemented | WF-27 `2W1w5D7WBfVlAwac` |
| FR-025 | Register, cache and validate media before publishing. | M | Implemented | WF-19, WF-20; table `27_media_blob_cache` |
| FR-026 | Serve rendered images to Instagram via a webhook that only returns current, approved assets matching the exact SHA-256, with no listing and `no-store`. | M | Implemented | WF-C15 `4ga1woWEM3un52Qx` |

### 7.3 Approval, scheduling and publishing

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-040 | Bind approval to the exact content version and keep a durable approval audit. | M | Implemented | WF-14; tables `23_approval_history`, `26_final_publication_reviews` |
| FR-041 | Auto-approve and auto-schedule posts in the live path (reviewer `HOURLY_AUTO_SCHEDULER`). | M | Implemented | WF-26 `qDHcbLEBfMu7UFWA`. Note conflict with WF-13 text "All drafts require review" (Q-07) |
| FR-042 | Publish one upcoming preview per competition per day, targeting 4 h before the first kickoff. | M | Implemented | `src/wf26/select-slots.js` |
| FR-043 | Publish results within 1 h of full time, with catch-up to 8 h. | M | Implemented | `src/wf26/select-slots.js` (`RESULTS_CATCHUP_MAX_MIN`) |
| FR-044 | Support per-competition results mode SINGLE or DAY_CAROUSEL (parts of up to 20 slides, ≤10-slide fallback), configurable in `02_competition_seasons.results_post_mode`. | S | Implemented | `src/wf26/select-slots.js`; `tests/wf26-results-mode.test.js` |
| FR-045 | Prioritize competitions by a fixed priority order when capacity is limited. | S | Implemented | `PRIORITY` in `src/wf26/select-slots.js` |
| FR-046 | Publish to Instagram as container → publish → verify, claim-protected, never re-sending `media_publish`. | M | Implemented | WF-23 `JCxXytZxndbcb8zB` |
| FR-047 | Publish standings stories when a matchday completes. | S | Implemented | WF-27 |
| FR-048 | Prevent two auto-publisher runs from overlapping (run lock). | M | Implemented | WF-26 run lock in `16_settings` |
| FR-049 | Provide kill switches for auto and live publishing. | M | Implemented | `AUTO_PUBLISH_ENABLED` (WF-23) and `LIVE_PUBLISHING_ENABLED` (WF-22) are hard-coded Code-node constants (both `true`), not settings rows, so an emergency stop needs a workflow publish (SAD TD-07, Q-A09) |

### 7.4 Correctness, recovery and reconciliation

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-060 | Retire events the provider has corrected (`is_current = false`). | M | Implemented | `src/wf06/normalize-api-batch.js`; `tests/wf06-retire-obsolete.test.js`; deployed 2026-12-01 |
| FR-061 | Withdraw all unpublished derived content when source data is corrected; move in-flight queue rows to `needs_review`, never cancel them. | M | Implemented | WF-C13; `src/c13/`; `tests/c13-refactor.test.js` |
| FR-062 | Treat a post as already published only for the same fixture and the same announced kickoff (from the immutable queue snapshot). | M | Implemented | ADR-01; WF-26 |
| FR-063 | Expire stale claims and mark ambiguous publish attempts UNKNOWN every 3 h. | M | Implemented | WF-25 `3fZSoeHsXVEpYCtP` |
| FR-064 | Resolve UNKNOWN queue rows from Instagram evidence; re-queue failed carousels without containers. | M | Implemented | LR Provider Result Reconciliation `FIpjwZ05quz4dDjv`; `src/reconcile/decide.js`; `tests/reconcile-carousel.test.js` |
| FR-065 | Revalidate lineups and statistics after reschedule (fixture-rescheduling T04). | S | Not started | `docs/fixture-rescheduling/06-implementation-tracker.md` "Still open" |
| FR-066 | Look up content by `content_id` in WF-16 instead of `draft_key` (last row wins). | S | Not started | same tracker |
| FR-067 | Global audit of queue/publication consistency across all competitions (T14). | S | Partial | T14 repair done for known cases; global audit open |
| FR-068 | Retry a lost result after the 8 h catch-up window. | C | Not started | Analysis risk 12; current design drops it |

### 7.5 Data retention

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-080 | Delete whole pipeline chains for fixtures older than 7 days, skipping chains with in-flight or locked queue rows; switchable DRY_RUN/LIVE. | M | Implemented | WF-C22 `jFDknZqIRMpqQsXV`; `src/c22/plan-retention.js` |
| FR-081 | Slim football data (raw_json at 5–7 d, lineups 7–9 d, events/statistics 14–16 d); switchable. | M | Implemented | WF-C23 `1yhQnbjWdreTz5aP` |
| FR-082 | Delete system logs older than 30 days. | S | Implemented | WF-C16 |
| FR-083 | Clean up the media blob cache, DRY_RUN unless `BLOB_CACHE_CLEANUP_MODE = LIVE`. | S | Implemented | WF-C20 |
| FR-084 | Retain V2 media blobs per a defined policy. | S | Not started | V2-R1 spec §Retention |

### 7.6 Monitoring and operations

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-100 | Read-only Arabic RTL dashboard of today's matches, live scores and per-match pipeline stages, protected by a shared key. | S | Implemented | LR Dashboard `KEwNGBflhujgQSlC` |
| FR-101 | Central logging of workflow events to `15_system_logs`. | M | Partial | WF-C01; completion logs only on WF-01/03/09; 5-minute workflows off pending decision (Q-10) |
| FR-102 | Global error handler for workflow failures. | M | Partial | WF-C02 exists but sends "No external alerts" |
| FR-103 | External notifications/alerts to the owner or operator. | S | Not started | WF-C05 "Delivery Not Configured" is archived (inactive) |
| FR-104 | Track API-Football usage and budget. | S | Partial | WF-C12 is advisory only |
| FR-105 | Repo ⇄ n8n sync with no silent overwrite, draft-first, secret redaction, verify and rollback. | M | Implemented | `scripts/n8n_publish.py`, `scripts/n8n_export.py`; `tests/test_n8n_publish.py` |
| FR-106 | Health check of live data freshness. | S | Implemented | `scripts/live_data_health.py` (manual) |

### 7.7 V2 pipeline (future)

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-120 | Plan upcoming and postponed posts into `V2_publish_queue`. | S | Partial | V2-01 `aX6KajXPvYSRTEu4` (inactive, shadow runs 1 Dec) |
| FR-121 | Plan result posts. | S | Partial | V2-02 `umDHObrNW7C8f7vi` |
| FR-122 | Plan standings stories (do not run without LR-010 approver). | S | Partial | V2-03 `igQSUKGc0zE5Lg61` |
| FR-123 | Plan "yesterday reels", quarantining fixtures with inconsistent events. | C | Partial | V2-06 `FJDdWUMs3ZlBhrNm`; `tests/v2-06.test.js` |
| FR-124 | Queue chain: lease (Q0), enqueue with cap 45 (Q1), claim / dry-run publish (Q2), reap (Q3), IG adapter (Q4). | S | Partial | Inactive; last run 10 Nov on test data |
| FR-125 | Render V2 queue rows to media with pure JS, store in `V2_media_blobs`, CAS writes, kill switch. | S | Partial | `src/v2r1/`; tests pass; workflow/table/column not built (plan Task 7), shadow run not done (Task 8) |
| FR-126 | Authorized delivery of V2 media to Instagram. | S | Partial | `src/v2m1/`; `tests/v2m1-delivery.test.js`; no workflow |
| FR-127 | Upcoming fixtures story format. | C | Partial | Previews in `docs/v2-r1/`; gated by `upcoming_story_enabled`; awaiting approval |
| FR-128 | V1 → V2 cutover with go-live gate G3. | S | Not started | No plan in repo |
| FR-129 | Read Instagram Insights into analytics. | C | Partial | V2 Insights reader / probe, inactive |

### 7.8 Explicitly not required now (Won't)

| ID | Requirement | Priority | Status | Evidence |
|---|---|---|---|---|
| FR-140 | Snapchat publishing | W | Archived | WF-37..47 |
| FR-141 | TikTok publishing | W | Archived | WF-24 "Setup Required" |
| FR-142 | Video/reels via Shotstack | W | Archived | WF-28..32, WF-40 |
| FR-143 | AI-generated content (OpenAI) | W | Archived | WF-C04 |
| FR-144 | Breaking-news carousel from RSS | W | Archived | WF-34 |

---

## 8. Business rules

| ID | Rule | Evidence |
|---|---|---|
| BR-001 | All schedules, "today" and "match day" use Asia/Riyadh; timestamps are stored in UTC ISO. | Workflow settings; `select-slots.js` (+3 h) |
| BR-002 | Content is English and Instagram-only in production. | WF-13; draft key suffix `_INSTAGRAM_en` |
| BR-003 | No paid AI or rendering services in the live path. | WF-13 description; pure-JS render core |
| BR-004 | No more than 50 Instagram API publishes in any rolling 24 h (account limit; API reports 100 but refuses at 50). | `IG_DAILY_CAP = 50` |
| BR-005 | V2 queue enqueues at most 45 items per planning window (cap). | V2-Q1; `docs/v2-status-2026-12-01.md` |
| BR-006 | Competition priority order: PL, Roshn Saudi League, UCL, La Liga, Serie A, Bundesliga, Ligue 1, then UEL, UECL, Super Cup, cups, Championship. | `PRIORITY` in `select-slots.js` |
| BR-007 | Default results mode: SINGLE for competitions 39, 140, 135, 78, 61, 307, 2; DAY_CAROUSEL for others; an explicit `results_post_mode` overrides. | `select-slots.js` lines ~198–227 |
| BR-008 | Upcoming preview targets 4 h before the first kickoff of the competition's day. | `select-slots.js` |
| BR-009 | Results publish within 1 h of full time; anything older than 8 h is not posted. | `select-slots.js` |
| BR-010 | A carousel part has at most 20 slides (Instagram API limit); if Instagram rejects a carousel of more than 10 slides, precomputed parts of at most 10 slides are published instead. | `MAX_SLIDES = 20`, `SAFE_SLIDES = 10` in `src/wf26/select-slots.js` |
| BR-011 | A pre-match post counts as "already published" only for the same fixture and announced kickoff. | ADR-01 |
| BR-012 | WF-05 is the only writer of existing fixture rows; WF-03 is the only inserter. | ADR-02 / T03 |
| BR-013 | `media_publish` is never re-sent for the same attempt; ambiguous attempts become UNKNOWN and are reconciled from Instagram evidence. | WF-23, WF-25, reconciliation |
| BR-014 | In-flight queue rows are never cancelled by correction reconciliation; they go to `needs_review`. | WF-C13 |
| BR-015 | Retention deletes a fixture's pipeline chain as a whole, never partially, and skips chains with PUBLISHING or locked rows. | `src/c22/plan-retention.js` |
| BR-016 | Retention periods: pipeline 7 d; raw_json slim 5 d; lineups 7 d; events/statistics 14 d; logs 30 d. No archive before deletion. | `docs/v2-status-2026-12-01.md` |
| BR-017 | Mode switches in `16_settings`: the newest enabled row wins; anything other than LIVE means DRY_RUN. | `plan-retention.js` |
| BR-018 | V2 fails closed: nothing publishes unless `V2_settings.mode` and `publish_enabled` allow it. | `docs/v2-status-2026-12-01.md` |
| BR-019 | Every production workflow publish and data repair requires owner approval and records published and rollback version ids. | `docs/n8n-sync.md`, status docs |
| BR-020 | API-Football is called only through the WF-C03 gateway and only for allowlisted endpoints. | WF-C03 |
| BR-021 | Media is served only for current, approved assets with exact SHA-256 match from an active source. | WF-C15 |
| BR-022 | No secrets are committed to git; exported Code-node secrets are redacted. | `docs/n8n-sync.md` |

---

## 9. Non-functional requirements

| ID | Category | Requirement | Status / evidence |
|---|---|---|---|
| NFR-001 | Timeliness | 5-minute sync workflows must finish within 110 s; batch workflows within 600–1800 s. | Workflow timeouts |
| NFR-002 | Capacity | No full-table reads in scheduled workflows; use windowed/scoped reads. | Lesson from WF-26 OOM (2026-11-30); `tests/wf26-scoped-reads.test.js` |
| NFR-003 | Capacity | Throttle bulk Data Table writes (≥1 write/s caused sync timeouts); run bulk jobs in the quiet hour (~01:00Z). | `docs/v2-status-2026-12-01.md` |
| NFR-004 | Cost | API-Football use well below 7,500 calls/day (margin target TBD). | ~510/day after gating |
| NFR-005 | Reliability | Concurrency safety via compare-and-set, single writers, leases and run locks, because Data Table upserts are not unique. | ADR-02; WF-C14 |
| NFR-006 | Reliability | Idempotent publishing; no duplicate Instagram posts. | WF-23, BR-013 |
| NFR-007 | Recoverability | Every change has a recorded rollback version id; rollback = re-publish previous version. | `docs/n8n-sync.md` |
| NFR-008 | Recoverability | Backup and restore of Data Tables. | **Gap**: no strategy recorded; deletions not archived (Q-12) |
| NFR-009 | Observability | Alerting on failures to a human. | **Gap**: no alerting (FR-103) |
| NFR-010 | Observability | Execution history long enough to investigate incidents. | n8n keeps ~10 h; target TBD |
| NFR-011 | Security | Credentials only by n8n credential id; secrets never in git or logs. | Export redaction |
| NFR-012 | Security | Public endpoints minimal and unguessable; no listing. | WF-C15; dashboard key in URL query is a weakness (R-12) |
| NFR-013 | Security | Sub-workflows callable only by same-owner workflows. | `callerPolicy: workflowsFromSameOwner` |
| NFR-014 | Quality | Every bug fix has a regression test reproducing the bug on the old code. | `*.before.js` tests |
| NFR-015 | Quality | Stored Code-node bodies are byte-identical to `src/` (sha256 identity tests). | `tests/render-core-identity.test.js` etc. |
| NFR-016 | Quality | Automated CI running the test suite on every change. | **Gap**: no CI |
| NFR-017 | Environment | Non-production environment and test Instagram account. | **Gap** (Q-05) |
| NFR-018 | Localization | Instagram content English; dashboard Arabic RTL. | WF-13; dashboard HTML `lang="ar" dir="rtl"` |
| NFR-019 | Visual quality | Images 1080×1350 (feed) / 1080×1920 (story) JPEG within size cap; brand template "Night Pitch". | `tests/v2r1-render-cards.test.js` |
| NFR-020 | Storage | Data Table storage kept bounded by retention (27 MB after 3 Dec; ceiling TBD). | WF-C22/C23 |
| NFR-021 | Privacy | Execution data saving should not retain more than needed (39 of 46 active workflows save all successful executions). | Risk R-13; SAD TD-12 |

---

## 10. Data and reporting requirements

### 10.1 Data entities (n8n Data Tables)

| Group | Tables | Business meaning |
|---|---|---|
| Football reference | `01_competitions`, `02_competition_seasons` (incl. `results_post_mode`), `03_teams` | What is covered and how |
| Fixtures | `04_fixtures` (kickoff, status, goals, revision columns `original_kickoff_at`, `previous_kickoff_at`, `schedule_version`, `reschedule_count`, `rescheduled_at`, `snapshot_version`), `fixture_schedule_history`, `fixture_refresh_requests` | Match truth and its history |
| Match detail | `05_match_events` (`event_key`, `is_current`), `06_match_statistics`, `07_lineups`, `08_standings`, `28_fixture_h2h_cache`, `29_live_scores` | Content inputs |
| Pipeline | `17_match_changes` → `18_match_classifications` → `19_match_insights` → `20_ai_content_drafts` → `10_content_items` → `22_processing_jobs` → `11_media_assets` → `27_media_blob_cache` → `23_approval_history`, `26_final_publication_reviews` → `12_publishing_queue` → `13_publications` | Content lifecycle and publication evidence |
| Operations | `14_analytics`, `15_system_logs`, `16_settings`, `21_platform_accounts`, `25_provider_usage` | Config, logs, usage |
| V2 | `V2_settings`, `V2_publish_queue`, `V2_queue_locks`, `v2_runs`, `v2_state_transitions`, `V2_postponed_ledger`, others; planned `V2_media_blobs` and `render_attempts` | V2 pipeline |

Full schemas (54 tables as of 2026-11-28): `docs/fixture-rescheduling/audit/data-table-schemas.json`.

### 10.2 Data requirements

| ID | Requirement | Status |
|---|---|---|
| DR-01 | Publication evidence (`platform_post_id`, URL) must be kept for every published post for as long as retention allows (7 days today). | Implemented; longer-term evidence retention is an open question (Q-13) |
| DR-02 | Fixture schedule history must be kept so a reschedule is traceable. | Implemented |
| DR-03 | `fixture_id` types must be normalised (string in some tables, number in others; joins use `String(...)`). | Partial — workaround in code, not fixed in schema |
| DR-04 | Settings rows are append-only switches (newest enabled wins) to keep an audit of mode changes. | Implemented |
| DR-05 | Data changes outside workflows must be attributable. | Gap — n8n activity log does not cover Data Tables |

### 10.3 Reporting

| ID | Report | Status |
|---|---|---|
| RP-01 | Dashboard: today's matches, live scores, per-match pipeline stage, image links | Implemented |
| RP-02 | Retention summaries (`would_delete` / deleted per table) | Implemented (workflow output) |
| RP-03 | API usage per day | Partial (WF-C12 advisory, `25_provider_usage`) |
| RP-04 | Audience performance (reach, engagement, followers) per post / competition | Not started (Q-03) |
| RP-05 | Publishing SLA report (latency, misses, failures) | Not started |

---

## 11. Integrations

| ID | System | Direction | Purpose | Constraints |
|---|---|---|---|---|
| INT-01 | API-Football `v3.football.api-sports.io` | Outbound | Football data | Plan 7,500 calls/day; header auth credential; allowlisted endpoints via WF-C03 |
| INT-02 | `media.api-sports.io` | Outbound | Team and league crests for images | Allow-listed URL pattern; transparent fallback |
| INT-03 | Instagram Graph API `graph.instagram.com/v26.0` | Outbound | Containers, publish, stories, carousels, publishing-limit quota | 50 publishes / rolling 24 h; custom templated auth credential |
| INT-04 | Instagram → n8n webhook `/webhook/leaguesroundup-media/<key>` | Inbound | Instagram fetches rendered images | Public, unguessable keys (WF-C15) |
| INT-05 | Dashboard webhook `lr-dashboard` | Inbound (browser) | Operator view | Shared key in query string |
| INT-06 | n8n public API (`X-N8N-API-KEY`) | Tooling | Export, push, rollback, archive, health, bulk data | Key from env or proxy, never committed |
| INT-07 | n8n MCP `publish_workflow` | Tooling | The only publish path that reloads schedule triggers | Required by runbook |
| INT-08 | Shotstack, OpenAI, Snapchat, Google News RSS, Google Fonts | — | Archived/experimental only | Out of scope |

---

## 12. Compliance, privacy and legal

| ID | Topic | Finding | Status |
|---|---|---|---|
| CPL-01 | API-Football licence and terms (redistribution of data in social posts) | Not documented in repo | Open (Q-08) |
| CPL-02 | Image rights for team and league crests from `media.api-sports.io` | A `media_rights_confirmed` column exists; no recorded confirmation | Open (Q-08) |
| CPL-03 | Instagram / Meta platform policy (automated publishing, branded content) | Respecting technical limits only; policy review not recorded | Open (Q-09) |
| CPL-04 | Competition/league trademarks and names used in posts | Not documented | Open (Q-08) |
| CPL-05 | Personal data | Only public football data (player names in events/lineups) and Instagram post ids; no end-user PII found | Low risk; confirm (Q-09) |
| CPL-06 | Data residency / hosting jurisdiction | Self-hosted VPS (Contabo); jurisdiction and contract owner not recorded | Open (Q-04) |
| CPL-07 | Retention policy | Defined operationally (7/5/14/30 days, no archive); not a formal policy | Partial |
| CPL-08 | Secrets handling | Redaction on export, credentials by id | Implemented |

---

## 13. Assumptions

| ID | Assumption |
|---|---|
| A-01 | The Instagram account is a business/creator account whose API publishing limit stays at 50 per rolling 24 h. |
| A-02 | API-Football remains the single data source and its plan (7,500 calls/day) stays in place. |
| A-03 | The audience accepts English-only posts (no decision found on Arabic content). |
| A-04 | Automatic approval is acceptable to the owner for the live path (the system has run this way). |
| A-05 | The single VPS n8n instance is sufficient for current volume. |
| A-06 | Branch `origin/claude/vigilant-maxwell-i0q276` broadly reflects what is running in production (docs record published version ids matching it). Caveat: the `activeVersion` blocks in the exports are stale (e.g. WF-26), so the exact live version of each workflow must be confirmed by a fresh export (SAD §1.4, TD-03). |
| A-07 | Public football data (scores, events, lineups) may be republished as images under the provider's terms (unverified, see CPL-01). |

---

## 14. Constraints

| ID | Constraint |
|---|---|
| C-01 | n8n platform only: Code nodes (JavaScript, no external modules in V2-R1), Data Tables (no unique constraints or indexes recorded), sub-workflows, schedules. |
| C-02 | One production environment; no staging n8n; no test Instagram account. |
| C-03 | Instagram limit 50 publishes / rolling 24 h; API-Football 7,500 calls / day. |
| C-04 | n8n public-API publish does not reload schedule triggers; publishing must use MCP `publish_workflow`. |
| C-05 | n8n keeps executions ~10 h; task runner unstable under load. |
| C-06 | Every production change needs owner approval. |
| C-07 | Zero paid services in the live path (no AI, no rendering SaaS). |

---

## 15. Dependencies

| ID | Dependency | Type |
|---|---|---|
| D-01 | API-Football availability and data quality (corrections, reschedules) | External |
| D-02 | Instagram Graph API availability, version v26.0 lifecycle, account standing | External |
| D-03 | VPS host (Contabo) uptime and n8n version (not recorded) | Infrastructure |
| D-04 | Owner availability for approvals (all live changes and V2 cutover) | People |
| D-05 | LR-010 approver (عادل) for V2-03 | People |
| D-06 | V2-R1 Tasks 7–8 before any V2 cutover | Internal sequencing |
| D-07 | Merge of the work branch into `main` for the repository to reflect production | Internal |

---

## 16. Risks and mitigations

| ID | Risk | Likelihood / impact | Mitigation (existing → recommended) |
|---|---|---|---|
| R-01 | All work is on an unmerged branch; `main` is a stub and no PR exists. Loss of branch = loss of source of truth. | M / H | Open a PR and merge to `main`; protect `main`. |
| R-02 | Single production environment: every change is a live change to the real account. | H / H | Dry-run paths, `is_test` rows, SHADOW mode, quiet-hour publishes → add staging n8n and test IG account (Q-05). |
| R-03 | No CI and no alerting; failures may go unnoticed. | H / H | Manual test runs, dashboard → add CI for `tests/`, configure WF-C05 notifications (Q-06). |
| R-04 | Data deleted by unknown actors (`06_match_statistics`, blob cache rows); no audit trail for Data Tables. | M / H | Table recreated → restrict n8n access, add backups, record restore process (Q-12). |
| R-05 | Code-node task runner unstable; n8n outages on 11-28 and 12-01. | M / H | Scoped reads, throttling → monitor host, consider capacity or version upgrade (Q-04). |
| R-06 | Data Table upserts not unique; duplicates possible. | M / M | Single-writer, CAS, leases. |
| R-07 | Auto-approval: no human sees posts before they go live. | M / H | Rule-based content, correction withdrawal → owner decision on review (Q-07). |
| R-08 | Stale docs and metadata (tracker "0/15", ADR-02 "proposed", INDEX missing WF-C22/C23, stale schedule descriptions). | H / L | Refresh docs and INDEX on merge. |
| R-09 | Unpublished drafts on live workflows (WF-02, 14, 19, 20, 21, 25, 36, C01) could ship unintended edits with the next publish. | M / M | `push` refuses silent overwrite → review/clear drafts (Q-11). |
| R-10 | Renderer code duplicated between V1 and V2. | M / L | Identity test → shared renderer sub-workflow at cutover. |
| R-11 | Event key churn on provider corrections; results lost after 8 h catch-up; WF-16 last-row-wins lookup. | M / M | Retire fix and backfill → FR-066, FR-068. |
| R-12 | Dashboard key passed in URL query (can leak in logs/history). | M / L | Rotate key; move to header or n8n auth. |
| R-13 | Full execution data saved on 39 of 46 active workflows (storage, data exposure). | M / L | Reduce `saveDataSuccessExecution` where not needed. |
| R-14 | Placeholder fallbacks in content ("Official Stadium", "Host City", fixed default dates) could appear in posts if data is missing. | L / M | Fail the slot instead of using placeholders. Evidence: `extractMatchMeta` in `src/wf26/select-slots.js`. |
| R-15 | Unclear licence/rights for data and crests. | U / H | Q-08. |
| R-16 | No V1 → V2 cutover plan. | M / M | Write cutover plan with go/no-go criteria before G3. |

---

## 17. Open questions / decisions needed

All owners are **TBD** unless the repository names one.

| ID | Question | Owner | Blocks |
|---|---|---|---|
| Q-01 | Who is the formal business owner and approver of this BRD? What are the roles of عادل and Majed relative to Ali? | TBD | Sign-off |
| Q-02 | Confirm MoSCoW priorities of the requirements in section 7. | TBD (Ali?) | Backlog |
| Q-03 | What are the business KPIs and targets (reach, engagement, follower growth, latency, coverage)? | TBD | Section 3.2 |
| Q-04 | Which n8n version runs in production; who owns the VPS contract and hosting jurisdiction? | TBD | NFR, CPL-06 |
| Q-05 | Stand up a staging n8n and/or test Instagram account? | TBD | R-02, integration tests |
| Q-06 | Which channel should alerts go to (email, chat, other)? | TBD | FR-103 |
| Q-07 | Keep auto-approval in the live path, or require human review for some post types? (WF-13 says "All drafts require review"; WF-26 auto-approves.) | TBD | FR-041 |
| Q-08 | API-Football licence terms, crest/image rights and league trademark use — confirmed? | TBD | CPL-01..04 |
| Q-09 | Instagram platform policy review and personal-data position confirmed? | TBD | CPL-03, CPL-05 |
| Q-10 | Turn on completion logs for the 5-minute workflows? | Ali (pending) | FR-101 |
| Q-11 | Publish or discard WF-36's pending draft from another author, and the other pending drafts on live workflows? | TBD | R-09 |
| Q-12 | Backup and restore strategy for Data Tables (deletions are not archived)? | TBD | NFR-008 |
| Q-13 | How long must publication evidence be kept (currently 7 days)? | TBD | DR-01 |
| Q-14 | Approve V1 → V2 cutover and G3 (LIVE)? What is the cutover plan? | Ali | FR-128 |
| Q-15 | Approve the V2-R1 upcoming-story preview and activation of V2-M1? | Ali | FR-126, FR-127 |
| Q-16 | Does the V2-03 shadow run need re-confirmation by عادل? | عادل / Ali | FR-122 |
| Q-17 | Target markets and languages: add Arabic Instagram content? | TBD | BR-002 |
| Q-18 | Keep or delete the archived Snapchat, TikTok and reels experiments? | TBD | Section 7.8 |
| Q-19 | Should a lost result be retried after the 8 h window? | TBD | FR-068 |

---

## 18. Work-state summary (uncommitted and unmerged work)

As found on 2026-12-03:

| Item | State |
|---|---|
| Local checkout | Branch `claude/remaining-tasks-n3toi2`, same commit as `main` (`e958ec1` "Initial commit"); upstream deleted on remote. No uncommitted files and no stashes before this BRD was written. |
| `main` / `origin/master` | Only the initial commit with a stub `README.md`. `master` is a duplicate default-like branch. |
| `origin/claude/vigilant-maxwell-i0q276` | **58 commits ahead of `main`, 0 behind**; last commit 2026-12-03 (V2-R1 pure-JS SHA-256). Holds all workflows (150 JSON files in `workflows/`; `INDEX.md` lists 148 and omits WF-C22/C23), `src/`, `tests/`, `scripts/`, `docs/`, `backups/`. **No pull request.** |
| `origin/fix/fixture-rescheduling-end-to-end` | 20 commits ahead of `main`; fully contained in vigilant-maxwell. Can be deleted after merge. |
| Open PRs | None. |
| In-progress items inside the branch | V2-R1 plan Tasks 7 (build workflow, `V2_media_blobs`, `render_attempts`, `scripts/build_v2_r1.py`) and 8 (shadow run) not started; plan checkboxes all unchecked even for done Tasks 1–6. V2-M1 has logic only. Fixture-rescheduling tracker header stale ("0/15"); T04 and global T14 open. |
| Pending n8n drafts on live workflows | Per the docs: WF-02, WF-14, WF-19, WF-20, WF-21, WF-25, WF-36 (another author), WF-C01. In the export, 19 of 46 active workflows have a draft that differs from the exported `activeVersion`, but those blocks are stale, so only a fresh export can say which drafts are really unpublished (SAD §1.4). |
| This document | `docs/BRD.md` and `docs/SAD.md` were committed together on branch `claude/remaining-tasks-n3toi2`, pushed, and proposed for `main` through a pull request. |

---

## 19. Glossary

| Term | Meaning |
|---|---|
| LR | Leagues Roundup, the brand / Instagram account |
| n8n | Workflow automation platform; self-hosted here |
| Workflow (WF-xx) | An n8n workflow; WF-C = core service; V2-xx = V2 pipeline; LR = named LR workflows |
| Data Table | n8n's built-in table storage, used as the system's database |
| Code node | n8n node running JavaScript; bodies sourced from `src/` |
| Draft (n8n) | Saved but unpublished workflow version |
| Draft (content) | A generated caption/content record in `20_ai_content_drafts` |
| Container | Instagram Graph API media container created before `media_publish` |
| Carousel | Multi-image Instagram post (up to 20 slides per part here, ≤10-slide fallback) |
| Story | 1080×1920 ephemeral Instagram post |
| SINGLE / DAY_CAROUSEL | Results posting modes per competition |
| FT / PST | Full time / postponed fixture status |
| CAS | Compare-and-set: update only if a version field still matches |
| Lease / claim / lock | Time-limited exclusive ownership of a job or queue row |
| UNKNOWN | Queue state for a publish attempt with an ambiguous outcome |
| SHADOW / DRY_RUN / LIVE | Modes: plan only / report only / take real action |
| Retention band | The age window (e.g. 7–9 days) a daily retention job processes |
| KSA / Riyadh day | Calendar day in Asia/Riyadh time |
| Night Pitch | Name of the feed-card visual template (v3/v4) |
| G3 | Go-live gate for V2 publishing |
| ADR | Architecture decision record (`docs/fixture-rescheduling/05-architecture-decisions.md`) |
| T01..T15 | Fixture-rescheduling remediation tasks |
| MCP | Model Context Protocol; the n8n MCP server's `publish_workflow` tool |

---

## 20. Traceability matrix

| Requirement | Objective | Code / workflow evidence | Test evidence | Doc evidence |
|---|---|---|---|---|
| FR-001 | OBJ-01, OBJ-03 | WF-01 `tzIyIWp2Bp9cT8J8`; `src/sync/` | `tests/sync-keep-changed.test.js` | `docs/live-data-sync-review.md` |
| FR-003 | OBJ-01, OBJ-02 | WF-03; `src/t03/` | `tests/t03.test.js`, `tests/wf03-*.test.js` | ADR-02 |
| FR-004 | OBJ-03 | WF-04; `src/api-gating/wf04-build-workload.js` | `tests/api-gating.test.js`, `tests/wf04-normalize.test.js` | `docs/v2-status-2026-12-01.md` (API calls) |
| FR-005, FR-006 | OBJ-02 | WF-05; `scripts/build_wf05_reads.py` | `tests/wf05-t03.test.js`, `tests/wf05-windowed-reads.test.js` | ADR-03 |
| FR-008 | OBJ-03 | WF-09; `src/api-gating/wf09-build-workload.js` | `tests/api-gating.test.js` | `docs/live-data-sync-review.md` |
| FR-009 | OBJ-03 | WF-C03, WF-C12 | — | `workflows/INDEX.md` |
| FR-020 | OBJ-01 | WF-10/11/12 | — | `workflows/INDEX.md` |
| FR-021, FR-022 | OBJ-01, OBJ-02, OBJ-03 | WF-13; `src/wf13/` | `tests/wf13-version-expression.test.js`, `tests/fixture-rescheduling.test.js` | ADR-01 |
| FR-023, FR-025 | OBJ-01 | WF-17/19/20; `src/render/night-pitch-core.js` | `tests/render-core-identity.test.js` | V2-R1 spec |
| FR-024, FR-047 | OBJ-01 | WF-27 | — | `docs/v2-status-2026-12-01.md` |
| FR-026 | OBJ-01 | WF-C15 | — | V2-R1 spec |
| FR-040, FR-041 | OBJ-01 | WF-14, WF-21, WF-26 | — | Q-07 |
| FR-042..FR-045, FR-048 | OBJ-01, OBJ-03 | WF-26; `src/wf26/select-slots.js` | `tests/wf26-results-mode.test.js`, `tests/wf26-scoped-reads.test.js` | `docs/v2-status-2026-12-01.md` |
| FR-046, FR-049 | OBJ-01, OBJ-04 | WF-22, WF-23 | `TMP-WF-23-retry-loop-test` (archived mock) | — |
| FR-060 | OBJ-02 | WF-06; `src/wf06/normalize-api-batch.js`; `scripts/wf06_backfill.py` | `tests/wf06-retire-obsolete.test.js` | `docs/v2-status-2026-12-01.md` |
| FR-061 | OBJ-02 | WF-C13; `src/c13/`; `scripts/build_c13_*.py` | `tests/c13-refactor.test.js`, `tests/c13-fixture-window.test.js` | `docs/live-data-sync-review.md` |
| FR-062 | OBJ-02 | WF-26 | `tests/fixture-rescheduling.test.js` | ADR-01; `02-root-cause-analysis.md` |
| FR-063, FR-064 | OBJ-04 | WF-25; Reconciliation `FIpjwZ05quz4dDjv`; `src/reconcile/decide.js` | `tests/reconcile-carousel.test.js` | `docs/fixture-rescheduling/09-reconciliation-report.md` |
| FR-065..FR-068 | OBJ-02, OBJ-04 | — | — | `06-implementation-tracker.md` |
| FR-080 | OBJ-04 | WF-C22; `src/c22/plan-retention.js`; `scripts/pipeline_retention_dryrun.py` | — | `docs/v2-status-2026-12-01.md` §Pipeline retention |
| FR-081 | OBJ-04 | WF-C23; `scripts/football_storage.py` | — | same, §Football data |
| FR-082, FR-083 | OBJ-04 | WF-C16, WF-C20 | — | `workflows/INDEX.md` |
| FR-100 | OBJ-05 | LR Dashboard `KEwNGBflhujgQSlC`; WF-C21 | — | — |
| FR-101..FR-104 | OBJ-04, OBJ-05 | WF-C01, WF-C02, WF-C05, WF-C12 | — | `docs/live-data-sync-review.md` |
| FR-105, FR-106 | OBJ-04 | `scripts/n8n_export.py`, `scripts/n8n_publish.py`, `scripts/live_data_health.py` | `tests/test_n8n_publish.py` | `docs/n8n-sync.md` |
| FR-120..FR-124 | OBJ-06 | V2-01/02/03/06, Q0–Q4, U1; `src/v2/` | `tests/v2-06.test.js` | `docs/v2-status-2026-12-01.md` |
| FR-125 | OBJ-06 | `src/v2r1/`, `src/render/night-pitch-core.js` | `tests/v2r1-*.test.js` | `docs/superpowers/specs/2026-12-03-v2-r1-renderer-design.md`, `docs/superpowers/plans/2026-12-03-v2-r1-renderer.md` |
| FR-126 | OBJ-06 | `src/v2m1/authorize.js`, `src/v2m1/validate-key.js` | `tests/v2m1-delivery.test.js` | V2-R1 spec |
| FR-127 | OBJ-06 | `src/v2r1/` | `tests/v2r1-upcoming-story.test.js` | `docs/v2-r1/*.jpg` |
| FR-128, FR-129 | OBJ-06 | V2 Insights reader `gXDwFS5JgvxvKrRS` (inactive) | — | Q-14 |
| BR-004 | OBJ-01 | `IG_DAILY_CAP` in `src/wf26/select-slots.js` | — | — |
| BR-015..BR-017 | OBJ-04 | `src/c22/plan-retention.js` | — | `docs/v2-status-2026-12-01.md` |
| BR-019, BR-022 | OBJ-04 | `scripts/n8n_publish.py` | `tests/test_n8n_publish.py` | `docs/n8n-sync.md` |

---

## 21. Relationship to the SAD and consolidated open questions

The companion `docs/SAD.md` describes how the requirements above are built. Use it for:

| Topic | SAD section |
|---|---|
| Repository and export state (unmerged branch, stale `activeVersion` blocks) | §1.4 |
| Components, workflow ids, schedules and timeouts | §4 |
| Runtime flows (ingestion, auto-publish, corrections and recovery, change delivery) | §5 |
| Data architecture and retention | §6 |
| Integrations and security, including the publishing kill switches | §7, §8 |
| Deployment, environments and test execution | §9 |
| Technical debt TD-01..TD-18 | §14 |
| Requirement → component traceability | §16 |

Open questions are tracked in two lists that must be read together: business questions **Q-01..Q-19** (section 17
of this BRD) and architectural questions **Q-A01..Q-A12** (SAD §15). Architectural questions found while writing the
SAD that also affect the business:

| SAD id | Question | Related BRD item |
|---|---|---|
| Q-A01, Q-A02 | n8n version, backing database, encryption and backups | Q-04, Q-12, NFR-008 |
| Q-A03 | Reverse proxy, TLS and VPS ownership | Q-04, CPL-06 |
| Q-A04 | Who has n8n access (unknown-actor deletions) | R-04, DR-05 |
| Q-A05 | Alert channel and on-call owner | Q-06, FR-103 |
| Q-A06 | Staging and G3 go/no-go criteria for the V2 cutover | Q-05, Q-14, R-16 |
| Q-A08 | Accept fixture inserts without the WF-C14 `FIXTURE_INSERT` lease (ADR-02 step 4 not implemented) | BR-012, R-06 |
| Q-A09 | Move the publishing kill switches into `16_settings` | FR-049 |
| Q-A10 | Retention of publication evidence beyond 7 days | Q-13, DR-01 |
| Q-A11 | Move image hosting off n8n | INT-04 |
