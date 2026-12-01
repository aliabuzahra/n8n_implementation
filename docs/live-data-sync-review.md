# Live football data sync — review (2026-12-01)

**Verdict: the data is correct but the sync is slow and starves the server.** WF-01 (competition catalog) never
finishes, WF-03 and WF-09 spend 7–8 minutes each rewriting unchanged rows and start at the same minute, and that
load is when short workflows (WF-06, WF-07, WF-10) hit their 110 s limit. API use is low (~790 of 7,500 calls a day).

Evidence: published versions in `workflows/` (exported 2026-12-01), and every run n8n still keeps
(2026-11-30 18:06 → 2026-12-01 04:21 UTC, about 10 hours: n8n prunes older run records).

## The workflows

| Workflow | Runs | Calls API | Reads | Writes | Last ~10 h | Time per run (p50 / p95 / limit) |
| --- | --- | --- | --- | --- | --- | --- |
| WF-01 Competition catalog | daily 01:00 KSA | `leagues` | – | 01_competitions upsert (1,254 rows) | 1 run, **cancelled at 600 s** | 600 / 600 / 600 s |
| WF-02 Selected seasons | sub-workflow | – | 02_competition_seasons (all) | – | called by every sync | – |
| WF-03 Fixtures + teams | every 3 h at :00 | `fixtures` × 19 seasons | – | 03_teams, 04_fixtures upsert | 3 runs, all OK | 467 / 510 / 600 s |
| WF-04 Live fixtures | every 5 min | `fixtures?live=all` | – | 04_fixtures upsert | 123 runs, 1 error | 8 / 32 / 110 s |
| WF-05 Status and score | every 5 min | `fixtures?ids=` ≤ 5 × 20 | 04_fixtures (all) | 04_fixtures update (CAS), schedule history | 123 runs, 1 cut off | 11 / 46 / 110 s |
| WF-06 Events | every 5 min | none (uses WF-05 snapshot) | 04_fixtures, 05_match_events | 05_match_events; calls WF-C13 | 124 runs, **7 cut off** | 47 / 110 / 110 s |
| WF-07 Statistics | every 15 min | none | 04_fixtures, 06_match_statistics | 06_match_statistics | 41 runs, 2 cut off | 11 / 110 / 110 s |
| WF-08 Lineups | every 15 min | none | 04_fixtures, 07_lineups | 07_lineups | 42 runs, all OK | 22 / 66 / 110 s |
| WF-09 Standings | every 3 h at :00 | `standings` × 13 seasons | – | 08_standings upsert | 3 runs, all OK | 442 / 447 / 600 s |
| WF-C03 API gateway | sub-workflow | the only API caller | – | – | 334 calls, 0 errors | 1 / 4 s |
| WF-C13 Source corrections | sub-workflow (WF-06, WF-15, WF-22) | – | **8 tables in full** | 6 tables (CAS) | 98 runs | 16 / 29 s |
| WF-C21 Live scores (dashboard) | every 2 min | – | 04_fixtures (today/tomorrow), 29_live_scores | 29_live_scores (changed rows only) | 307 runs, all OK | 0 / 13 s |

API-Football use: 334 gateway calls in ~10.2 h ≈ **790 a day (about 11 % of the 7,500 plan)**. Room for more
frequent refreshes if they are needed.

## Findings, most important first

1. **WF-01 never completes.** It fetches 1,254 competitions in 3 s, then upserts them one row at a time in one
   node; the run is cancelled at its 600 s limit, so `01_competitions` is not being refreshed.
2. **WF-03 and WF-09 rewrite unchanged rows.** WF-03's last run: 315 s upserting `03_teams` (9 batches) and 88 s
   upserting `04_fixtures`, against 33 s of API calls. WF-09: 392 s upserting `08_standings`, 26 s of API calls.
   Teams almost never change and standings change after matches only.
3. **They start together and slow everything else.** Both run at `0 */3` (Riyadh). The cancelled WF-06 runs
   (01:03 and 01:08 UTC) spent 42 s on a step that normally takes under 1 s. WF-06, WF-07, WF-10 and WF-05 together
   had 13 runs cut off at 110 s in 10 hours; the two n8n outages on 2026-11-28 also hit these workflows.
4. **WF-C13 reads eight whole tables per call** (fixtures with raw API JSON, events, content items, queue, changes,
   classifications, insights, drafts) and is called about 235 times a day. It is the largest repeated read on the
   instance.
