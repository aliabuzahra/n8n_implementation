# Solution Architecture Document — Leagues Roundup automated football publishing (n8n_implementation)

## 0. Document control

| Field | Value |
|---|---|
| Document | Solution Architecture Document (SAD) |
| Project | `n8n_implementation` — "Leagues Roundup" (LR) automated football-to-Instagram pipeline on n8n |
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | **Draft**. Not reviewed or approved by the business owner |
| Source | Reverse-engineered from the repository (read-only). The content is on the unmerged branch `origin/claude/vigilant-maxwell-i0q276` (58 commits ahead of `main`). `main` holds only a stub `README.md`. Architecture facts were checked against the workflow exports, `src/`, `scripts/`, `tests/` and `docs/` on that branch. |
| Author | Engineering agent (Claude), on behalf of the repository owner |
| Approver | TBD (BRD Q-01) |
| Companion | `docs/BRD.md` (requirements: FR-xxx, BR-xxx, NFR-xxx; business open questions Q-01..Q-19 in BRD §17; BRD §21 maps BRD topics to SAD sections) |

**Reading note.** All file paths in this document are relative to the root of branch
`origin/claude/vigilant-maxwell-i0q276`, **not** `main`, unless they say otherwise. Workflow ids such as
`qDHcbLEBfMu7UFWA` are n8n workflow ids. The export of each workflow is `workflows/<name>__<id>.json`. "Verified" means
the claim was checked against the code or export for this document. "Docs" means it comes from a dated status log in
`docs/` and was not re-measured. "Inferred" means it is the author's reading and is not stated anywhere in the repo.

**Change log**

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-03 | First draft, reverse-engineered from the repository |

**Existing architecture material this SAD links to (not duplicated):**

| Document | Content |
|---|---|
| `docs/fixture-rescheduling/05-architecture-decisions.md` | ADR-01..ADR-03 |
| `docs/fixture-rescheduling/01-current-state-audit.md`, `02-root-cause-analysis.md`, `09-reconciliation-report.md` | Audit of the V1 pipeline, the reschedule root cause and the reconciliation report |
| `docs/fixture-rescheduling/audit/data-table-schemas.json` | Column schemas of 54 Data Tables, as read on 2026-11-28 |
| `docs/n8n-sync.md` | Runbook for syncing the repo and n8n (export, diff, push, publish, verify, rollback) |
| `docs/live-data-sync-review.md` | Ingestion review, timings and the deployment log |
| `docs/v2-status-2026-12-01.md` | Running status log for V2 and operations: incidents, deployments, decisions |
| `docs/superpowers/specs/2026-12-03-v2-r1-renderer-design.md`, `docs/superpowers/plans/2026-12-03-v2-r1-renderer.md` | V2-R1 renderer and V2-M1 delivery design and plan |
| `workflows/INDEX.md` | Generated workflow index (148 rows; it is stale and omits WF-C22 and WF-C23) |

---

## 1. Introduction and purpose

### 1.1 Purpose

This SAD describes how the Leagues Roundup system is built: its parts, how they talk to each other, where data lives,
how it is deployed and operated, and why it is built this way. It is meant for:
- the owner, to approve changes and the V1 → V2 cutover;
- engineers and agent sessions, who change workflows through the repo ⇄ n8n process;
- reviewers, who check that a change keeps the system's invariants (single writers, CAS, fail-closed publishing).

### 1.2 Scope

In scope: the live **V1** pipeline (46 active workflows, verified), the **V2** shadow pipeline (inactive), the V2-R1
renderer and V2-M1 delivery logic (code only), the repository tooling (`scripts/`, `src/`, `tests/`) and the single
production n8n host.
Out of scope: archived experiments (Snapchat WF-37..47, TikTok WF-24, Shotstack video WF-28..32/WF-40, OpenAI WF-C04,
Google News WF-34, WF-DEV-01..06). They are covered only where they affect security or tech debt.

### 1.3 System summary

A single self-hosted **n8n** instance runs scheduled workflows that pull football data from **API-Football**, store
it in **n8n Data Tables**, detect changes, build rule-based insights and English template captions (no AI), render
JPEG cards in pure JavaScript inside Code nodes, serve the images over a public n8n webhook, and publish to
**Instagram** through the Graph API (`graph.instagram.com/v26.0`). All workflows use the `Asia/Riyadh` time zone
(verified: all 46 active workflows). Workflows communicate only through Data Tables (polled by schedules) and through
synchronous sub-workflow calls (`executeWorkflow`).

### 1.4 Repository state (affects every section)

| Item | State |
|---|---|
| `main` / `origin/master` | Initial commit only (stub README). The default branch does **not** describe production. |
| `origin/claude/vigilant-maxwell-i0q276` | All content: 150 workflow JSON files plus `INDEX.md`, `src/` (40 JS files), `scripts/` (15 Python files), `tests/` (25 JS test files, 1 Python test file, plus harnesses and fixtures), `docs/`, `backups/`. No PR. |
| `origin/fix/fixture-rescheduling-end-to-end` | Strict ancestor of the branch above |
| Local checkout `/home/user/n8n_implementation` | Branch `claude/remaining-tasks-n3toi2` = `main`. Before this SAD and the BRD were written it had no uncommitted files and no stash. `docs/BRD.md` and `docs/SAD.md` were committed together on this branch, then pushed and proposed for `main` through a pull request. |
| Export freshness | The `activeVersion` blocks in the exports are **older than what the docs record as published**. Example: in WF-26 the export's draft is `ad0a5e2c…` and its `activeVersion` is `49aa9cca…`, but `docs/v2-status-2026-12-01.md` records `ad0a5e2c` as published on 2 Dec with `49aa9cca` as its rollback. Nineteen of the 46 active workflows carry an `activeVersion` block whose nodes differ from the exported draft (verified). For WF-02/14/19/20/21/25/C01 the only difference is the description sticky note. The other twelve (LR Dashboard, Provider Result Reconciliation, WF-01/03/04/06/07/09/13/26/36, WF-C13) differ in code or table ids. To know the true live state, re-export with `scripts/n8n_export.py` (see §14, TD-03). |

---

## 2. Architecture drivers

### 2.1 Key functional drivers (traced to the BRD)

| Driver | BRD ids | Architectural consequence |
|---|---|---|
| Fully automatic, timely publishing: previews 4 h before the first kickoff, results within 1 h of full time | FR-041..FR-045, BR-008, BR-009 | A 15-minute scheduler (WF-26) with time windows in `src/wf26/select-slots.js`. Auto-approval in the live path. |
| Never publish stale or corrected content | FR-022, FR-060..FR-062, BR-011, BR-014 | Versioned content keys (ADR-01), a single writer for fixtures (ADR-02), event retirement (WF-06), the withdrawal cascade (WF-C13) and eligibility based on an immutable snapshot |
| No duplicate Instagram posts, and recovery from ambiguous attempts | FR-046, FR-063, FR-064, BR-013 | Claim-protected two-phase adapter (WF-23) that never re-sends `media_publish`. UNKNOWN state, then WF-25 recovery and Provider Result Reconciliation. |
| Near-zero running cost | BR-003, FR-009, FR-004, FR-008 | Pure-JS rendering (no SaaS), template captions (no AI), an API gateway with an allowlist, and API gating |
| Platform quotas | BR-004, BR-005, NFR-004 | `IG_DAILY_CAP = 50` plus a live read of `content_publishing_limit`. V2 cap 45. API-Football plan of 7,500 calls a day. |
| Bounded storage on a single node | FR-080..FR-083, BR-015..BR-017 | Daily retention workflows switched by `16_settings` mode rows |
| Owner control over every production change | BR-019, FR-105 | Draft-first sync tooling, verify, recorded rollback version ids |
| Path to V2 without disrupting V1 | FR-120..FR-128, BR-018 | A separate V2 folder and tables, SHADOW mode, fail-closed kill switch, V2 media store and webhook of its own (V2-R1 spec approach أ) |

### 2.2 Quality attributes

