# 06 — Implementation tracker

Progress counts only verified work. Implementation 0/15 · Testing 0/15 · Deployment 0/15 · Production verification 0/15.

| ID | Task | Status | Evidence / next step |
|---|---|---|---|
| A | Audit and backup | **In progress** | Inventory, schemas, WF-03/WF-05 review, regression evidence done. Still to read: WF-04, 06–08, 10–17, 19–23, 25–27, C11/C13/C14, dashboard. Backups (workflow exports + table snapshots) not taken yet. |
| T01 | Stable identifiers | Audit started | Pilot drafts 4744–4746 and _STALE drafts 1592/1593 found. WF-10 published version still to be read to confirm no date keys remain. |
| T02 | Fixture sync | Reviewed, not regression-tested | WF-05 logic reviewed (see 01). Gaps: empty-vs-missing fields, no durable reprocess request, 7-day window (RC4). |
| T03 | Single writer | Design needed | WF-03 draft unsafe to publish as is (RC4, no concurrency guarantee). WF-04 draft not yet read. |
| T04–T15 | | Pending | — |

## Blockers needing a decision
1. **Production writes.** Every repair and every workflow publish touches the live instance that posts to the real
   Instagram account. Approval is required before any save/publish, per the brief.
2. **No isolated test environment.** There is no staging n8n instance or test Instagram account listed. Integration
   tests (T15) need either one, or test runs restricted to dry-run paths on production with is_test data.

## Update 2026-11-28 — first changes saved to n8n (drafts, not published)

| Workflow | New draft version | Published version (unchanged) | Change |
|---|---|---|---|
| WF-13 2LFhsGsrW0mX3n3u | d6a37e08-5782-4c35-a1f5-dc843495c5fb | fc967b92-ac05-4c0d-89fd-63c8257044e9 | T05/T06: `Find Rescheduled Drafts` reopens the existing pre-match draft on the same key when kickoff or venue changes; old queue/publication rows no longer block; only `PUBLISHING` blocks; pilot/_STALE keys ignored. `Insert Draft Records` writes `content_version = old + 1` on regeneration. Builds on the earlier unpublished drafts (same-key retire, upsert, saved-count check). |
| WF-26 qDHcbLEBfMu7UFWA | f7284d11-19cc-47d9-b631-c6e90fe8e98b | b5c23fb2-5ad5-455b-803a-de0d9a7fe986 | T13: pre-match "already published" = fixture + announced kickoff, read from the immutable queue `content_snapshot`; an old schedule's post no longer blocks the current revision. Results path unchanged. |

Verified: stored node code is byte-identical to `src/` (sha256), published versions unchanged.
Tests: `node tests/fixture-rescheduling.test.js` 16/16 (incl. a test that reproduces the bug on the current
published WF-26 code), `node tests/wf13-version-expression.test.js` 4/4.
Downstream checked (read-only) for version-awareness: WF-14 (approval key includes version), WF-15 (stages
`CONTENT_<draft>_v<n>`), WF-16 (job key `IMAGE_DRAFT_<row>_V<n>`), WF-21, WF-22 (keys by media/sha).

Not done yet:
- Production replay of old vs new WF-26 selection on a real run's inputs (MCP response too large; needs paging).
- Publishing (needs approval). Order: WF-26 first, then WF-13. Rollback: publish the previous version ids above.
- WF-16 looks up content by draft_key (last row wins); safe while ids are ascending, should key by content_id.
- WF-05: postponed (PST) rows are refreshed only every 6h; likely why the Saudi fixtures were not upcoming
  candidates at 12:15Z on 28 Nov. Proposed: 1h for PST (≤1 extra API call per run).
- Carousel child queue rows stuck at QUEUED (RC3) and the pilot drafts 4744–4746: reconciliation (T14).
- T03 single writer (WF-03/WF-04 drafts) — design still open, not safe to publish.

## Production replay — 2026-11-28 20:45Z (execution 1071440, read-only workflow NsXU2YxE3cpKZWKw)