5. **WF-05 reads all of `04_fixtures` every 5 minutes** (with `raw_json`) to choose at most 100 fixtures.
6. **No run log.** "Write Start Log" and "Write Completion Log" are disabled in every sync workflow, and n8n keeps
   run records for only ~10 hours, so nothing records yesterday's runs, counts or deferrals.
7. **Descriptions are out of date.** WF-04, WF-05 and WF-06 say "every 2 minutes" (they run every 5); WF-07 and WF-08
   run every 15. WF-01, WF-02, WF-09, WF-C01 and WF-C13 have unpublished drafts that only add a description note.
8. **Single-writer work pending.** WF-03 and WF-04 still write kickoff/venue into existing fixtures; the T03 drafts
   (refresh requests, WF-05 as the only writer) are built but not published.

## Recommended changes

| # | Change | Effect | Risk |
| --- | --- | --- | --- |
| 1 | WF-01, WF-03, WF-09: read the table once, write only rows that changed (update by id), insert only new ones | Runs drop from 7–10 min to well under 1 min; WF-01 completes again | Low: same data, fewer writes |
| 2 | Move WF-09 to `30 */3` so it never overlaps WF-03 | Removes the 3-hourly overload | Very low |
| 3 | WF-C13: read only rows touched since its last run (or only the fixtures it is reconciling) | Removes the biggest repeated read | Medium: test with the replay approach first |
| 4 | WF-05: read only fixtures in its window plus refresh requests (with T03) | Smaller read every 5 min | Low |
| 5 | Re-enable the completion log (one row per run: counts, deferrals, API calls) | A run history beyond 10 h | Very low |
| 6 | Publish T03 (WF-05 → WF-03 → WF-04) after change 1, so WF-03 is fast first | One writer per fixture row | Medium: drafts tested |
| 7 | Fix the schedule text in descriptions; publish the description-only drafts | Accurate docs | None |

All changes go through `scripts/n8n_publish.py` (draft, diff, publish with rollback id).

## Deployed 2026-12-01 (changes 1, 2 and 6)

Owner approval: "Both" (changes 1 and 2), T03 approved earlier. Shared change filter: `src/sync/changed-rows.lib.js`
(tests: `tests/sync-keep-changed.test.js`, `tests/wf03-teams-keep-changed.test.js`). `last_synced_at` is not compared.
WF-09 always writes one heartbeat row per competition/season/group so `max(last_synced_at)` per group still means
"provider table fetched at" (the V2-03 Standings Planner relies on it). WF-03 compares only `team_name` and `logo_url`
(its `raw_json` is the fixture team snippet, which changes with every match).

| Workflow | Published version | Rollback to | Verified run |
| --- | --- | --- | --- |
| WF-01 | 0dc2c8bc | e66479c3 | 1137753: 11 s (was cancelled at 600 s); 1,254 rows compared, 0 written |
| WF-09 (+ cron `30 */3`) | c932b967 | 8a267bee | 1137633: 65 s (was 442 s); 324 compared, 35 heartbeat rows written |
| WF-05 T03 | 4c8ecc59 | d191b6af | 1137680: success, ran the new graph |
| WF-03 T03 + teams filter | bd8efb21 | b219fed1 | 1138221: 56 s (was 467–510 s); 161 fixtures seen, 0 new, 0 refresh requests, 210 teams compared, 0 written |
| WF-05 change 4: windowed reads | cc578589 | 4c8ecc59 | 1137925: reads 216 of 840 rows; execution 2.9 MB; same workload as the full read in 11 replayed scenarios (`tests/wf05-windowed-reads.test.js <snapshot>`) |
| WF-04 T03 + windowed read | 26316de7 | f6f08654 | 1137981: success, reads 192 of 840 rows |
| WF-C13 change 3: fixtures synced in the last 7 days | d94e58d0 | 46598253 | 1138100: 266 of 840 fixtures, same withdrawals (`tests/c13-fixture-window.test.js`) |

Rollback: `python3 scripts/n8n_publish.py rollback <id> <version> --yes`, then re-publish that version with MCP
`publish_workflow` (see docs/n8n-sync.md) and `verify`.

WF-05 now reads four small sets instead of the whole 04_fixtures table: kickoff window (now-4d onward), PST rows, rows
without raw_json (24 legacy rows from Nov 3-4, kept so behaviour is unchanged), and the fixtures of PENDING refresh
requests. A Code node keeps the old name "Read Stored Fixtures", so the three nodes that use it are unchanged.
WF-04 reads the window + PST rows; anything else it sees live is planned as new and goes through the fixture_id-keyed
upsert, so it cannot create a duplicate row. T03 is now complete: WF-05 is the only writer of existing fixture rows.