| QA | Scenario / measure | Mechanism | Source |
|---|---|---|---|
| Correctness / integrity | A provider moves a kickoff. The old preview must not block the new one, and the stale post must not be republished. | ADR-01 version-scoped keys; eligibility compares fixture plus announced kickoff from the queue snapshot | ADR-01; `tests/fixture-rescheduling.test.js` |
| Idempotency | WF-23 times out after `media_publish`. There must be no second post. | Retry gates check the platform before re-sending; the attempt is marked UNKNOWN; reconciliation decides from Instagram evidence | WF-23 nodes "IG Call n Pre-Retry Platform Check"; `src/reconcile/decide.js` |
| Concurrency safety | Two runs overlap on the same rows | CAS on `id + status/updated_at/snapshot_version`, WF-C14 leases (5-minute TTL), WF-26 run lock in `16_settings` | WF-C14 description; WF-26 nodes "Read/Acquire/Release Run Lock" |
| Performance | 5-minute sync workflows finish within 110 s; batch jobs within 600–1800 s | `executionTimeout` per workflow, windowed and scoped reads, small batches | Verified in the exports (§11) |
| Cost efficiency | API use ≈ 510 calls a day (≈ 7 % of the plan) | Gating in `src/api-gating/*` | Docs, `docs/v2-status-2026-12-01.md` §Football API calls |
| Recoverability | A bad publish of a workflow | Draft-first push; rollback by re-publishing the previous version id; backups of pre-change exports | `docs/n8n-sync.md`; `backups/` |
| Security | A public image URL must leak nothing else | Unguessable keys, exact SHA-256, approval/source checks, 404 with no detail, `no-store` | WF-C15; `src/v2m1/authorize.js` |
| Operability | An operator can see the day's pipeline | Arabic RTL read-only dashboard | LR Dashboard `KEwNGBflhujgQSlC` |

### 2.3 Constraints

| ID | Constraint | Source |
|---|---|---|
| C-01 | n8n only: Code nodes in JavaScript, Data Tables as the database, sub-workflows, schedule triggers. V2-R1 node code avoids `require`. | Exports; last commit "pure-JS SHA-256" |
| C-02 | Data Table upsert is **not** a unique constraint, and the repo records no indexes | ADR-02 |
| C-03 | One production instance; no staging n8n; no test Instagram account | `docs/fixture-rescheduling/06-implementation-tracker.md` blockers |
| C-04 | The public-API publish does not reload schedule triggers. Publishing must use MCP `publish_workflow`. | `docs/n8n-sync.md` |
| C-05 | n8n keeps execution records for only about 10 h | `docs/live-data-sync-review.md:8` |
| C-06 | The Code-node task runner fails under load | `docs/v2-status-2026-12-01.md:180,190` |
| C-07 | Instagram allows 50 publishes per rolling 24 h; API-Football allows 7,500 calls a day | `src/wf26/select-slots.js:321`; docs |
| C-08 | Owner approval for every production publish and data repair | `docs/n8n-sync.md`; status docs |
| C-09 | No paid services in the live path | WF-13 description; BRD BR-003 |

---

## 3. System context

```mermaid
flowchart LR
    owner["Owner / approver (Ali)<br/>approves changes, data repairs"]
    operator["Operator<br/>views Arabic RTL dashboard"]
    eng["Engineer / Claude agent session<br/>repo tooling + n8n MCP"]
    followers["Instagram followers"]

    subgraph LR["Leagues Roundup system (self-hosted n8n on one VPS)"]
        n8n["n8n instance<br/>workflows + Data Tables + webhooks"]
    end

    apif["API-Football<br/>v3.football.api-sports.io"]
    media["media.api-sports.io<br/>team / league crests"]
    ig["Instagram Graph API<br/>graph.instagram.com v26.0"]
    gh["GitHub repo<br/>aliabuzahra/n8n_implementation"]

    n8n -- "HTTPS GET, header API key (WF-C03 only)" --> apif
    n8n -- "HTTPS GET crests (render)" --> media
    n8n -- "containers, media_publish, quota, verify" --> ig
    ig -- "fetches image_url: GET /webhook/leaguesroundup-media/key" --> n8n
    ig --> followers
    operator -- "GET /webhook/lr-dashboard?k=shared key" --> n8n
    eng -- "n8n public API (X-N8N-API-KEY): export, push draft, verify, rollback" --> n8n
    eng -- "MCP publish_workflow" --> n8n
    eng -- "git push (branches, no PR yet)" --> gh
    owner -. "approval in conversation / docs" .-> eng
```

| External actor or system | Interaction | Evidence |
|---|---|---|
| API-Football | Outbound only, through the WF-C03 gateway. Endpoint allowlist: `leagues`, `fixtures`, `fixtures/events`, `fixtures/statistics`, `fixtures/lineups`, `fixtures/headtohead`, `standings`, `teams`, `status` (verified) | WF-C03 `sjSreZSBW1fwje7d` |
| media.api-sports.io | Crest PNGs fetched by the renderer, with a transparent-PNG fallback | V2-R1 spec; `src/render/night-pitch-core.js` |
| Instagram Graph API | WF-23 (containers, publish, verify), WF-26 (`content_publishing_limit`), Reconciliation (`/media` listing) | Verified HTTP nodes |
| Instagram fetcher | Calls the public WF-C15 webhook to fetch the JPEG named in `image_url` | WF-C15 `4ga1woWEM3un52Qx` |
| Operator browser | Dashboard webhook | `KEwNGBflhujgQSlC` |
| Engineer / agent | Python scripts against the n8n public API, plus the n8n MCP server | `scripts/n8n_*.py`, `docs/n8n-sync.md` |

---

## 4. Container and component view

### 4.1 Containers

```mermaid
flowchart TB
    subgraph VPS["Contabo VPS (single host)"]
        subgraph N8N["n8n (version not recorded, Q-A01)"]
            direction TB
            ING["01 Ingestion<br/>WF-01..09, WF-C21"]
            PROC["02 Processing<br/>WF-10/11/12, WF-27"]
            CONT["03 Content<br/>WF-13/14/15"]
            MED["04 Media<br/>WF-16/17/19/20, WF-C15 webhook"]
            PUB["05 Publishing<br/>WF-21/22/23/25/26, Reconciliation, WF-C09"]
            CORE["06 Core services<br/>WF-C01/02/03/06/07/10/11/12/13/14"]
            RET["Retention<br/>WF-C16/C20/C22/C23, live-scores 7d"]
            DASH["LR Dashboard webhook"]
            V2["LR V2 (shadow, inactive)<br/>V2-01/02/03/06, Q0..Q4, U1"]
            RUN["Code-node task runner (JS)"]
            DT[("n8n Data Tables<br/>54+ tables in the n8n DB")]
        end
    end
    REPO["Git repo: workflows/*.json, src/*.js,<br/>scripts/*.py, tests/*"]

    ING --> DT
    PROC --> DT
    CONT --> DT
    MED --> DT
    PUB --> DT
    RET --> DT
    DASH --> DT
    V2 --> DT
    CORE --> DT
    ING -. "executeWorkflow" .-> CORE
    PUB -. "executeWorkflow" .-> CONT
    PUB -. "executeWorkflow" .-> MED
    REPO -. "build_*.py injects src into Code nodes, n8n_publish.py push" .-> N8N
```

**Communication styles (verified from the exports):**
1. **Asynchronous, through Data Tables.** A producer writes rows and a later scheduled consumer polls them, for example
   `04_fixtures` → WF-10 → `17_match_changes` → WF-11 → … → `20_ai_content_drafts`.
2. **Synchronous sub-workflow calls** (`executeWorkflow`, 77 nodes in active workflows according to the analysis). All
   but 6 active workflows set `callerPolicy: workflowsFromSameOwner` (verified: 40 of 46).
3. **Errors:** 41 of 46 active workflows set `errorWorkflow = eCD4YLeC7sGIsiWt` (WF-C02) (verified).

### 4.2 Active call graph (verified from the exports' draft nodes)

```mermaid
flowchart LR
    WF01[WF-01] --> C03[WF-C03 API gateway]
    WF03[WF-03] --> C03
    WF04[WF-04] --> C03
    WF05[WF-05] --> C03
    WF09[WF-09] --> C03
    WF27[WF-27 standings story] --> C03
    WF17[WF-17 render] --> C03
    WF03 & WF04 & WF05 & WF06[WF-06] & WF09 --> WF02[WF-02 seasons]
    WF06 --> C13[WF-C13 correction reconciliation]
    WF10[WF-10] --> C13
    WF12[WF-12] --> C13
    WF15[WF-15] --> C13
    WF22[WF-22 queue] --> C13
    WF26[WF-26 auto-publisher] --> WF14[WF-14 approval]
    WF26 --> WF16[WF-16 media planner]
    WF26 --> WF21[WF-21 final review]
    WF26 --> WF22
    WF26 --> WF23[WF-23 Instagram adapter]
    WF27 --> WF23
    WF16 --> WF15[WF-15 staging]
    WF16 --> WF17
    WF16 --> C14[WF-C14 leases]
    WF15 --> WF22
    WF17 --> WF19[WF-19 register]
    WF17 --> WF20[WF-20 validate]
    WF17 --> C11[WF-C11 jobs]
    WF19 & WF21 & WF22 --> C14
    C02[WF-C02 error handler] --> C01[WF-C01 logging]
```

(Almost every workflow also calls WF-C01 for logging, and WF-07, WF-08 and WF-10..WF-13 also call WF-02. Those edges are left out for readability.)

### 4.3 Component catalogue