Live reads of 04_fixtures, 20_ai_content_drafts, 12_publishing_queue, 13_publications; old (published) vs new (draft)
WF-26 eligibility at 18 clock times (now, and every hour 2026-11-29 05:00Z–21:00Z).
Result: **0 of 18 times differ.** Upcoming candidates tomorrow peak at 20 (11:00Z), identical in both; results identical.
Meaning: on today's data the new code selects exactly what the old one does (no extra or duplicate posts). It only
diverges once WF-13 regenerates a rescheduled draft, which is the intended fix (covered by local tests).

## Production deployment — 2026-11-28 (approved by owner: "All confirmed")

| Workflow | Published version | Previous (rollback) |
|---|---|---|
| WF-26 qDHcbLEBfMu7UFWA | f7284d11-19cc-47d9-b631-c6e90fe8e98b | b5c23fb2-5ad5-455b-803a-de0d9a7fe986 |
| WF-13 2LFhsGsrW0mX3n3u | d6a37e08-5782-4c35-a1f5-dc843495c5fb | fc967b92-ac05-4c0d-89fd-63c8257044e9 |
| WF-05 rWkYmbvuBymdWscS | d191b6af-a33b-42fb-ad7a-d84f0082b6de (PST refresh 6h → 1h; diff verified: one constant) | b773995d-93c3-4f41-8c2c-af0469f3b565 |

### T14 data repair (execution 1071559, one-shot workflow fGfH21NVgGRk0VpS, inactive)
- Queue rows 293, 347, 348 (`QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_1603085_20261106`, `…1603082_20261107`,
  `…1603081_20261107`): QUEUED → PUBLISHED, `published_at` = parent carousel time, `details_json.reconciliation`
  records parent publication 151 / 167, post ids and URLs. Compare-and-swap on id + queue_id + status + updated_at.
- Drafts 4744, 4745, 4746 (pilot date-based keys, never approved/queued/published): generation_status → SUPERSEDED,
  `details_json.reconciliation` names the canonical stable key. Compare-and-swap on id + key + PENDING + COMPLETED.
- No deletes, no identifier changes. 3/3 and 3/3 saved.

### Still open
- Post-deploy monitoring of WF-26/WF-13/WF-05 runs.
- T03 single writer (WF-03/WF-04 drafts unpublished), T04 lineups/stats revalidation, WF-16 content lookup by
  content_id, global T14 audit across all competitions, dashboard and logging items.

## T03 single writer — built as drafts 2026-11-28 21:07Z (not published)

- New table `fixture_refresh_requests` (gBNLoYPWV2Eq9Vys): fixture_id, competition_id, season_year, reason,
  provider_kickoff_at, stored_kickoff_at, requested_by, requested_at, request_status (PENDING/DONE/SKIPPED),
  completed_at, completed_by_execution. Empty.
- WF-03 draft: inserts NEW fixtures only (single inserter; runs cannot overlap: every 3h, 10 min timeout); known
  fixtures with a different provider kickoff/status/venue → PENDING refresh request. Never writes an existing row.
- WF-04 draft: no writes to 04_fixtures; refresh requests only; unknown fixtures reported as `not_yet_stored`.
- WF-05 draft 4c8ecc59-faa4-43e5-8734-05ce26da5663: requested fixtures first (≤20, oldest first) whatever their
  stored date; closes requests DONE/SKIPPED with CAS (id, requested_at, PENDING) after all fixture updates confirmed.
  Diff vs live d191b6af verified (1 node rewritten, 3 nodes added, rewiring). With an empty table: same selection.
- Tests: tests/t03.test.js 11/11, tests/wf03-normalize.test.js, tests/wf04-normalize.test.js, tests/wf05-t03.test.js.
- Why not the WF-C14 lease: its resource list is fixed and expired-lease takeover is not single-winner (two callers can
  both CAS a RUNNING row). Making WF-03 the only inserter avoids needing a lock at all.
- Publish order when approved: WF-05, then WF-03, then WF-04. Rollback: WF-05 d191b6af, WF-03 b219fed1, WF-04 f6f08654.

## Incident note 2026-11-28 ~20:59–21:01Z
n8n stopped serving (MCP Bad Gateway, no executions started 20:58:41–21:01:24). Runs in flight were cut off and logged
by WF-C02: WF-06 1071650, WF-C21 1071665 (and WF-10 1071662). WF-26's 21:00 tick was missed. Cause not visible from MCP.

