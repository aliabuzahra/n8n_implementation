// ===== V2-R1 "Context Keys": one item per lookup for Read Standings / Read Team Codes / Read H2H Cache =====
// Each of those reads runs once per item of this node, so they read only what this run renders ('-1' matches nothing).
// Keys are strings: fixture_id / team_id / competition_id are string columns in 04_fixtures, 08_standings, 03_teams and
// 28_fixture_h2h_cache.
//   card fixture: {fixture_id, home_team_id, away_team_id, competition_id: '-1'}; teams from the newest 04_fixtures row
//     per fixture_id (the row render-cards uses); a fixture without a row gets teams -1 (render-cards fails that slide).
//     Read Standings / Read Team Codes match team_id = home or away, Read H2H Cache matches fixture_id.
//   standings story: {fixture_id: '-1', home_team_id: '-1', away_team_id: '-1', competition_id}; Read Standings matches
//     competition_id (prepare-story-rows joins on competition + season + team name).
// Upcoming stories need no context. Nothing to look up -> one all -1 item so the reads still run.
const list = v => {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return []; } }
  return Array.isArray(v) ? v : [];
};
const key = v => (/^\d+$/.test(String(v ?? '').trim()) ? String(v).trim() : '-1');
const newest = new Map();
for (const r of $('Read Fixtures').all().map(i => i.json)) {
  if (!r || r.fixture_id == null) continue;
  const k = String(r.fixture_id), cur = newest.get(k);
  if (!cur || Number(r.id || 0) > Number(cur.id || 0)) newest.set(k, r);
}
const out = [], seen = new Set();
const add = item => { const k = JSON.stringify(item); if (!seen.has(k)) { seen.add(k); out.push({ json: item }); } };
const rows = $('Select Rows').all().map(i => i.json);
for (const q of rows.filter(q => q.kind === 'card')) {
  for (const s of list(q.slides)) {
    const fid = key(s && s.fixture_id);
    if (fid === '-1') continue;
    const f = newest.get(fid) || {};
    add({ fixture_id: fid, home_team_id: key(f.home_team_id), away_team_id: key(f.away_team_id), competition_id: '-1' });
  }
}
for (const q of rows.filter(q => q.kind === 'standings_story')) {
  const c = key(q.competition_id);
  if (c !== '-1') add({ fixture_id: '-1', home_team_id: '-1', away_team_id: '-1', competition_id: c });
}
return out.length ? out : [{ json: { fixture_id: '-1', home_team_id: '-1', away_team_id: '-1', competition_id: '-1' } }];