Schedules are n8n cron expressions in Asia/Riyadh. Six-field expressions start with seconds. Timeouts are
`settings.executionTimeout` in seconds. All values were verified in the exports.

| Component | Id | Responsibility | Trigger / timeout | Tech | Repo location |
|---|---|---|---|---|---|
| WF-01 Competition Catalog Sync | `tzIyIWp2Bp9cT8J8` | Upsert changed competitions only | `10 0 1 * * *` / 600 | Code, Data Table, gateway | `workflows/WF-01-…json`; `src/sync/wf01-keep-changed.js` |
| WF-02 Selected Competition Seasons | `K6RfF2ojRTj1kPWT` | Return the enabled seasons | sub-workflow / 120 | Data Table | `workflows/WF-02-…json` |
| WF-03 Fixtures and Teams Sync | `sqnauer7qMPaZ7Xt` | Only inserter of new fixtures; writes refresh requests for known ones; API gating | `0 */3 * * *` / 600 | Code | `src/t03/*`, `src/api-gating/wf03-build-workload.js` |
| WF-04 Live Fixture Discovery | `BwjpcLDAqPokIYhC` | Detect live and near-kickoff fixtures; refresh requests; gated API calls | `5 0/5 * * * *` / 110 | Code | `src/t03/wf04-normalize.built.js`, `src/api-gating/wf04-build-workload.js` |
| WF-05 Status and Score Sync | `rWkYmbvuBymdWscS` | **Only writer** of existing `04_fixtures` rows; CAS on snapshot_version; refresh requests first; hourly re-check of PST | `25 1/5 * * * *` / 110 | Code | `src/t03/wf05-*.js`, `src/sync/wf05-merge-stored.js`, `scripts/build_wf05_reads.py` |
| WF-06/07/08 Events, Statistics, Lineups | `1YrREa6kdbzKf0QT`, `M5nwKHVrZRneZFU2`, `FAEiDaVRk6rX3qzy` | Derive detail from stored snapshots; WF-06 retires corrected events | every 5 / 15 / 15 min / 110 | Code | `src/wf06/normalize-api-batch.js` |
| WF-09 Standings Sync | `y1n9NbcSrs011dcz` | Standings for competitions with recently finished fixtures | `30 */3 * * *` / 600 | Code | `src/sync/wf09-keep-changed.js`, `src/api-gating/wf09-build-workload.js` |
| WF-10/11/12 Change detection, classification, insights | `MXX0rMH3hE3xHJUD`, `G74EsSFDn1wyNj5Y`, `NU3zhRpUnBKMNA9X` | Rule-based pipeline, no AI | every 5 / 5 / 15 min / 110 | Code | exports only |
| WF-13 English draft generation | `2LFhsGsrW0mX3n3u` | Template captions; revision-aware reopen with `content_version + 1` | `40 9,24,39,54 * * * *` / 110 | Code | `src/wf13/*.js` |
| WF-14 Content review and approval | `v6iPNPB9VON8O5GL` | Approval bound to the exact version; audit | sub-workflow / 110 | Code | export |
| WF-15 Staging and publishing check | `LKgAyqc4pJemncRS` | Stage approved content; call WF-22 | sub-workflow / 180 | Code | export |
| WF-16 Media job planner | `m8fjlUyDYBvKx2Pi` | Plan image jobs under a WF-C14 lease; call WF-15 and WF-17 | sub-workflow and `30 6,21,36,51 * * * *` / 600 | Code | export |
| WF-17 Original image production | `gMx3XqV3cyqAjYE1` | Render 1080×1350 JPEG ("Night Pitch" v3/v4); call WF-19 and WF-20 | sub-workflow / 240 | Pure-JS raster and JPEG in a Code node | `src/render/night-pitch-core.js` (extracted copy, identity-tested) |
| WF-19 / WF-20 Registration, validation | `sVfUQgkvQs1irSX7`, `fmwiSKrq4big85ah` | Register media assets and blob cache; validate size and hash | sub-workflow / 110 | Code, crypto | export |
| WF-21 Final publication review | `iUUllHmfL4DAnzRw` | Final media approval (auto in the live path) | sub-workflow / 110 | Code | export |
| WF-22 Publishing queue builder | `03cqlJWwehdZojLJ` | Build `12_publishing_queue` rows; `LIVE_PUBLISHING_ENABLED` constant | sub-workflow / 110 | Code | export |
| WF-23 Instagram adapter (LIVE) | `JCxXytZxndbcb8zB` | Phase 1 creates containers, phase 2 publishes and verifies; claim-protected; never re-sends `media_publish`; `AUTO_PUBLISH_ENABLED` constant; dry-run branch | sub-workflow / 240 | HTTP Request with `httpTemplatedCustomAuth` | export |
| WF-25 Publishing and media recovery | `3fZSoeHsXVEpYCtP` | Expire claims; ambiguous attempts become UNKNOWN | `0 */3 * * *` / 110 | Code | export |
| WF-26 Instagram auto-publisher | `qDHcbLEBfMu7UFWA` | Run lock; select slots; orchestrate WF-14 → 16 → 21 → 22 → 23; record `13_publications` | `*/15 * * * *` / 1500 | Code, HTTP (quota) | `src/wf26/select-slots.js`, `scripts/build_wf26_scoped_reads.py` |
| WF-27 Standings story builder | `2W1w5D7WBfVlAwac` | Detect a completed matchday; 1080×1920 story through the Edit Image node; publish through WF-23 | `7,22,37,52 * * * *` / none set | Edit Image (`multiStep`) | export; `scripts/copy_wf27_story_nodes.py` |
| LR Provider Result Reconciliation | `FIpjwZ05quz4dDjv` | Resolve UNKNOWN rows from Instagram `/media`; re-queue carousels without containers; AUDIT/LIVE via `RECONCILIATION_MODE` | every 15 min / 300 | Code, HTTP | `src/reconcile/decide.js` |
| WF-C01 Logging | `iTt8AdpqZ0Whv1Bn` | Write `15_system_logs` | sub-workflow / 60 | Data Table | export |
| WF-C02 Global error handler | `eCD4YLeC7sGIsiWt` | Normalize failures and persist them through WF-C01. **No external alerts.** | errorTrigger / 60 | Code | export |
| WF-C03 API-Football gateway | `sjSreZSBW1fwje7d` | Single egress to API-Football; endpoint allowlist; returns paging metadata | sub-workflow / 360 | HTTP with `httpHeaderAuth` | export |
| WF-C06/07/09/10/11/12 | various | Log activity monitor, data-quality validator, publication lookup, log retention preview, processing-job manager, usage and budget (advisory) | sub-workflows / 60 | Code | exports |
| WF-C13 Source correction reconciliation | `nBvagnzJMjpXBjLS` | Withdraw derived rows after corrections; in-flight queue rows go to `needs_review` | sub-workflow / 110 | Code | `src/c13/*.js`, `scripts/build_c13_*.py` |
| WF-C14 Pipeline lease coordinator | `N0BXkwvuTWmuHomC` | Single-winner CAS leases with a 5-minute TTL | sub-workflow / 110 | Data Table CAS | export |
| WF-C15 Reviewed media delivery | `4ga1woWEM3un52Qx` | Public `GET /webhook/leaguesroundup-media/<key>`; serve only an exact-hash, approved, active-source JPEG | webhook / 110 | Webhook, crypto | export |
| WF-C16 / C20 / C22 / C23, live-scores 7-day retention | `CL3xt01lHjlwQaRw`, `C7hj6kjwaS1kYcDQ`, `jFDknZqIRMpqQsXV`, `1yhQnbjWdreTz5aP`, `nXUONmh5aqjQ1JXG` | Retention (§6.4) | daily / 3-hourly; 1800 for C22 and C23 | Code, Data Table | `src/c22/plan-retention.js`, `scripts/pipeline_retention_dryrun.py`, `scripts/football_storage.py` |
| WF-C21 Live scores sync | `nkG9CfZF47jjbmCm` | `29_live_scores` for the dashboard | `40 */2 * * * *` / 90 | Code | export |
| LR Dashboard | `KEwNGBflhujgQSlC` | Read-only Arabic RTL HTML; key check in code | webhook GET `lr-dashboard` / 30 | Webhook, Code | export (secret redacted) |
| WF-36 Yesterday Reels MVP | `t58Xz9XEWbWKybqP` | Draft-only reel planning; reads only | `0 10 * * *` | Code | export |
| V2 planners | V2-01 `aX6KajXPvYSRTEu4`, V2-02 `umDHObrNW7C8f7vi`, V2-03 `igQSUKGc0zE5Lg61`, V2-06 `FJDdWUMs3ZlBhrNm` | Plan `DRAFT` rows in `V2_publish_queue` | inactive | Code | `src/v2/*.js`, `scripts/build_v2_06.py` |
| V2 queue chain | Q0 `cRBv2t0VxxgqxTix`, Q1 `mOviNZ6LRBhJbuIP`, Q2 `dTFCrD7tsCzB7xKh`, Q3 `beXhxDlYSUnPqPNg`, Q4 `BlUuGLXQigTJoR0P`, U1 `9EVShGol6y969n7d` | Lease, enqueue (cap), claim and dry-run publish, reap, IG dry-run adapter (no HTTP) | inactive | Code | exports |
| V2-R1 renderer (planned workflow) | not created | `DRAFT → RENDERED`; writes `V2_media_blobs` | manual, later schedule | Pure JS | `src/v2r1/*.js`, `src/render/night-pitch-core.js`; `scripts/build_v2_r1.py` **does not exist yet** |
| V2-M1 media delivery (planned workflow) | not created | `GET /webhook/leaguesroundup-v2-media/<asset_key>.jpg` | webhook | Pure JS | `src/v2m1/authorize.js`, `src/v2m1/validate-key.js` |
| Repo tooling | — | Export, diff, push, verify, rollback, archive; build scripts; health; backfills | CLI | Python 3 (stdlib) | `scripts/*.py` |
| Test suite | — | Unit, regression, replay and identity tests | manual | Node `assert`, Python unittest | `tests/` |

