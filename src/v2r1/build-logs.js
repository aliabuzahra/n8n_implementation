// ===== V2-R1 "Build Logs": v2_state_transitions rows + one v2_runs row, in the style of Q1's "Build Logs" =====
// Reads $('Select Rows') (publish_key), $('Plan Writes') (the CAS updates and summary), $('Re-read Rows') (rows after the
// writes) and $('CAS Cleanup') (lost rows, blobs to delete). A write is confirmed when the re-read row shows this run's
// updated_at (compared as an instant) and, for a status change, the new status (RENDERED: also this run's render_key).
// Output: {kind:'transition', ...v2_state_transitions columns} per confirmed status change (DRAFT/APPROVED -> RENDERED or
// FAILED), then one {kind:'run', ...v2_runs columns}. Q1's Has Transitions? / Build Run Row nodes take it from there.
const runId = 'R1_' + new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 15) + '_' + String($execution.id);
const actor = 'LR V2-R1 Renderer';
const nowIso = new Date().toISOString();
const rowsOf = name => { try { return $(name).all().map(i => (i && i.json) || {}); } catch (e) { return []; } };
const plan = rowsOf('Plan Writes')[0] || {};
const summary = plan.summary || {};
const keyOf = new Map(rowsOf('Select Rows').map(r => [String(r.queue_row_id), String(r.publish_key || '')]));
const reread = new Map(rowsOf('Re-read Rows').filter(r => r.id != null).map(r => [String(r.id), r]));
const cleanup = rowsOf('CAS Cleanup')[0] || {};
const sameInstant = (a, b) => { const x = Date.parse(a || ''), y = Date.parse(b || ''); return Number.isFinite(x) && x === y; };

const trans = [];
let confirmed = 0, lostWrites = 0;
for (const u of plan.updates || []) {
  const d = u.data || {}, r = reread.get(String(u.id));
  const ok = !!r && sameInstant(r.updated_at, d.updated_at) && (!d.status || r.status === d.status)
    && (d.status !== 'RENDERED' || r.render_key === d.render_key);
  if (!ok) { lostWrites++; continue; }
  confirmed++;
  if (!d.status || d.status === u.expected_status) continue;
  const publishKey = keyOf.get(String(u.id)) || '';
  const details = d.status === 'RENDERED' ? { queue_row_id: u.id, render_key: d.render_key }
    : { queue_row_id: u.id, render_attempts: d.render_attempts, last_error: d.last_error };
  trans.push({
    kind: 'transition',
    transition_key: publishKey + '|' + u.expected_status + '>' + d.status + '|' + runId,
    publish_key: publishKey,
    from_status: u.expected_status,
    to_status: d.status,
    actor,
    reason: d.status_reason,
    run_id: runId,
    at: nowIso,
    details_json: JSON.stringify(details),
  });
}

const renderedConfirmed = trans.filter(t => t.to_status === 'RENDERED').length;
const run = {
  kind: 'run',
  run_id: runId,
  workflow: actor,
  mode: 'SHADOW',
  started_at: summary.at || nowIso,
  finished_at: nowIso,
  planned_count: renderedConfirmed,
  skipped_count: Number(summary.failed) || 0,
  cap_remaining: null,
  summary_json: JSON.stringify({
    run_id: runId, ...summary, writes_confirmed: confirmed, writes_lost: lostWrites, transitions: trans.length,
    blobs_deleted: (cleanup.asset_keys || []).length, lost: cleanup.lost || [], cleanup: cleanup.summary || null,
  }),
};
return trans.concat([run]).map(x => ({ json: x }));