WF-C13 note: it is already called only when something changed (86 calls 18:57–01:47Z during matches, none in the
following 4 h), so the "flag" design (option a) is not needed. The fixture read was the safe saving; the other seven
reads stay full because withdrawals propagate through already-withdrawn ancestors.
Completion logs (change 5) are deliberately disabled in every sync workflow; left off pending the owner's decision.
Descriptions (change 7): schedules in every live-data description match the triggers.

## Combined check 2026-12-01 06:05Z — `python3 scripts/live_data_health.py 3`

| wf | runs | ok | err | other | p50 s | max s | latest run on published graph |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WF-01 | 1 | 1 | 0 | 0 | 11 | 11 | yes (0dc2c8bc) |
| WF-03 | 1 | 1 | 0 | 0 | 56 | 56 | yes (bd8efb21) |
| WF-04 | 36 | 36 | 0 | 0 | 9 | 34 | yes (26316de7) |
| WF-05 | 37 | 37 | 0 | 0 | 8 | 57 | yes (cc578589) |
| WF-06 | 36 | 35 | 0 | 1 | 2 | 111 | yes — the 1 cut-off (05:52:47Z) overlapped my manual WF-C13 test run |
| WF-07 | 12 | 12 | 0 | 0 | 2 | 58 | yes |
| WF-08 | 12 | 12 | 0 | 0 | 21 | 33 | yes |
| WF-09 | 2 | 2 | 0 | 0 | 214* | 214* | yes (c932b967) — *includes the 05:05 run on the old graph; the new graph takes 65 s |
| WF-10 | 36 | 36 | 0 | 0 | 7 | 65 | yes |
| WF-C13 | 1 | 1 | 0 | 0 | 72 | 72 | yes (d94e58d0) |
| WF-C21 | 90 | 90 | 0 | 0 | 0 | 22 | yes |

## WF-C13 review and refactor (2026-12-01) — published ca7038c6 (owner: "Publish it")

### Review findings
1. **Reads 7 full tables per call (~50 MB + fixtures)** although almost nothing is bad: 0 of 10,863 events are
   non-current, 10 of 4,528 changes are WITHDRAWN. Each successful run also stored its whole input as execution data
   (`saveDataSuccessExecution: all`): ~58 MB per run.
2. **Queue rows can be cancelled mid-publish.** Every queue row linked to a bad source except PUBLISHED/CANCELED was
   set to CANCELED — including PUBLISHING, CHECKING and UNKNOWN (outcome not known; the post may be live), and rows
   under an active claim. That hides a possibly-live post from the queue.
3. **No compare-and-set on withdrawals.** Updates matched id + key (the key condition was duplicated), not the status
   the planner saw, so a row that changed status in between (e.g. QUEUED → PUBLISHING) was still overwritten.
4. The result did not show how many withdrawals were actually applied.

### Refactor
- Root reads only: non-current events, WITHDRAWN changes, changes of non-current events (by key), open FULLTIME changes
  (the only ones `obsoleteFinal()` can flag), fixtures synced in the last 7 days.
- Descendants fetched by key along the planner's own links (change → classification → insight → draft → content →
  queue, including the classification-only and content-only paths).
- The planner is the original code (`src/c13/plan-original.js`) fed through `src/c13/scoped-sources.js`, so each
  decision is unchanged for every row that can be bad.
- Queue guard: PUBLISHING / CHECKING / UNKNOWN or active claim → `needs_review` (run logged as WARN), never cancelled.
- CAS: each withdrawal also requires the status the planner saw; `applied` counts and a "retried next run" note in
  the result.
- Build: `scripts/build_c13_refactor.py` (from `backups/2026-12-01/c13-original.json`).

### Evidence
- `tests/c13-refactor.test.js <c13 dir> <wf05snap.json>`: simulates the new chain node by node against a live snapshot
  of all 7 tables → identical withdrawals, 683 of 31,780 rows loaded; synthetic cases for every root cause and path
  → identical, plus 3 in-flight queue rows held for review.
- Manual run on n8n 1138415 (draft): success in 19 s (was 72 s), execution 6.6 MB (was 58 MB), 0 withdrawals, as expected.
- Rollback after publishing: version d94e58d0 (fixture window only) or 46598253 (original).
