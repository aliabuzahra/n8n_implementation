# V2-R1 renderer — design (2026-12-03)

Status: for Ali's approval. Approach (أ) chosen by Ali on 3 Dec; "same look as V1" chosen by Ali on 3 Dec.

## Why

V2 (planners V2-01/02/03/06 → queue chain Q0–Q4) is meant to replace V1 (WF-26 → WF-16/17 → WF-23) as the Instagram
publisher. Everything in V2 exists except the step that turns a planned draft into images: planners write `DRAFT` rows
to `V2_publish_queue`, Q1 only enqueues `RENDERED` rows, and Q4 (dry-run adapter) checks `rendered_media_json`.
Without a renderer the chain can only run on seeded test rows, so V2 cannot be shadow-tested end to end and the
V1 → V2 cutover cannot be planned. V2-R1 closes that gap.

## Goals

- A new workflow **LR V2-R1 — Renderer (SHADOW, inactive)** that moves `V2_publish_queue` rows `DRAFT → RENDERED`,
  writing one https image URL per slide into `rendered_media_json` in the shape Q4 already validates.
- Images look the same as what V1 posts today (Ali, 3 Dec): V1's Night Pitch **v4** card for upcoming fixtures,
  **v3** card for results, V1's **standings story** (WF-27 layout) for standings stories.
- Images are stored in V2's own table and served by V2's own webhook, so V2 does not depend on V1 tables, approvals,
  or the 7-day V1 retention (WF-C22), and keeps working after V1 is switched off.
- Safe in SHADOW: no Instagram calls, no change to any V1 workflow or table.

## Non-goals

- New visual design (later, separately), except the upcoming fixtures story Ali asked for.
- Reels (V2-06 output, `format = REEL_9x16`, `content_type = REEL_*`): video rendering is out of scope; V2-R1 leaves REEL rows untouched.
- Activating anything, switching `V2_settings.mode`, or publishing. Activation and cutover are separate decisions (G3).
- Refactoring V1's renderer into a shared sub-workflow (approach ب) — deferred to the cutover, when V1 is retired.

## Anti-goals (would be a failure even if it "works")

- Any edit to WF-16/17/23/26/27/C15 or V1 tables, or any slowdown of live V1 runs (the 2–3 Dec lesson: bulk writes
  against the n8n DB at ≥ 1/s make the sync workflows time out).
- A public endpoint that serves anything other than a rendered V2 image belonging to a live queue row (no listing,
  no guessable keys, no serving of V1 blobs).
- Two copies of the render code drifting apart.

## Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| أ | Standalone V2-R1: copy of V1 render code, own blob table, own delivery webhook | Zero risk to V1; independent of V1 retention; two copies of render code (mitigated below) | **Chosen** by Ali |
| ب | Extract V1's render code into a shared sub-workflow used by V1 and V2 | One copy, but edits live WF-17/WF-27; a mistake stops V1 posting | Deferred to cutover |
| ج | Route V2 drafts through V1 media pipeline (WF-16→17→21) and WF-C15 | Least code, but ties V2 to V1 approvals/tables, 7-day deletion, breaks when V1 stops | Rejected |

## Design

### Inputs (what exists today)

