# Fixture rescheduling remediation — master plan

Branch: `fix/fixture-rescheduling-end-to-end` (not merged; production changes need explicit approval).

Phases (from the remediation brief): A audit/backup → B fixture layer (T01–T03) → C dependent data (T04)
→ D content (T05–T08) → E media (T09–T11) → F publishing (T12–T13) → G reconciliation (T14)
→ H end-to-end validation (T15) → I production release (approval required).

Status of each task: see `06-implementation-tracker.md`. Evidence: `01-current-state-audit.md`,
`02-root-cause-analysis.md`, `09-reconciliation-report.md`. Data Table schemas as read on 2026-11-28:
`audit/data-table-schemas.json`.

Rules that hold for every phase: no identifier changes, no deletes/truncates, no table recreation, no
workflow ID changes, no publishing of test content, backups before any production save, single-writer
and revision-aware processing, publication evidence is immutable.
