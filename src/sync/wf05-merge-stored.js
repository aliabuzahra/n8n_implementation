// WF-05 "Read Stored Fixtures" (2026-12-01, live-data-sync review change 4): merges four small reads instead of one
// full read of 04_fixtures (~26 MB, mostly raw_json of old finished matches) every 5 minutes. Together they cover every
// row "Build API Workload" can pick: kickoff window (now-4d onward, which covers the live/recent/upcoming rules), any
// PST row, any row without raw_json (no provider snapshot yet), and every fixture with a PENDING refresh request.
// Output: one item per stored row, deduplicated by row id - same shape as the old data table read.
const seen = new Set(), out = [];
for (const node of ['Read Stored Fixtures Window', 'Read Postponed Fixtures', 'Read Fixtures Without Snapshot', 'Read Requested Fixtures']) {
  let items = [];
  try { items = $(node).all(); } catch (e) { items = []; }
  for (const it of items) {
    const r = it.json;
    if (!r || r.id == null || r.fixture_id == null || seen.has(r.id)) continue;
    seen.add(r.id); out.push({ json: r });
  }
}
return out;
