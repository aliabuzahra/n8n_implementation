# 05 — Architecture decisions

## ADR-01 Revision = `content_version`, identity = existing keys (T05/T06/T13) — implemented
Draft, approval, content, media job and queue already carry `content_version`. A reschedule increments it on the
same `draft_key`. Approval keys (`REVIEW_<draft>_v<n>_<request>`), content ids (`CONTENT_<draft>_v<n>`) and media job
keys (`IMAGE_DRAFT_<row>_V<n>`) are version-scoped by the existing design, so the old revision's evidence is never
rewritten. Publication eligibility compares fixture + announced kickoff from the immutable queue snapshot.

## ADR-02 Single writer for 04_fixtures (T03) — proposed, not deployed
Facts:
- Data Table upsert is not a unique constraint; two concurrent upserts of a new `fixture_id` can both insert.
- WF-05 already updates existing rows with compare-and-swap on (`id`, `fixture_id`, `snapshot_version`).
- WF-C14 provides persistent single-winner CAS leases (used by WF-16, WF-21, WF-22).

Decision:
1. **Existing rows: WF-05 is the only writer.** WF-03 and WF-04 never write an existing fixture row.
2. **Refresh requests instead of writes.** When WF-03/WF-04 see a known fixture whose provider kickoff, status or venue
   differs from the stored authoritative snapshot (`raw_json`), they upsert a row in a new table
   `fixture_refresh_requests` keyed by `fixture_id` (status `PENDING`, `requested_at`). This closes the 7-day window
   hole (RC4): the request is processed whatever the stored kickoff date is.
3. **WF-05 consumes requests first** (up to 20 per run, inside its existing 100-fixture / 5-call budget), and after the
   fixture update is confirmed marks the request `DONE` with CAS on (`id`, `requested_at`). A request re-submitted
   meanwhile has a newer `requested_at`, so the CAS misses and it is processed again: no lost requests, at worst one
   extra API call. Requests for fixtures outside enabled seasons are marked `SKIPPED`.
4. **New fixtures are inserted only under the WF-C14 lease** `FIXTURE_INSERT`; inside the lease the writer re-reads
   existing ids and inserts only missing ones. Lease busy → skip this run (WF-03 every 3h, WF-04 every 2 min retry).
   If WF-C14 cannot take a new resource name without a change, deployment of this step is blocked until approved.

Quota: no new API calls in WF-03/WF-04 (they already fetch these fixtures). WF-05 spends part of its existing
budget on requested fixtures first.

## ADR-03 Postponed refresh cadence — implemented
PST rows re-checked hourly (was 6h). ≤20 PST per run, inside the existing batch.