---

## 5. Key runtime flows

### 5.1 Ingestion to draft (BP-01, BP-04; FR-003..FR-007, FR-020..FR-022)

```mermaid
sequenceDiagram
    autonumber
    participant S as Schedules
    participant W3 as WF-03 / WF-04
    participant G as WF-C03 gateway
    participant AF as API-Football
    participant RR as fixture_refresh_requests
    participant W5 as WF-05
    participant FX as 04_fixtures
    participant P as WF-10, WF-11, WF-12
    participant W13 as WF-13
    participant DR as 20_ai_content_drafts

    S->>W3: cron (3 h / 5 min), gated workload
    W3->>G: GET fixtures (allowlisted)
    G->>AF: HTTPS, header API key
    AF-->>G: fixtures
    G-->>W3: api_response
    alt new fixture
        W3->>FX: insert (only inserter)
    else known fixture differs from stored raw_json
        W3->>RR: upsert PENDING request
    end
    S->>W5: every 5 min
    W5->>RR: read PENDING first (up to 20)
    W5->>G: GET fixtures?ids (5 calls or fewer, 20 ids each)
    W5->>FX: CAS update on id + fixture_id + snapshot_version<br/>(schedule_version, previous_kickoff_at, ...)
    W5->>RR: mark DONE (CAS on id + requested_at)
    S->>P: every 5 / 5 / 15 min
    P->>FX: read changed fixtures
    P-->>DR: changes, classifications, insights (via 17/18/19 tables)
    S->>W13: every 15 min
    W13->>DR: create draft, or reopen same draft_key with content_version + 1 on reschedule
```

### 5.2 Auto-publish to Instagram (BP-01, BP-02; FR-040..FR-049, BR-004, BR-013)

```mermaid
sequenceDiagram
    autonumber
    participant W26 as WF-26 (every 15 min)
    participant ST as 16_settings
    participant IG as Instagram Graph API
    participant W14 as WF-14
    participant W16 as WF-16, WF-17, WF-19, WF-20
    participant W21 as WF-21
    participant W22 as WF-22
    participant W23 as WF-23
    participant C15 as WF-C15 webhook
    participant Q as 12_publishing_queue
    participant PB as 13_publications

    W26->>ST: read and acquire run lock (CAS)
    alt lock held by a previous run
        W26-->>W26: skip run
    end
    W26->>IG: GET content_publishing_limit
    W26->>W26: select-slots.js (windows, priority, results_post_mode, cap 50 minus used in 24 h)
    W26->>W14: approve text (reviewer HOURLY_AUTO_SCHEDULER)
    W26->>W16: stage and render (lease via WF-C14)
    W16-->>W16: render JPEG, register blob, validate hash
    W26->>W21: final media approval (auto)
    W26->>W22: build queue rows (LIVE_PUBLISHING_ENABLED)
    W22->>Q: QUEUED rows
    W26->>W23: phase 1, create container (claim row)
    W23->>IG: POST /media (image_url = webhook URL)
    IG->>C15: GET /webhook/leaguesroundup-media/key
    C15->>C15: validate key, approvals, active source, SHA-256
    C15-->>IG: JPEG (no-store) or 404
    W26->>W23: phase 2, publish
    W23->>IG: pre-retry platform check, then POST media_publish (never re-sent)
    alt ambiguous outcome
        W23->>Q: UNKNOWN (resolved later, see 5.3)
    else published
        W23->>Q: PUBLISHED + provider ids
        W26->>PB: record publication
    end
    W26->>ST: release run lock
```

The standings story (BP-03) follows the same WF-23 path from WF-27. WF-27 renders with the n8n **Edit Image** node,
not the pure-JS core.

### 5.3 Corrections and stuck-post recovery (BP-05, BP-06; FR-060..FR-064, BR-014)

```mermaid
sequenceDiagram
    autonumber
    participant W6 as WF-06
    participant EV as 05_match_events
    participant C13 as WF-C13
    participant PL as Pipeline tables 17..22, 10, 11
    participant Q as 12_publishing_queue
    participant W25 as WF-25 (every 3 h)
    participant RC as Provider Result Reconciliation (15 min)
    participant IG as Instagram Graph API

    W6->>EV: upsert current events, set is_current=false on events the provider removed
    W6->>C13: reconcile corrected sources
    C13->>PL: withdraw derived changes, classifications, insights, drafts, content
    C13->>Q: unsent rows withdrawn, in-flight rows set to needs_review (never cancelled)
    W25->>Q: expire stale claims, ambiguous attempts set to UNKNOWN
    RC->>Q: read UNKNOWN rows (+ QUEUED rows for carousel families)
    RC->>IG: GET /media (recent posts)
    RC->>RC: decide.js
    alt evidence of publish
        RC->>Q: PUBLISHED
    else not published, carousel
        RC->>Q: QUEUED without containers (CAS on QUEUED + updated_at)
    else not published, single with FINISHED container under 23 h
        RC->>Q: reuse container
    end
    Note over RC: Only when RECONCILIATION_MODE = LIVE (newest enabled 16_settings row), else AUDIT
```

### 5.4 Change delivery, repo to n8n (BP-09; FR-105, BR-019)

```mermaid
sequenceDiagram
    autonumber
    participant E as Engineer / agent
    participant R as Repo (workflows, src, scripts, tests)
    participant API as n8n public API
    participant MCP as n8n MCP server
    participant O as Owner
    participant D as docs/*.md

    E->>API: n8n_export.py (redacts const SECRET)
    API-->>R: workflows/*.json + INDEX.md
    E->>R: edit src/*.js, run scripts/build_*.py to inject into Code nodes
    E->>R: node tests/*.test.js, python3 -m unittest
    E->>API: n8n_publish.py diff
    E->>API: push --yes (draft only, refuses if the n8n draft changed since export, restores secret)
    API-->>E: new version id
    E->>O: ask for approval (version id, diff, rollback id)
    O-->>E: approve
    E->>MCP: publish_workflow(workflowId, versionId) (reloads schedule triggers)
    E->>API: n8n_publish.py verify (after the next run)
    E->>D: record published version, rollback version, verifying execution id
```

---

## 6. Data architecture

### 6.1 Store

All persistent state is in **n8n Data Tables** inside the n8n instance's own database. The repo does not record which
database engine backs it (SQLite or Postgres); see Q-A02. There is no external database, cache, queue or object
store. Images are stored as **base64 in Data Table rows** (`27_media_blob_cache`; planned `V2_media_blobs`).
Workflow configuration is in Data Tables (`16_settings`, `V2_settings`) and in Code-node constants.

### 6.2 Entities and flow

