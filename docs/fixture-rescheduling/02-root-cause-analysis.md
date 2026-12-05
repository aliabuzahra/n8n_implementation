# 02 — Root cause analysis (evidence from production, 2026-11-28)

Regression fixtures 1603081, 1603082, 1603085 (Saudi Pro League, competition 307).

## What happened

| Fixture | Old kickoff in content | Actual kickoff (API, stored) | Old upcoming post | Upcoming post for 28 Nov | Result post |
|---|---|---|---|---|---|
| 1603085 | 2026-11-05 20:00 +03 | 2026-11-28 12:15Z | **Published** 2026-11-06 in carousel DfZZsPljNYE (fixtures 1603084, 1603085, 1603086) | **Not published**: pilot draft `…1603085_20261128T121500Z…` PENDING | Published 14:32Z (DgSekFdDKOf) |
| 1603082 | 2026-11-07 17:30 +03 | 2026-11-28 14:20Z | **Published** 2026-11-07 in carousel Dfb3ujdjJAN (1603083, 1603082, 1603081) | **Not published** (pilot draft PENDING) | Published 16:32Z (DgSsRQoDA6i) |
| 1603081 | 2026-11-07 20:30 +03 | 2026-11-28 17:30Z | **Published** 2026-11-07 in the same carousel | **Not published** (pilot draft PENDING) | Published 19:59Z (DgTDsLUFp0I) |

So followers saw upcoming posts with the old dates, then no upcoming post for the real date, then the result.

## Root causes

**RC1 — Existence-only processing downstream of the fixture.** The stable draft
`DRAFT_INSIGHT_CLASS_PRE_MATCH_<fixture>_INSTAGRAM_en` already existed, APPROVED and COMPLETED with the old kickoff.
Generation treats "key exists" as "done", so the reschedule never produced new content. Evidence: drafts 1596, 1987,
1988 still carry the 5/7 November kickoff text.

**RC2 — The pilot worked around RC1 by changing identity, and stalled at approval.** WF-10's temporary date-based keys
created drafts 4744–4746 (`…_20261128T…Z_…`), which stayed PENDING, so nothing reached the queue. Earlier attempts
left `…_STALE_20261104` drafts (1592, 1593, SUPERSEDED). Changing keys forks the lifecycle instead of reopening it;
the fix is revision-aware reprocessing on the existing keys (T05/T06), and approval bound to a revision (T07).

**RC3 — Carousel child queue rows never record their publication.** The three old upcoming queue rows
(`QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_1603085_20261106`, `…1603082_20261107`, `…1603081_20261107`) are still
`QUEUED`, `published_at` null, with a FINISHED carousel-item container — although the carousel that contains them was
published and verified. Evidence of publication exists only in the parent's `13_publications.raw_json.fixture_ids`.
Any logic that reads the child row (status QUEUED, no publication row) concludes "not published". These rows are a
hazard: they must never be re-sent, and they are evidence that must not be rewritten.

**RC4 — Refresh coverage hole for far-future fixtures.** WF-05 refreshes only rows whose *stored* kickoff is within 7
days. Published WF-03 covers the gap by overwriting kickoff (un-versioned); WF-03's draft removes that, after which a
fixture stored 10 days out but moved to 2 days out is not seen until its stale date enters the window — after the
match. The T03 design must have WF-03/WF-04 submit refresh requests for known fixtures whose provider date differs,
and WF-05 consume them.

**RC5 — Revision history started after the fact.** All three fixtures show `schedule_version = 1`,
`reschedule_count = 0`, `original_kickoff_at` = the new date: the reschedule had already been absorbed into
`raw_json` before the T02 columns existed. Reconciliation must not rely on 04_fixtures alone for older reschedules;
content snapshots (draft caption, queue `content_snapshot`) hold the old kickoff evidence.
