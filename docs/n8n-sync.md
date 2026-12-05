# n8n ⇄ repo

The repo holds a copy of every n8n workflow (`workflows/`, one JSON per workflow, index in `workflows/INDEX.md`).
Change a workflow in the repo, check it, then push it to n8n.

| Step | Command |
| --- | --- |
| Refresh the copy from n8n | `python3 scripts/n8n_export.py` |
| See what a file changes in n8n | `python3 scripts/n8n_publish.py diff workflows/<file>.json` |
| Save it to n8n as a draft | `python3 scripts/n8n_publish.py push workflows/<file>.json --yes` |
| Publish | save the draft with `push --yes`, then publish that version with the n8n MCP tool `publish_workflow(workflowId, versionId)` (see the warning below) |
| Check a published change is really running | `python3 scripts/n8n_publish.py verify <workflow id>` (after the next run) |
| Roll back | `python3 scripts/n8n_publish.py rollback <workflow id> <version id> --yes` (the id is printed by push) |
| Archive inactive workflows | `python3 scripts/n8n_publish.py archive <id>... --yes` |

Every command prints what it would do unless `--yes` is given.

Rules the scripts enforce:
- **No silent overwrite.** `push` refuses when n8n's draft changed since the file was exported (someone edited in
  n8n or another session did). Re-export, re-apply your change, push again.
- **Publish through MCP, not the public API.** On this instance the public API `POST /workflows/{id}/publish` moves
  `activeVersionId` but does not reload the schedule trigger, so runs keep using the old graph while being labelled with
  the new version (found 2026-12-01 on WF-01 and WF-09). Publishing the same version id with the MCP `publish_workflow` tool reloads it.
  `push --publish` and `rollback` still work but print this warning; always finish with `verify`.
- **Draft first.** `push` saves with `publishIfActive=false`; nothing goes live without `--publish`.
- **No secrets in git.** The export replaces hard-coded secrets in Code nodes (`const SECRET = '…'`) with
  `__REDACTED_SECRET__`; `push` puts the live value back and refuses if it cannot. Not exported at all:
  `pinData`, `staticData`, sharing/owner details.
- **Archive only inactive workflows.** Published ones are refused.

Access: `N8N_URL` (default the production host) and the `X-N8N-API-KEY` header. In the "Leagues Roundup" Claude cloud
environment the network proxy adds the key; elsewhere set `N8N_API_KEY`.
Tests: `python3 -m unittest tests/test_n8n_publish.py`.

## Archived 2026-11-30 (one-offs and tests, all inactive, none called by an active workflow)
WF-26 selection replay, Shotstack WF40 check, TEMP × 5 (Friendlies enable/disable, two draft-name fixes, T14 repair),
WF-17 Edit Image v2 and its isolated render test, WF-35, WF-40 × 2, WF-41, WF-DEV-01 to 06, LR V2 F1–F3 seed,
cleanup and N3 null-clear probe. Their last versions are in `workflows/` (state: archived). Undo: n8n → workflow →
Unarchive.

Kept for a decision: the V2 shadow workflows (V2-01/02/03, Q0–Q4, U1), V2 tooling (backup export, settings upsert,
queue supersede) and the two V2 Instagram insights probes. WF-36 (Yesterday Reels MVP) is active, so it was not archived.

## V2-06 Yesterday Reels Planner (created 2026-12-01)
`FJDdWUMs3ZlBhrNm`, folder "LR V2 (shadow)", inactive. V2 replacement for WF-36: daily 10:00 Riyadh, two 9:16
reels (TOP_RESULTS up to 5, BIGGEST_SHOCK 1) planned as DRAFT dry_run rows in V2_publish_queue; no render or
platform calls. Code: `src/v2/v2-06-*.js`, built by `scripts/build_v2_06.py`, tests `tests/v2-06.test.js` (9 checks).
First manual run 1136992 (2026-12-01): 3 finished fixtures on 2026-11-30, 1 quarantined (goal events ≠ score),
2 usable < 3 minimum → nothing planned (correct); one v2_runs row written.
WF-36 stays active until V2 goes live (it reads only and writes nothing).
