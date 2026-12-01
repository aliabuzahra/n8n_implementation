// WF-05 change 4: the four small reads must give "Build API Workload" exactly the same jobs as the full read.
// Uses a snapshot file (argv[2]) of 04_fixtures + enabled seasons + pending refresh requests, or a synthetic set.
const assert = require('assert'); const fs = require('fs'); const { runNode } = require('./harness');
const w = JSON.parse(fs.readFileSync('workflows/' + fs.readdirSync('workflows').find(f => f.endsWith('__rWkYmbvuBymdWscS.json')), 'utf8'));
const code = n => w.nodes.find(x => x.name === n).parameters.jsCode;
fs.writeFileSync('/tmp/wf05_build.js', code('Build API Workload')); fs.writeFileSync('/tmp/wf05_merge.js', code('Read Stored Fixtures').replace('return out;', 'return [{json:{rows:out.map(i=>i.json)}}];'));
const runs = [];
function check(snap, nowIso) {
  const now = Date.parse(nowIso), cut = new Date(now - 4 * 86400000).toISOString().slice(0, 16);
  const fx = snap.fx, seasons = snap.seasons, req = snap.req;
  const win = fx.filter(r => String(r.kickoff_at) >= cut), pst = fx.filter(r => r.match_status === 'PST'), noraw = fx.filter(r => r.raw_json == null || r.raw_json === '');
  const requested = req.flatMap(q => fx.filter(r => String(r.fixture_id) === String(q.fixture_id)));
  const merged = runNode('/tmp/wf05_merge.js', { 'Read Stored Fixtures Window': win, 'Read Postponed Fixtures': pst, 'Read Fixtures Without Snapshot': noraw, 'Read Requested Fixtures': requested.length ? requested : [{}] }, nowIso).rows;
  const base = { 'Load Selected Competition Seasons': seasons, 'Read Refresh Requests': req.length ? req : [{}] };
  const old = runNode('/tmp/wf05_build.js', { ...base, 'Read Stored Fixtures': fx }, nowIso);
  const neu = runNode('/tmp/wf05_build.js', { ...base, 'Read Stored Fixtures': merged }, nowIso);
  assert.deepStrictEqual(neu, old, 'same workload at ' + nowIso);
  runs.push(`${nowIso}: ${fx.length} rows -> ${merged.length} read, jobs ${old.jobs.length}, eligible ${old.eligible_count}`);
}
const file = process.argv[2];
if (file) { const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const h of [0, 3, 9, 15, 21, 27, 33, 45, 60, 90]) check(snap, new Date(Date.now() + h * 3600000).toISOString()); }
// synthetic: PST far in the past, no-raw row, old row with a pending refresh request, live match, upcoming
const row = (id, ko, st, extra = {}) => ({ id, fixture_id: String(id), competition_id: '39', season_year: 2026, kickoff_at: ko, match_status: st, last_synced_at: '2026-11-20T00:00:00Z', snapshot_version: 1, raw_json: JSON.stringify({ fixture: { date: ko } }), ...extra });
const syn = { seasons: [{ competition_id: '39', season_year: 2026 }], req: [{ id: 7, fixture_id: '3', request_status: 'PENDING', requested_at: '2026-12-01T00:00:00Z' }],
  fx: [row(1, '2026-10-01T18:00:00+03:00', 'PST'), row(2, '2026-11-03T22:45:00+03:00', null, { raw_json: null }), row(3, '2026-11-10T18:00:00+03:00', 'FT'),
    row(4, '2026-12-01T08:00:00+03:00', '2H'), row(5, '2026-12-03T18:00:00+03:00', 'NS'), row(6, '2026-11-15T18:00:00+03:00', 'FT')] };
check(syn, '2026-12-01T06:00:00Z');
const o = runNode('/tmp/wf05_build.js', { 'Load Selected Competition Seasons': syn.seasons, 'Read Refresh Requests': syn.req, 'Read Stored Fixtures': syn.fx }, '2026-12-01T06:00:00Z');
assert.deepStrictEqual(o.jobs.flatMap(j => j.expected_fixtures.map(f => f.fixture_id)).sort(), ['1', '2', '3', '4', '5']);
console.log(runs.join('\n') + '\nWF-05 windowed reads: same workload in ' + runs.length + ' scenarios');
