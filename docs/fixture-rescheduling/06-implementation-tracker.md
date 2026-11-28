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
