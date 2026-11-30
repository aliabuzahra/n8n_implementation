# n8n ⇄ repo

The repo holds a copy of every n8n workflow (`workflows/`, one JSON per workflow, index in `workflows/INDEX.md`).
Change a workflow in the repo, check it, then push it to n8n.

| Step | Command |
| --- | --- |
| Refresh the copy from n8n | `python3 scripts/n8n_export.py` |
| See what a file changes in n8n | `python3 scripts/n8n_publish.py diff workflows/<file>.json` |
| Save it to n8n as a draft | `python3 scripts/n8n_publish.py push workflows/<file>.json --yes` |
| Save and publish | `python3 scripts/n8n_publish.py push workflows/<file>.json --publish --note "why" --yes` |
| Roll back | `python3 scripts/n8n_publish.py rollback <workflow id> <version id> --yes` (the id is printed by push) |
| Archive inactive workflows | `python3 scripts/n8n_publish.py archive <id>... --yes` |

Every command prints what it would do unless `--yes` is given.

Rules the scripts enforce:
- **No silent overwrite.** `push` refuses when n8n's draft changed since the file was exported (someone edited in
  n8n or another session did). Re-export, re-apply your change, push again.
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