```mermaid
flowchart LR
    subgraph Football["Football data (V1)"]
        C01[01_competitions] --> C02[02_competition_seasons<br/>results_post_mode]
        C02 --> F04[04_fixtures<br/>raw_json, snapshot_version,<br/>schedule_version, reschedule_count]
        T03[03_teams]
        F04 --> FSH[fixture_schedule_history]
        FRR[fixture_refresh_requests<br/>PENDING / DONE / SKIPPED] --> F04
        F04 --> E05[05_match_events<br/>event_key, is_current]
        F04 --> S06[06_match_statistics]
        F04 --> L07[07_lineups]
        ST08[08_standings]
        H2H[28_fixture_h2h_cache]
        LS29[29_live_scores]
    end
    subgraph Pipeline["Content pipeline (V1)"]
        MC17[17_match_changes] --> CL18[18_match_classifications] --> IN19[19_match_insights] --> DR20[20_ai_content_drafts<br/>draft_key, content_version]
        DR20 --> CI10[10_content_items<br/>CONTENT_draft_vN]
        CI10 --> PJ22[22_processing_jobs<br/>IMAGE_DRAFT_row_VN]
        PJ22 --> MA11[11_media_assets] --> BC27[27_media_blob_cache<br/>base64 JPEG]
        DR20 --> AH23[23_approval_history]
        MA11 --> FR26[26_final_publication_reviews]
        FR26 --> PQ12[12_publishing_queue<br/>queue_status, claim, provider_container_id]
        PQ12 --> PB13[13_publications<br/>platform_post_id, url]
    end
    subgraph Ops["Operations"]
        S16[16_settings mode rows]
        L15[15_system_logs]
        PA21[21_platform_accounts<br/>credential_reference]
        PU25[25_provider_usage]
        AN14[14_analytics]
    end
    subgraph V2["V2 (shadow)"]
        V2S[V2_settings mode, publish_enabled]
        V2Q[V2_publish_queue<br/>payload_json, rendered_media_json, dry_run, is_test]
        V2L[V2_queue_locks]
        V2R[v2_runs, v2_state_transitions]
        V2P[V2_postponed_ledger]
        V2B[(planned V2_media_blobs)]
    end
    F04 --> MC17
    E05 --> MC17
```

The full column list is in `docs/fixture-rescheduling/audit/data-table-schemas.json` (54 tables, read 2026-11-28).
That file predates `02_competition_seasons.results_post_mode` (2 Dec) and the recreated `06_match_statistics`
(`CCFLzChEcAtRuK5e`, 1 Dec).

### 6.3 Keys, identity and versioning

| Concept | Rule | Source |
|---|---|---|
| Draft identity | `DRAFT_INSIGHT_CLASS_<type>_<fixture>_INSTAGRAM_en`. Rescheduling increments `content_version` on the same key. | ADR-01; `src/wf13/*.js` |
| Version-scoped keys | `REVIEW_<draft>_v<n>_<request>`, `CONTENT_<draft>_v<n>`, `IMAGE_DRAFT_<row>_V<n>`. Evidence for an old revision is never rewritten. | ADR-01 |
| Fixture revision | `snapshot_version` (CAS), `schedule_version`, `original_kickoff_at`, `previous_kickoff_at`, `reschedule_count`, `rescheduled_at`, plus `fixture_schedule_history` | `01-current-state-audit.md`; ADR-02 |
| Event identity | `event_key` plus `is_current`. Keys churn when the provider revises minutes or assists. | `src/wf06/normalize-api-batch.js` |
| Mode switches | Append-only `16_settings` rows; the newest enabled row wins; anything other than LIVE means DRY_RUN or AUDIT | `src/c22/plan-retention.js:11-12` |
| Type quirk | `fixture_id` is a string in 04/05/06/07/10/29 and a number in 17/18/19/20 and schedule history, so joins use `String()` | `01-current-state-audit.md:54` |
| Uniqueness | Not enforced by the store. It relies on single writers, CAS and leases. | ADR-02 |

### 6.4 Retention (verified against `src/c22/plan-retention.js` and the exports; periods from the docs)

| Workflow | Schedule | Scope | Mode switch |
|---|---|---|---|
| WF-C22 Pipeline Retention | `20 4 * * *` | Whole pipeline chain (17 → 13) for fixtures that kicked off 7–9 days ago. Skips chains with a PUBLISHING or locked queue row. Never partial. | `PIPELINE_RETENTION_MODE` (LIVE per docs) |
| WF-C23 Football Data Retention | `40 4 * * *` | Slim `04_fixtures.raw_json` at 5–7 d; delete lineups at 7–9 d and events/statistics at 14–16 d | `FOOTBALL_RETENTION_MODE` (LIVE per docs) |
| WF-C16 System Logs | `30 3 * * *` | `15_system_logs` older than 30 d | — |
| WF-C20 Blob cache cleanup | `25 */3 * * *` | Published images only | `BLOB_CACHE_CLEANUP_MODE` (DRY_RUN unless LIVE) |
| Live Scores 7-Day Retention | `0 17 4 * * *` | `29_live_scores` | — |
| V2 media (planned) | — | `V2_media_blobs` whose queue row is older than 7 d or terminal | Not built (FR-084) |

The owner decided on 2 Dec that nothing is archived before deletion. Storage went from 119.8 MB to 27.3 MB on
3 Dec (docs).

### 6.5 Data classification

Public football data (including player names in events and lineups), rendered images, Instagram post and container
ids, and operational logs. No end-user personal data was found (BRD CPL-05). Credentials are not in Data Tables:
`21_platform_accounts.credential_reference` points to an n8n credential.

---

## 7. Integration architecture

| ID | System | Direction | Protocol / endpoints | Auth | Limits and handling | Called from |
|---|---|---|---|---|---|---|
| INT-01 | API-Football | Out | HTTPS GET `https://v3.football.api-sports.io/<endpoint>`, with the allowlist in §3 | n8n credential type `httpHeaderAuth` (API key header) | Plan of 7,500 calls a day; about 510 a day after gating (docs). Paging is returned to the caller. WF-C12 budget check is advisory. | WF-C03 only |
| INT-02 | media.api-sports.io | Out | HTTPS GET crest PNGs | None | Allow-listed URL pattern; transparent-PNG fallback | WF-17 render core; V2-R1 |
| INT-03 | Instagram Graph API | Out | `graph.instagram.com/v26.0/<ig-user>/media`, `media_publish`, `content_publishing_limit`, `/<id>` verification; stories; carousels | n8n credential type `httpTemplatedCustomAuth` (token held in n8n) | Account refuses beyond 50 publishes per rolling 24 h (`IG_DAILY_CAP`). Retries go through a platform pre-check; `media_publish` is never re-sent. | WF-23, WF-26, Reconciliation |
| INT-04 | Media delivery webhook | In (Instagram fetcher) | `GET /webhook/leaguesroundup-media/<key>` | None by design; capability URL | 404 with no detail; `no-store`; exact-hash check | WF-C15 |
| INT-05 | Dashboard webhook | In (browser) | `GET /webhook/lr-dashboard?k=<key>` | Shared key compared in a Code node (`const SECRET`, redacted in git) | Read-only | LR Dashboard |
| INT-06 | n8n public API | In (tooling) | REST `/api/v1/workflows…` | Header `X-N8N-API-KEY`, from env `N8N_API_KEY` or injected by the cloud proxy | `push` refuses silent overwrite | `scripts/n8n_*.py`, `scripts/live_data_health.py` |
| INT-07 | n8n MCP server | In (tooling) | `publish_workflow(workflowId, versionId)` | MCP session | The only publish path that reloads schedule triggers | Engineer / agent |
| INT-08 | V2 media webhook (planned) | In | `GET /webhook/leaguesroundup-v2-media/<asset_key>.jpg` | None; 32-hex key, SHA-256, live queue row | Same stance as WF-C15 | V2-M1 (not built) |
| — | Shotstack, OpenAI, Snapchat (OAuth2), Google News RSS, Google Fonts | — | — | Credentials referenced only by archived workflows | Out of scope | Archived |

There are no inbound callbacks from API-Football or Instagram. Instagram status is polled, never pushed.

---

## 8. Security architecture

### 8.1 Authentication and authorization

| Surface | Authn | Authz | Notes |
|---|---|---|---|
| n8n editor and public API | n8n user login; API key header | n8n roles (not documented in the repo) | The API key is never committed (`docs/n8n-sync.md`) |
| Sub-workflows | Internal | `callerPolicy: workflowsFromSameOwner` on 40 of 46 active workflows (verified). The 6 without it include webhook and schedule-only workflows; which ones still need it is not checked here (TD-10) | WF-14 and WF-21 are described as "private same-owner" services |
| WF-C15 media | None; capability URL | Serves only if the key is valid, there is exactly one blob, text approval and final media approval are current, the source is active and the SHA-256 of the bytes matches | Verified node chain: Validate Key → Read blob, media, draft, text audit, source, final review → Authorize → crypto hash → Verify bytes |
| Dashboard | Shared secret in the query string | Read-only views | The key can leak through browser history, proxies and access logs (R-12) |
| Archived test webhooks | None (POST) | — | `lr-v3-font-probe-…` and `lr-v4-render-test-…` are archived, so their routes should not be registered. Confirm (Q-A07). |

### 8.2 Secrets

- External credentials (API-Football key, Instagram token, archived Shotstack, OpenAI and Snapchat) live in the n8n
  credential store and are referenced by credential id in the exports. No values are in git.
- One hard-coded Code-node secret exists (the dashboard key). `scripts/n8n_export.py` replaces it with
  `__REDACTED_SECRET__`, and `push` restores it and refuses if it cannot (`docs/n8n-sync.md`; one export carries
  `redacted_secrets`, verified).
