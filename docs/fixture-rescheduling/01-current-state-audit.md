# 01 — Current state audit (Phase A, read-only)

Audited 2026-11-28 through the n8n MCP connection (instance with 76 workflows). Nothing was written to n8n.

## Workflow inventory (verified IDs)

| WF | ID | Active | Published version | Draft differs from published |
|---|---|---|---|---|
| WF-03 Fixtures and Teams Sync | sqnauer7qMPaZ7Xt | yes | b219fed1-e1e4-49fb-a6d5-6fbd66f3663d | **yes**: draft 932ab78b-9fb4-452e-8be5-ee253e38e706 ("Discovery only - protect existing fixture snapshots") |
| WF-04 Live Fixture Discovery | BwjpcLDAqPokIYhC | yes | not yet read | unpublished saves 6–7h ago (per activity log) |
| WF-05 Status and Score Sync | rWkYmbvuBymdWscS | yes | b773995d-93c3-4f41-8c2c-af0469f3b565 | no (draft = published) |
| WF-06 Events | 1YrREa6kdbzKf0QT | yes | — | — |
| WF-07 Statistics | M5nwKHVrZRneZFU2 | yes | — | — |
| WF-08 Lineups | FAEiDaVRk6rX3qzy | yes | — | — |
| WF-10 Change Detection | MXX0rMH3hE3xHJUD | yes | published "Restore stable pre-match identifiers" (id to record) | — |
| WF-11 Classification | G74EsSFDn1wyNj5Y | yes | — | — |
| WF-12 Insights | NU3zhRpUnBKMNA9X | yes | — | — |
| WF-13 Draft Generation | 2LFhsGsrW0mX3n3u | yes | older than 0f983bcf… (to confirm) | **yes**: 4 unpublished versions today, latest 86513b40-fc23-41fe-8e29-8a72b950e5d8 |
| WF-14 Review and Approval | v6iPNPB9VON8O5GL | yes | — | — |
| WF-15 Content Staging | LKgAyqc4pJemncRS | yes | — | — |
| WF-16 Media Job Planner | m8fjlUyDYBvKx2Pi | yes | — | — |
| WF-17 Image Production | gMx3XqV3cyqAjYE1 | yes | — | — |
| WF-19 Media Registration | sVfUQgkvQs1irSX7 | yes | — | — |
| WF-20 Media Validation | fmwiSKrq4big85ah | yes | — | — |
| WF-21 Final Publication Review | iUUllHmfL4DAnzRw | yes | — | — |
| WF-22 Queue Builder | 03cqlJWwehdZojLJ | yes | — | — |
| WF-23 Instagram Adapter (LIVE) | JCxXytZxndbcb8zB | yes | — | — |
| WF-25 Publishing/Media Recovery | 3fZSoeHsXVEpYCtP | yes | — | — |
| WF-26 Auto-Publisher | qDHcbLEBfMu7UFWA | yes | b5c23fb2-5ad5-455b-803a-de0d9a7fe986 | — |
| WF-27 Standings Story | 2W1w5D7WBfVlAwac | yes | — | — |
| WF-35 Postponement Announcements | o0Uy6YxGuTcWcAYk | **no** (manual dry run) | — | — |
| WF-C03 API Gateway | sjSreZSBW1fwje7d | yes | — | — |
| WF-C11 Processing Job Manager | PXUzNM3S6Q25lnKL | yes | — | — |
| WF-C13 Source Correction Reconciliation | nBvagnzJMjpXBjLS | yes | — | — |
| WF-C14 Pipeline Lease Coordinator (CAS leases) | N0BXkwvuTWmuHomC | yes | — | — |
| WF-C15 Reviewed Media Delivery | 4ga1woWEM3un52Qx | yes | — | — |
| Dashboard (read only) | KEwNGBflhujgQSlC | yes | — | — |

"—" = not yet read in Phase A. Remaining reads are listed in the tracker.

## Data tables (verified IDs; full column lists in `audit/data-table-schemas.json`)

Brief-listed tables confirmed: 04_fixtures Aj3qo0erZYZh5cEF, 10_content_items OQu4zDblqa7iU46w,
11_media_assets IgytOGhcCMrzGabj, 12_publishing_queue uLmtugZdxiV2Dq1O, 13_publications O3O8yARWuWesw7PN,
15_system_logs wld3aQ3a36bDgSHu, 20_ai_content_drafts yhmyXTcpK2hvrAej, 02_competition_seasons HGcZY5GdMzcu7cDS,
19_match_insights 2lYRaLSXfIzZzAfE, fixture_schedule_history u4QMpYjJCAmtMJnx.

Discovered (were "unknown" in the brief): 05_match_events AJiefeycRN7rKKNX, 06_match_statistics DBeYlGzIjt2zVB1d,
07_lineups leIaTsvGiT2L3nxK, 17_match_changes fwKnszlOq7Z8VHlJ, 18_match_classifications 3Y5TDhzXen7VC7fM,
22_processing_jobs HLGQz63GOnHMpFIm (media jobs), 23_approval_history B0NtkaM1rsEMvFOP,
26_final_publication_reviews rntbeUfxtIy2kFpH, 27_media_blob_cache ULZPZLiQGDyMKlhs, 16_settings bZDqTPsDkxpNfFzk,
29_live_scores ScQlBqPgdpWndlC9.

Type notes: `fixture_id` is **string** in 04/05/06/07/10/29, **number** in 17/18/19/20 and fixture_schedule_history.
Any join must normalise with `String(...)`.

04_fixtures already has the revision columns from T02: original_kickoff_at, previous_kickoff_at, schedule_version,
reschedule_count, rescheduled_at, snapshot_version.

## WF-05 (published b773995d…) — T02 review

- Selection: rows whose stored kickoff differs from `raw_json.fixture.date`, NS/TBD within 7 days not synced for 6h,
  PST not synced for 6h, and near-kickoff/live rows. 80 regular + 20 PST per run, 20 IDs per request → ≤5 API calls
  per run; cron `25 1/5 * * * *` = every 5 minutes → **≤1,440 calls/day worst case**.
- Change detection compares `Date.parse` values (offset-safe). Previous kickoff comes from `raw_json` first, so a
  kickoff already overwritten by WF-03 is still detected.
- Writes are compare-and-swap on (row id, fixture_id, snapshot_version); "Confirm Records Saved" fails the run on any
  mismatch, so schedule history is written only after all fixture updates committed.
- Gaps: (1) missing provider fields become `''`/null (venue_name `''`), i.e. "missing" is written as "empty";
  (2) no durable downstream reprocessing request — downstream must rediscover changes by scanning;
  (3) fixtures stored >7 days out are not refreshed by WF-05 at all (see root cause RC4).

## WF-03 — published vs draft

- **Published (b219fed1…)** upserts kickoff_at, timezone, venue, team names into **existing** 04_fixtures rows on every
  run (every 3h), without schedule_version/previous_kickoff_at. It is a second, un-versioned writer of schedule data.
- **Draft (932ab78b…)** adds "Read Existing Fixture IDs" (`returnAll` on the whole of 04_fixtures every run) and drops
  every known fixture from the batch. This removes the double writer but also removes WF-03 as the only source that
  looks at fixtures outside WF-05's 7-day window. Not safe to publish as is (RC4). Also not concurrency-safe: two
  overlapping runs (WF-03 + WF-04) can both insert the same new fixture_id, because Data Table upsert is not a unique
  constraint.
