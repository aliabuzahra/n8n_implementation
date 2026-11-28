// T03 WF-05 helper: put PENDING refresh requests first. Pure function used inside "Build API Workload".
// rows: stored fixtures already filtered to enabled seasons; requests: PENDING request rows.
function prioritise(selectedRows, allEnabledRows, requests, limit = 20) {
  const byId = new Map(allEnabledRows.map(r => [String(r.fixture_id), r]));
  const requested = [], skipped = [];
  for (const q of requests.filter(q => q.request_status === 'PENDING').sort((a, b) => String(a.requested_at).localeCompare(String(b.requested_at)))) {
    const row = byId.get(String(q.fixture_id));
    if (!row) { skipped.push(q); continue; }
    if (requested.length < limit && !requested.some(r => String(r.fixture_id) === String(row.fixture_id))) requested.push(row);
  }
  const ids = new Set(requested.map(r => String(r.fixture_id)));
  return { rows: [...requested, ...selectedRows.filter(r => !ids.has(String(r.fixture_id)))], requested_ids: [...ids], skipped };
}
if (typeof module !== 'undefined') module.exports = { prioritise };