- `pinData`, `staticData` and sharing details are not exported.
- `.gitignore` excludes only `__pycache__/` and `*.pyc`. There is no `.env` handling, because tooling reads
  `N8N_API_KEY` from the environment.

### 8.3 Publishing safety controls

| Control | Where | Behaviour |
|---|---|---|
| `AUTO_PUBLISH_ENABLED` | Constant in a WF-23 Code node (verified `=true`) | When false, the adapter returns "blocked" with zero social requests. Changing it needs a workflow edit and publish, not a settings row (TD-07). |
| `LIVE_PUBLISHING_ENABLED` | Constant in WF-22 (verified `=true`, with `MAX_TRIAL_POSTS=999999`) | When false, queue building reports `LIVE_PUBLISHING_DISABLED` |
| Read-only preflight | WF-23 "Validate leaguesroundup Identity" | Checks that the token belongs to the expected account |
| `IG_DAILY_CAP = 50` and a live quota read | WF-26 | Defers fixtures beyond the cap |
| Run lock | WF-26, in `16_settings` | Stops overlapping runs |
| V2 kill switch | `V2_settings.mode` and `publish_enabled`; `src/v2r1/select-rows.js` throws `KILL_SWITCH` unless `SHADOW/false` | Fails closed |
| Mode rows | `16_settings` (retention, reconciliation, blob cleanup) | Anything other than LIVE is a dry run |
| Human approval | **Not in the live path.** WF-26 approves as `HOURLY_AUTO_SCHEDULER`. | BRD Q-07 |

### 8.4 Data protection

The data is public. Execution data is saved in full (`saveDataSuccessExecution: all`) on 39 of 46 active workflows
(verified), so payloads, including API responses and base64 images, sit in the n8n database until pruned (about
10 h, docs). There is no encryption beyond what the host and n8n provide, and the repo does not record it (Q-A02).

### 8.5 Threat notes

| Threat | Exposure | Current mitigation | Recommendation |
|---|---|---|---|
| Unauthorized data deletion | Tables and rows were deleted outside workflows (`06_match_statistics`, `27_media_blob_cache`); the actor is unknown | The table was recreated; ids were updated | Restrict n8n accounts and API keys; enable n8n audit logging if the version supports it; schedule Data Table backups (Q-A04) |
| Dashboard key leakage | The URL query string | Read-only | Move to a header or n8n webhook auth; rotate the key |
| Capability-URL guessing on media webhooks | Public | Unguessable keys, exact-hash and approval checks, 404 | Keep; add rate limiting at a reverse proxy if one exists (unknown, Q-A03) |
| Compromised Instagram token | Live posting | Credential store; identity preflight | Document rotation; least-privilege scopes (not recorded) |
| Unreviewed n8n drafts shipping | Next publish of WF-02/14/19/20/21/25/36/C01 | `push` refuses silent overwrite | Review or clear the drafts (BRD Q-11) |
| Supply chain | Low: no npm or pip dependencies; pure JS | — | Keep |
| Task-runner and Code-node sandbox | `Buffer` and helpers are used; V2-R1 avoids `require` | — | Pin and record the n8n version (Q-A01) |

---

## 9. Deployment architecture and environments

```mermaid
flowchart TB
    subgraph Internet
        IGAPI["Instagram Graph API + fetcher"]
        AFAPI["API-Football"]
        CREST["media.api-sports.io"]
        BROWSER["Operator browser"]
        GH["GitHub (repo)"]
    end
    subgraph Cloud["Claude cloud environment 'Leagues Roundup' (engineering)"]
        AGENT["Agent session<br/>Python 3.13, Node 22<br/>scripts/*.py, tests/*"]
        PROXY["Network proxy<br/>injects X-N8N-API-KEY"]
    end
    subgraph VPS["Contabo VPS (production, single node)"]
        N8NP["n8n main process<br/>scheduler, webhooks, editor, REST API, MCP"]
        TR["Code-node task runner"]
        DB[("n8n database<br/>workflows, executions, credentials, Data Tables")]
        FONTS["Host fonts (Arial) and Edit Image dependency"]
    end
    AGENT --> PROXY --> N8NP
    AGENT --> GH
    N8NP <--> TR
    N8NP <--> DB
    N8NP --> FONTS
    N8NP --> AFAPI
    N8NP --> CREST
    N8NP --> IGAPI
    IGAPI --> N8NP
    BROWSER --> N8NP
```

| Aspect | State | Evidence |
|---|---|---|
| Environments | **Production only.** No staging n8n and no test Instagram account. Testing uses dry-run branches, `is_test` rows, SHADOW mode, inactive workflows and the quiet hour (about 01:00Z). | `06-implementation-tracker.md:13-17`; status docs |
| Host | One Contabo VPS running n8n. The hostname is in the V2-R1 spec. OS, container runtime, reverse proxy, TLS termination and n8n version are **not recorded**. | Q-A01..A03 |
| Scaling mode | Single main process. No queue-mode workers are recorded (inferred). | — |
| Infrastructure as code | None in the repo | — |
| CI/CD | **No CI** (no `.github/` or pipeline config). CD is the manual runbook in §5.4. | Verified tree |
| Release unit | One workflow version. Publish with MCP `publish_workflow`, verify with `n8n_publish.py verify`. | `docs/n8n-sync.md` |
| Rollback | Re-publish the previous version id, recorded in docs per deployment. `backups/2026-11-28` and `backups/2026-12-01` hold pre-change exports of WF-13, WF-26 and WF-C13. | Docs; `backups/` |
| Data migrations | Ad hoc scripts (`scripts/wf06_backfill.py`, `football_storage.py`, `pipeline_retention_dryrun.py`), run in the quiet hour, throttled below 1 write/s | `docs/v2-status-2026-12-01.md` |
| Change approval | Owner approval before every publish and data repair | BR-019 |

**Test execution (verified 2026-12-03 on the extracted branch, Node v22.23.5 and Python 3.13.18):** all 25
`tests/*.test.js` files exit 0, and `python3 -m unittest tests/test_n8n_publish.py` runs 10 tests OK. Some tests
skip their replay part without live snapshot arguments (`c13-fixture-window`, `wf26-scoped-reads`).

**Recommended CI (not present):** a GitHub Actions job on PRs that runs
`for f in tests/*.test.js; do node "$f" || exit 1; done && python3 -m unittest tests/test_n8n_publish.py`, plus a
lint that checks every `workflows/*.json` parses and that `INDEX.md` matches the files. No secrets are needed.

---

## 10. Observability and operations

| Concern | Current mechanism | Gap |
|---|---|---|
| Logs | WF-C01 writes `15_system_logs`. Completion logs only on WF-01, 03 and 09; off for 5-minute workflows to avoid about 1,000 extra sub-executions a day. | BRD Q-10 |
| Errors | WF-C02 error trigger on 41 of 46 active workflows; persisted to logs | **No external alerting**: WF-C02 "No external alerts", WF-C05 not configured |
| Execution history | n8n executions, pruned at about 10 h | Too short for next-day investigation |
| Health | `scripts/live_data_health.py` (manual); dashboard pipeline stages | Not scheduled; no SLOs |
| Quotas | WF-26 quota read; WF-C12 advisory usage; `25_provider_usage` | No alert on approaching limits |
| Operational state | Dated status logs in `docs/` recording version ids, rollback ids and verifying execution ids | Partly stale headers (tracker "0/15", ADR-02 "proposed") |
| Runbooks | `docs/n8n-sync.md` | No incident runbook (restore, token expiry, outage) |

**Operating calendar (verified cron, Riyadh time):** WF-01 at 01:00:10; WF-C16 at 03:30; WF-C22 at 04:20; WF-C23 at
04:40; live-scores retention at 04:17; WF-36 at 10:00. Bulk data work runs in the quiet hour of about 01:00Z
(04:00 KSA), per the docs.

---

## 11. Scalability, performance and availability