`V2_publish_queue` (`4uFYDFxF5nOptshQ`) rows with `status = DRAFT`, `platform = INSTAGRAM`, and `payload_json` of these
shapes (from real rows 84–96 and V2-02's code):

| content_type / format | payload | image(s) needed |
|---|---|---|
| UPCOMING / FEED_CAROUSEL (V2-01) | `slides[]`: fixture_id, home, away, kickoff_ksa, venue, status | one 1080×1350 **v4** card per slide |
| POSTPONED, CANCELLED / FEED_CAROUSEL (V2-01, V2-02) | `slides[]` as above + competition; status PST/CANC/ABD… | one 1080×1350 **v4** card per slide. *Builder call:* the v4 status cell maps only NS/TBD/PST/CANC/SUSP, so the V2 glue passes ABD/AWD/WO → CANC and INT → SUSP into the model (input mapping, core unchanged), and for these two content types the glue **refuses the v3 fallback** (v3 has no status cell, a postponed match would look normal): a v4 failure fails the slide |
| RESULTS / FEED_CAROUSEL (V2-02) | `slides[]`: fixture_id, home, away, score, status, kickoff_ksa | one 1080×1350 **v3 result** card per slide |
| STANDINGS / STORY (V2-03) | `rows[]` standings table + title/round | one 1080×1920 standings story (WF-27 layout) |
| UPCOMING / STORY (V2-01) | `rows[]` fixtures list | one 1080×1920 **fixtures story** in the standings-story frame (Ali, 3 Dec) — see below |
| REEL (V2-06) | — | not rendered (non-goal) |

The renderer reads the fixture row from `04_fixtures` by `fixture_id` (V1's card builders take that row:
`raw_json` keeps fixture/league/teams/goals/score even after 5-day slimming), crests from `media.api-sports.io` (same
allow-listed URL pattern and transparent-PNG fallback as V1), and the v4 context (standings `08_standings`, team codes,
H2H cache `28_fixture_h2h_cache`) **read-only**. If the H2H cache has no row, the v4 card renders without H2H; V2-R1
never calls API-Football (no new API calls).

### Render code: one source, two copies

- Extract the pure-JS renderer (fonts, PNG decode, raster, text, JPEG encode, `buildModel`, `buildModelV4`,
  `renderCard`, `renderCardV4`) from WF-17's `Render v3 Card` node into `src/render/night-pitch-core.js`, byte-for-byte
  (minus the n8n glue at the end).
- V2-R1's render Code node = that core + a small V2 glue. A repo script (`scripts/build_v2_renderer.py`) assembles the
  node from the file, and a test asserts that the core inside the published WF-17 node and inside V2-R1 are identical,
  so drift is caught by the test suite rather than by eye.
- Standings story: WF-27 renders with an Edit Image `multiStep` node driven by expressions over per-row fields built
  upstream (`team_id` for crests, standings `description` for zone colours, a COUNTRY subtitle map, `AFTER MATCHDAY R`,
  row height / crest / font size from the row count). V2-03's `rows[]` lacks `team_id` and `description`.
  *Builder call:* the numbers (rank, P, W/D/L, GD, points, form) come only from the V2 payload, so the story shows
  exactly what V2-03 planned; V2-R1 joins `08_standings` (competition + season + team name) only for the cosmetic
  fields `team_id` and `description`. A team not found renders with the transparent crest and no zone colour. V2-R1's
  "Prepare Story Rows" node rebuilds the fields WF-27's node expects; the Edit Image node is copied unchanged and a test
  checks it matches WF-27's. V2-03 makes one story per group (`:pN`), so V2-R1 allows 4–36 rows (WF-27 refuses < 10
  because it merges groups); competitions outside the COUNTRY map use the competition name as subtitle. V2-03 is not
  changed.

### Flow (one run)

1. Manual trigger (later: schedule every 10 min, inactive until G3). Read `V2_settings`; fail closed unless
   `mode = SHADOW` and `publish_enabled = false` (same guard as Q4).
2. No queue lease (*builder call*): Q0 only allows its three keys and caps the TTL at 600 s, and V2-R1 only touches
   `DRAFT`/`APPROVED` rows, which Q1/Q2/Q3 never write; every write is a CAS on `id + status + updated_at`. Q0 and
   `V2_queue_locks` stay unchanged.