## Post-deploy monitoring
- WF-05 d191b6af: runs 1071536 (20:51), 1071629 (20:56), 1071674 (21:01) — success.
- WF-13 d6a37e08: run 1071598 (20:54) — success; Find Rescheduled Drafts found 0; 7/7 new drafts confirmed.
- WF-26 f7284d11: 21:00 tick missed (n8n outage, see incident note). Run 1071921 (21:15) — success: 0 upcoming
  (none in window), 1 result selected (fixture 1557484, catch-up), WF-22 new_rows 0, no container, no publication.
- Pre-existing, not caused by this change: queue row 1187 `QUEUE_FINAL_FINAL_MATCH_RESULTS_EN_1557484_FT` is UNKNOWN
  (`PROVIDER_RESULT_RECONCILIATION_REQUIRED`) since WF-23 failure 1067981 at 17:48Z. WF-26 re-selects it every run,
  WF-22 skips UNKNOWN rows, so nothing is posted. Needs Instagram-side reconciliation (was it published?) before any retry.

## 2026-12-01 — WF-13 read shrink published; publishing health check

- WF-13 98c2cdb1 published (rollback d6a37e08): "Read Reschedule Queue" filtered to PUBLISHING (the only status
  "Find Rescheduled Drafts" uses) and the unused full "Read Reschedule Publications" removed. Node code unchanged.
- Publishing health since the WF-23 fix (Nov 30 20:51Z): 5 posts published (3 results 20:51–22:20Z, standings
  stories 135 at 22:24Z and 140 at 23:08Z). Gap before the fix: Nov 29 22:23Z → Nov 30 20:51Z (no posts).
- WF-23: 3 errors in the retained window — two "invalid syntax" at 20:46–20:47Z (during the fix), one story
  container rejected at 22:08Z ("Only photo or video can be accepted as media type"); the later stories published.
- WF-26: 42/43 runs OK; 1 crash at 23:00Z = out of memory in "Read Existing Queue" after full reads of 04_fixtures
  (26 MB) and AI drafts (13.7 MB). Run lock was released correctly afterwards; latest run: identity verified, quota
  5/50, nothing due in the morning window.
- Missed during the gap: the Nov 30 daily-upcoming rows 1244–1246 stayed QUEUED (matches already played; not
  republished — no duplicate risk). Two more UNKNOWN rows from the gap (1233, 1243: PROVIDER_RESULT_RECONCILIATION_REQUIRED).

## 2026-12-01 — WF-26 scoped reads (OOM fix) published 49aa9cca (rollback 677ac86d)

Cause: run 1131223 (2026-11-30 23:00Z) crashed out of memory in "Read Existing Queue" after reading every completed
AI draft (~4,500 rows, 13.7 MB), and WF-26 also read the whole queue and publications tables every 15 minutes.
Change (`scripts/build_wf26_scoped_reads.py`): drafts, queue rows and publications are looked up only for the fixtures
in the selector's window (drafts by fixture_id; queue/publications by draft_key LIKE '%_<fixture>_%'). Duplicate
protection does not depend on those lookups alone: every queue row created and every publication made in the last
7 days is always loaded too. The old node names are now Code nodes merging these reads, so the selector, "Prepare
Final Media Approvals" and "Build Publication Records" are unchanged. The selector's story-tracker lookup (queue row ids
1-8) never matched anything in this table (story rows are 501-507), so nothing is lost.
Evidence: `tests/wf26-scoped-reads.test.js <drafts> <pubq> <wf05snap>` replays the real selector hourly from Nov 26 to
Dec 2 (151 points, 39 with selected slots) — output identical to full reads, and every queue id of a window fixture
is still present for "already queued". First live run 1138995 (06:45Z): success in 10 s, execution 2.7 MB; read 30
drafts, 212 queue rows, 99 publications (the replay predicted 30/212/99); nothing due.
Remaining large read in WF-26: "Refresh Queued Rows Before Publish" loads all 520 QUEUED rows (stale ones; item 4).