| Topic | Facts | Assessment |
|---|---|---|
| Throughput | Bounded by Instagram (50 per 24 h) and by the 15-minute WF-26 cadence. Per-run limits: up to 10 catch-up results per run (`MAX_RESULTS_PER_RUN`); carousels split evenly into parts of up to 20 slides (`MAX_SLIDES`), with precomputed parts of up to 10 slides (`SAFE_SLIDES`) as a fallback if Instagram rejects a larger carousel. | Enough for the current competition set (inferred) |
| Execution budgets | Verified timeouts: 30 s (LR Dashboard); 60 (WF-C01/C02/C06/C07/C09/C10/C11/C12); 90 (WF-C21); 110 (5-minute ingestion and processing, WF-13/14/19/20/21/22/25, C13, C14, C15); 120 (WF-02); 180 (WF-15); 240 (WF-17, WF-23); 300 (Reconciliation, C20); 360 (C03); 600 (WF-01/03/09/16, live-scores retention); 1500 (WF-26); 1800 (C22, C23). WF-27, WF-36 and WF-C16 set none. | Timeouts are the main protection against runaway runs. WF-27 with no timeout is a gap (TD-11). |
| Memory | WF-26 OOM on 2026-11-30 from full-table reads; fixed with scoped reads (`scripts/build_wf26_scoped_reads.py`) | Rule: no full-table reads in scheduled workflows (NFR-002) |
| DB write pressure | Bulk writes at 1/s or more made sync workflows time out (3 Dec) | Throttle and use the quiet hour (NFR-003) |
| CPU | Pure-JS rendering takes about 1–2 s per card (V2-R1 spec). The task runner fails under load. | Rendering and syncs compete on one host |
| Storage | 27.3 MB of Data Tables after retention. Base64 blobs inflate size by about 33 %. | Bounded by retention |
| Availability | Single host, no redundancy. n8n outages on 2026-11-28 and 2026-12-01. Missed runs are caught up by window logic (8 h results catch-up, grace overlaps). | No SLO is defined (BRD KPI-10). Recovery depends on the host and on backups that are not recorded. |
| Degradation | Fails closed: WF-26 fails on a bad kickoff or score; V2 throws on its kill switch; mode rows default to dry run | Good |

---

## 12. Technology stack

| Layer | Technology | Version | Evidence / note |
|---|---|---|---|
| Orchestration and runtime | n8n, self-hosted | **Not recorded** (Q-A01) | Uses Data Tables, draft/published versions, node groups, folders, the Code-node task runner and MCP |
| Workflow logic | JavaScript in n8n Code nodes | Runner's Node version not recorded | `src/**/*.js`. V2-R1 uses pure-JS SHA-256 and no `require`. |
| Rendering | Pure-JS PNG decode, raster, text and JPEG encode ("Night Pitch" v3/v4); n8n Edit Image node for stories | — | `src/render/night-pitch-core.js`; WF-27 |
| Storage | n8n Data Tables | Backing DB not recorded (Q-A02) | 54 tables on 2026-11-28 |
| Node types in active workflows | code, dataTable, if, executeWorkflow, scheduleTrigger, httpRequest, splitInBatches, wait, crypto, editImage, webhook, respondToWebhook, errorTrigger | n8n built-ins | Analysis node counts |
| External APIs | API-Football v3; Instagram Graph API v26.0 | v3, v26.0 | HTTP node URLs (verified) |
| Tooling | Python 3 standard library | Tested with 3.13.18 | `scripts/*.py`; no `requirements.txt` |
| Tests | Node.js `assert` with custom harnesses; Python unittest | Tested with Node v22.23.5 | `tests/harness*.js`, `replay-node.js`; no `package.json` or lockfile |
| Host | Contabo VPS | OS not recorded | `docs/` |
| Source control | GitHub | — | No CI, no branch protection recorded |
| Time zone | Asia/Riyadh (UTC+3) for schedules; UTC ISO in storage | — | Settings on all 46 active workflows |

---

## 13. Architecture decisions

### 13.1 Recorded ADRs (summary; see `docs/fixture-rescheduling/05-architecture-decisions.md`)

| ADR | Decision | File status | Actual status |
|---|---|---|---|
| ADR-01 | Revision = `content_version`. Identity stays on the existing keys. Eligibility compares fixture plus announced kickoff from the immutable queue snapshot. | Implemented | Implemented |
| ADR-02 | Single writer for `04_fixtures`: WF-05 is the only updater; WF-03/04 write `fixture_refresh_requests`; inserts happen under a WF-C14 `FIXTURE_INSERT` lease | "proposed, not deployed" | **Deployed.** T03 was published on 2026-12-01 (`docs/live-data-sync-review.md`). The file is stale. Step 4 (inserts under the WF-C14 `FIXTURE_INSERT` lease) is **not** in the exports: neither WF-03 nor WF-04 mentions `FIXTURE_INSERT`, and WF-03 does not call WF-C14 (verified). New-fixture uniqueness therefore relies on WF-03 being the only inserter and on its 3-hour schedule not overlapping (Q-A08). |
| ADR-03 | Re-check postponed fixtures hourly (was 6 h), up to 20 per run | Implemented | Implemented |

### 13.2 Other recorded decisions

| ID | Decision | Source |
|---|---|---|
| D-V2R1 | V2-R1 is standalone (approach أ): a copy of the render core, its own blob table and webhook. A shared renderer (ب) is deferred to cutover. Routing V2 through V1 (ج) was rejected. | V2-R1 spec (chosen by Ali, 3 Dec) |
| D-LOOK | V2 images look the same as V1 (v4 upcoming, v3 results, WF-27 standings story); a new upcoming-fixtures story | V2-R1 spec |
| D-RET | Retention of 7 / 5 / 14 / 30 days with no archive before deletion | `docs/v2-status-2026-12-01.md` (Ali, 2 Dec) |
| D-MODE | Results mode per competition (SINGLE for the top 7, DAY_CAROUSEL otherwise) | Same, 2 Dec |
| D-PUB | Publish through MCP `publish_workflow`, never through the public-API publish | `docs/n8n-sync.md` |
| D-NOAI | Free templates, no AI or paid APIs, for drafts | WF-13 description |

### 13.3 Inferred decisions (not written down as ADRs)

| ID | Inferred decision | Evidence | Consequence |
|---|---|---|---|
| I-01 | n8n as the whole platform, including the database (Data Tables), web server (webhooks) and scheduler | Entire repo | Low cost and simple operations; a single point of failure; no unique constraints |
| I-02 | Communication through tables plus synchronous sub-workflows, with no message broker | Call graph | Latency is up to one schedule tick per stage (5–15 min) |
| I-03 | Code-node bodies are sourced from `src/` and injected by build scripts, with sha256 and identity tests pinning them | `scripts/build_*.py`, `tests/render-core-identity.test.js` | Logic can be tested outside n8n |
| I-04 | Images are served from n8n itself by capability URL, with no CDN or object store | WF-C15 | Instagram fetch depends on n8n availability |
| I-05 | Auto-approval in the live path | WF-26 `HOURLY_AUTO_SCHEDULER` | Speed over human review (BRD Q-07) |
| I-06 | Fail closed everywhere: mode rows default to dry run, V2 kill switch, WF-26 bad-data guards | Code | Safe defaults |
| I-07 | Asia/Riyadh as the operating time zone | Settings | Day grouping and quiet hours are KSA-centred |
| I-08 | Engineering by agent sessions under owner approval, using the repo as a mirror rather than the source of deployment | `docs/n8n-sync.md`; commit authors | The repo can drift from n8n; the docs record version ids |

---

## 14. Technical debt, risks and recommendations

| ID | Item | Impact | Recommendation | BRD link |
|---|---|---|---|---|
| TD-01 | All work is on an unmerged branch; `main` is a stub; duplicate `master` branch | The repository does not describe production | Open a PR from `claude/vigilant-maxwell-i0q276` into `main`; delete `master` and the subsumed fix branch after the owner agrees | R-01 |
| TD-02 | Single production environment | Every test touches production | Staging n8n (even on the same VPS) and a test IG account | R-02, Q-05 |
| TD-03 | Stale export `activeVersion` blocks; INDEX misses WF-C22/C23; stale descriptions | Reviewers cannot tell from the repo what is live | Re-export after every publish; generate INDEX in CI | R-08 |
| TD-04 | No CI | Regressions caught only by hand | §9 CI job | R-03, NFR-016 |
| TD-05 | No alerting | Failures unnoticed until the owner sees the feed | Unarchive or replace WF-C05 (archived, "Delivery Not Configured"), deliver to one channel, and call it from WF-C02 and a daily health workflow (channel TBD) | R-03, Q-06 |
| TD-06 | No Data Table backup; unknown-actor deletions | Unrecoverable data loss | Scheduled export of key tables (an inactive "Backup export" workflow exists); access review | R-04, Q-12 |
| TD-07 | Publishing kill switches are code constants, not settings rows | An emergency stop needs a workflow publish | Move them to `16_settings` mode rows (fail closed) | FR-049 |
| TD-08 | Uniqueness only by convention | Possible duplicates under concurrency | Keep single writers; add periodic duplicate audits (T14 global audit) | R-06, FR-067 |
| TD-09 | Renderer duplicated between V1 and V2 | Drift | Identity test now; shared sub-workflow at cutover | R-10 |
| TD-10 | 6 active workflows without `callerPolicy`; 5 without the error workflow | Wider call surface; silent failures | Review and set them explicitly | NFR-013 |
| TD-11 | WF-27, WF-36 and WF-C16 have no execution timeout | Runaway runs on one host | Set timeouts | NFR-001 |
| TD-12 | `saveDataSuccessExecution: all` on 39 active workflows | DB growth, data exposure, load | Save errors only on high-frequency workflows | R-13, NFR-021 |
| TD-13 | Dashboard key in the query string | Leakage | Header auth or n8n basic auth | R-12 |
| TD-14 | Lost results after 8 h; WF-16 last-row-wins lookup by `draft_key`; T04 open | Missed or wrong posts in edge cases | FR-066, FR-068, FR-065 | R-11 |
| TD-15 | `fixture_id` type inconsistency | Join bugs | Normalize at write time in a later migration | DR-03 |
| TD-16 | Unpublished n8n drafts on live workflows | Unintended changes ship | Review each draft; discard or publish deliberately | R-09, Q-11 |
| TD-17 | V2-R1 plan checkboxes unchecked, ADR-02 and tracker headers stale | Misleading status | Update when merging | R-08 |
| TD-18 | Task-runner instability; unknown n8n version | Outages | Record the version; consider an upgrade or more runner capacity; monitor host memory | R-05 |