3. Pick up to **N = 3 rows** per run (`DRAFT` or `APPROVED`, Instagram, `format` not `REEL_*`, `dry_run = true`, not
   expired by Q1's `validUntil` rule), oldest `scheduled_at` first. Small batches keep DB writes and CPU low (render ≈ 1–2 s/card plus crest fetches; tune N after the first timed run).
4. For each row and each slide: build the model, render, JPEG-encode (same quality loop as V1: ≤ 450 KB target,
   500 KB hard cap), SHA256.
5. Insert each image into **`V2_media_blobs`** (new table): `asset_key` (random 32 hex, unguessable), `queue_row_id`,
   `publish_key`, `slide_no`, `sha256`, `width`, `height`, `bytes`, `data_base64`, `template` (v4/v3/story),
   `created_at`, `is_test`.
6. CAS update the queue row (`id` + `status = DRAFT` + `updated_at` unchanged) to `status = RENDERED`,
   `rendered_media_json = [{url, sha256, width, height, slide_no}]`, `render_key`, `media_sha256` (of the first image),
   `status_reason = RENDERED_V2R1`. If the CAS loses (row changed meanwhile), delete the blobs just written.
7. Any slide failing → row keeps its status, `last_error` set, **`render_attempts` + 1** (new column, so render tries
   never use up Q2's publish attempts in `attempt_count`); after 3 render tries → `status = FAILED`,
   `status_reason = RENDER_FAILED` (so Q1 stops waiting on it for the day's batch). This makes V2-R1 the second writer
   of DRAFT rows (Q3's note says planner-owned); the note is updated, and planners only ever insert new rows, so CAS
   covers the overlap. *Builder call.* Log a row in `v2_runs` and transitions in
   `v2_state_transitions` like Q1 does.

### Delivery webhook

New workflow **LR V2-M1 — V2 Media Delivery**: `GET /webhook/leaguesroundup-v2-media?asset=<asset_key>` (static path + query, like V1 WF-C15; n8n prefixes a webhook id to paths with parameters).
Serves the blob only if: key format valid; exactly one blob row; its queue row exists and is not
`SUPERSEDED/EXPIRED/CANCELLED/FAILED`; SHA256 of the bytes matches. V2 has no approval step today (Q1 treats DRAFT and
APPROVED alike), so V2-M1 checks no approval; if one is added before cutover, V2-M1 gains that check then.
*Builder call.* Otherwise 404 with no detail. No listing, no
cache headers beyond `no-store` (same stance as WF-C15). This must be active for URLs to resolve, but it is read-only
and serves only V2 rows — activating it is part of this work (Ali approves at the end).

URL in `rendered_media_json`: `https://vmi3593541.contaboserver.net/webhook/leaguesroundup-v2-media?asset=<asset_key>`.

### Retention

`V2_media_blobs` rows go when their queue row is older than 7 days or is SUPERSEDED/EXPIRED/FAILED — add a
V2-media step to the existing daily WF-C22 pattern later; for the shadow phase a manual cleanup script is enough.

### Tests (repo)

- `tests/v2-r1-render.test.js`: each content type renders the right number of images at the right size; a slide
  with a missing fixture row fails the row (not the run); CAS loss deletes blobs; AUDIT/kill-switch refuses.
- Core-identity test (WF-17 export vs V2-R1 export).
- Delivery: valid key → bytes with matching hash; unknown key, dead row, tampered bytes → 404.
- Shadow run on real drafts: re-plan with V2-01/V2-02 on the day's fixtures, run V2-R1 manually, open the URLs,
  compare side by side with the V1 post for the same fixture, then run Q1 → Q2/Q4 dry-run and expect
  `DRY_RUN_PASS` (not `DRY_RUN_PASS_NO_MEDIA`).

### Rollout

1. Build + tests in repo. 2. Create V2-R1 (inactive) and `V2_media_blobs`. 3. Create V2-M1 and activate it
(read-only). 4. Manual shadow run at a quiet hour on ≤ 5 rows; check pictures with Ali. 5. Leave V2-R1 inactive;
scheduling it is part of the G3 / cutover decision.
Rollback: deactivate V2-M1, delete V2-R1 and `V2_media_blobs`; queue rows go back with a reset of
`RENDERED → DRAFT` (script). V1 is never touched.

## Upcoming fixtures story (decided by Ali, 3 Dec)

V1 has no upcoming story. Ali chose a new layout in the standings-story style: same 1080×1920 frame, background,
header band, fonts and colours as WF-27, with one row per fixture: home crest + name, kickoff time (KSA), away
crest + name, and the competition crest/name in the header (V2-01 stories are per competition). Up to 8 rows per
story (V2-01's payload today has ≤ 8; more → row fails with a clear error rather than overflowing). This is the only
new visual in V2-R1: a preview image is shown to Ali for approval before it is used in any shadow run.

## Review (builder check, 3 Dec)

A reviewer read this against the exports. Answered in the text above as builder calls: standings-story data (join
08_standings for crest/zone only), no Q0 lease, separate `render_attempts`, POSTPONED/CANCELLED status mapping and no
v3 fallback, no approval check in V2-M1, reel format names, crest fetch time. UPCOMING / STORY: decided by Ali (fixtures story, below).

## Left to the builder

Node layout, exact column types, the lease details (copy Q1's), batch size tuning after the first timed run, the
blob-cleanup script.
