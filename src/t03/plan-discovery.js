// T03 discovery planner (WF-03 / WF-04). Pure function: provider rows + stored rows -> what to insert / request.
// Never produces a write to an existing 04_fixtures row; WF-05 is the only writer of existing rows.
function planDiscovery(providerRows, storedRows, source, nowIso) {
  const stored = new Map();
  for (const s of storedRows) if (s && s.fixture_id != null) stored.set(String(s.fixture_id), s);
  const norm = v => String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  const inserts = [], requests = [];
  const seen = new Set();
  for (const p of providerRows) {
    const id = String(p.fixture_id);
    if (seen.has(id)) continue;
    seen.add(id);
    const s = stored.get(id);
    if (!s) { inserts.push(p); continue; }
    let raw = {};
    try { raw = JSON.parse(s.raw_json || '{}'); } catch {}
    const storedKick = Date.parse(raw.fixture?.date || s.kickoff_at);
    const provKick = Date.parse(p.kickoff_at);
    const reasons = [];
    if (Number.isFinite(provKick) && provKick !== storedKick) reasons.push('KICKOFF');
    const ps = String(p.match_status || '').toUpperCase(), ss = String(raw.fixture?.status?.short ?? s.match_status ?? '').toUpperCase();
    if (ps && ps !== ss) reasons.push('STATUS');
    const pv = norm(p.venue_name), sv = norm(raw.fixture?.venue?.name ?? s.venue_name);
    if (pv && pv !== sv) reasons.push('VENUE');
    if (!reasons.length) continue;
    requests.push({
      fixture_id: id, competition_id: String(p.competition_id), season_year: Number(p.season_year),
      reason: reasons.join(','), provider_kickoff_at: String(p.kickoff_at ?? ''), stored_kickoff_at: Number.isFinite(storedKick) ? new Date(storedKick).toISOString() : '',
      requested_by: source, requested_at: nowIso, request_status: 'PENDING',
    });
  }
  return { inserts, requests, discovered_count: seen.size };
}
if (typeof module !== 'undefined') module.exports = { planDiscovery };