**Top recommendations, in order:** (1) merge to `main` and re-export (TD-01, TD-03); (2) alerting and backups
(TD-05, TD-06); (3) CI (TD-04); (4) settings-row kill switches (TD-07); (5) a staging path before the V2 cutover
(TD-02), together with a written cutover plan and go/no-go criteria for G3 (BRD R-16).

---

## 15. Open architectural questions

| ID | Question | Why it matters |
|---|---|---|
| Q-A01 | Which n8n version (and Node runtime of the task runner) runs in production, and what is the upgrade policy? | Feature availability, task-runner fixes, security patches |
| Q-A02 | Which database backs n8n (SQLite or Postgres), is it encrypted, and how is it backed up? | Durability of every Data Table; restore plan |
| Q-A03 | Is n8n behind a reverse proxy with TLS and rate limiting? Who owns the VPS? | Exposure of public webhooks; hosting jurisdiction (BRD CPL-06) |
| Q-A04 | Who has n8n accounts and API keys, and can access be audited? | The unknown-actor deletions |
| Q-A05 | Alert channel and on-call owner | TD-05 (BRD Q-06) |
| Q-A06 | Will staging exist before the V2 cutover, and what are the G3 go/no-go criteria? | Safe cutover (BRD Q-05, Q-14) |
| Q-A07 | Are the archived test webhooks deregistered? | Public attack surface |
| Q-A08 | ADR-02 step 4 (insert under the WF-C14 `FIXTURE_INSERT` lease) is not implemented. Is that accepted (WF-03 as sole, non-overlapping inserter), or should the lease be added? | Duplicate fixtures |
| Q-A09 | Should the kill switches move to `16_settings`? | Emergency stop without a publish |
| Q-A10 | Required retention of publication evidence beyond 7 days? | Audit and analytics (BRD Q-13) |
| Q-A11 | Should images move off n8n (object store or CDN) at higher volume or for V2? | Availability of image fetch |
| Q-A12 | Execution data policy: how long, and how much is saved? | DB size, investigations (BRD NFR-010) |

These architectural questions sit alongside the business questions Q-01..Q-19 in BRD §17. BRD §21 cross-maps the
two lists. None of them is decided in the repository, and this document does not decide them.

---

## 16. Traceability (BRD requirement → component)

| BRD requirement(s) | Component(s) | Code / tests | Status |
|---|---|---|---|
| FR-001 | WF-01 | `src/sync/wf01-keep-changed.js`; `tests/sync-keep-changed.test.js` | Implemented |
| FR-002 | WF-02 | export | Implemented |
| FR-003, BR-012 | WF-03, `fixture_refresh_requests` | `src/t03/*`; `tests/t03.test.js`, `tests/wf03-*.test.js` | Implemented |
| FR-004 | WF-04 | `src/api-gating/wf04-build-workload.js`; `tests/api-gating.test.js`, `tests/wf04-normalize.test.js` | Implemented |
| FR-005, FR-006 | WF-05 | `src/t03/wf05-*.js`; `tests/wf05-*.test.js` | Implemented |
| FR-007, FR-060 | WF-06/07/08 | `src/wf06/normalize-api-batch.js`; `tests/wf06-retire-obsolete.test.js` | Implemented |
| FR-008 | WF-09 | `src/api-gating/wf09-build-workload.js` | Implemented |
| FR-009, BR-020 | WF-C03, WF-C12 | export | Implemented (budget is advisory) |
| FR-010 | WF-C21, `29_live_scores` | export | Implemented |
| FR-020 | WF-10/11/12 | export | Implemented |
| FR-021, FR-022, BR-002, BR-003 | WF-13 | `src/wf13/*.js`; `tests/wf13-version-expression.test.js`, `tests/fixture-rescheduling.test.js` | Implemented |
| FR-023, FR-025, NFR-019 | WF-16/17/19/20, WF-C11, WF-C14 | `src/render/night-pitch-core.js`; `tests/render-core-identity.test.js` | Implemented |
| FR-024, FR-047 | WF-27 → WF-23 | export | Implemented |
| FR-026, BR-021 | WF-C15 | export | Implemented |
| FR-040, FR-041 | WF-14, WF-21, WF-26 | export | Implemented (auto) |
| FR-042..FR-045, BR-004, BR-006..BR-010 | WF-26 | `src/wf26/select-slots.js`; `tests/wf26-results-mode.test.js`, `tests/wf26-scoped-reads.test.js` | Implemented |
| FR-046, BR-013 | WF-22, WF-23 | export | Implemented |
| FR-048 | WF-26 run lock, `16_settings` | export | Implemented |
| FR-049 | WF-22, WF-23 constants | export | Implemented as code constants (TD-07) |
| FR-061, BR-014 | WF-C13 | `src/c13/*.js`; `tests/c13-*.test.js` | Implemented |
| FR-062, BR-011 | WF-26, ADR-01 | `tests/fixture-rescheduling.test.js` | Implemented |
| FR-063 | WF-25 | export | Implemented |
| FR-064 | Provider Result Reconciliation | `src/reconcile/decide.js`; `tests/reconcile-carousel.test.js` | Implemented |
| FR-065..FR-068 | WF-05/07/08, WF-16, WF-26 | — | Not started / partial |
| FR-080, BR-015..BR-017 | WF-C22 | `src/c22/plan-retention.js`; `scripts/pipeline_retention_dryrun.py` | Implemented |
| FR-081 | WF-C23 | `scripts/football_storage.py` | Implemented |
| FR-082, FR-083 | WF-C16, WF-C20 | export | Implemented |
| FR-084 | V2 retention step | — | Not started |
| FR-100, NFR-018 | LR Dashboard, WF-C21 | export | Implemented |
| FR-101..FR-104, NFR-009, NFR-010 | WF-C01, WF-C02, WF-C05 (archived, delivery not configured), WF-C12 | export | Partial / gap |
| FR-105, FR-106, BR-019, BR-022, NFR-007 | `scripts/n8n_export.py`, `scripts/n8n_publish.py`, `scripts/live_data_health.py`, MCP | `tests/test_n8n_publish.py` | Implemented |
| FR-120..FR-124, BR-005, BR-018 | V2-01/02/03/06, Q0..Q4, U1, `V2_*` tables | `src/v2/*.js`; `tests/v2-06.test.js` | Partial (shadow, inactive) |
| FR-125, FR-127 | V2-R1 (planned workflow), `V2_media_blobs` (planned) | `src/v2r1/*.js`; `tests/v2r1-*.test.js` | Partial (code only) |
| FR-126 | V2-M1 (planned workflow) | `src/v2m1/*.js`; `tests/v2m1-delivery.test.js` | Partial (code only) |
| FR-128 | Cutover (G3) | — | Not started; no plan |
| FR-129 | V2 Insights Reader `gXDwFS5JgvxvKrRS` | export | Partial (inactive) |
| NFR-001..NFR-003 | Timeouts, scoped reads, throttled scripts | `scripts/build_wf26_scoped_reads.py`, `scripts/build_wf05_reads.py`, `scripts/build_wf04_reads.py` | Implemented |
| NFR-005, NFR-006 | WF-C14, CAS patterns, WF-23 | export | Implemented |
| NFR-008, NFR-016, NFR-017 | — | — | Gaps (TD-06, TD-04, TD-02) |
| NFR-011..NFR-013 | Credential store, export redaction, `callerPolicy` | `scripts/n8n_export.py` | Implemented, with gaps (TD-10, TD-13) |
| NFR-014, NFR-015 | `tests/*` (`*.before.js` regressions, identity tests) | `tests/` | Implemented |
| NFR-020 | WF-C22, WF-C23 | — | Implemented |
| NFR-021 | Execution data settings | — | Gap (TD-12) |
