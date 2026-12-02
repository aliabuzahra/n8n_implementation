// API call gating (2026-12-02): WF-04 live discovery, WF-03 fixtures, WF-09 standings call the API only when needed.
const assert = require('assert');
const { runNode } = require('./harness');
let checks = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const seasons = [
  { competition_id: '39', season_year: 2026, coverage: { standings: true } },
  { competition_id: '143', season_year: 2026, coverage: { standings: false } },
  { competition_id: '135', season_year: 2026, coverage: { standings: true } },
];
const fx = (fid, cid, kickoff, status) => ({ id: fid, fixture_id: String(fid), competition_id: String(cid), season_year: 2026, kickoff_at: kickoff, match_status: status });

// ---- WF-04
const w4 = (now, fixtures) => runNode('src/api-gating/wf04-build-workload.js', { 'Load Selected Competition Seasons': seasons, 'Read Existing Fixture IDs': fixtures }, now);
eq(w4('2026-12-02T12:20:00Z', [fx(1, 39, '2026-12-02T20:00:00+00:00', 'NS')]).jobs, [], 'nothing live, not :00 -> no call');
eq(w4('2026-12-02T12:00:30Z', [fx(1, 39, '2026-12-02T20:00:00+00:00', 'NS')]).gate.reason, 'HOURLY_SAFETY', ':00 run always calls');
eq(w4('2026-12-02T20:40:00Z', [fx(1, 39, '2026-12-02T20:00:00+00:00', '1H')]).jobs.length, 1, 'live fixture -> call');
eq(w4('2026-12-02T19:50:00Z', [fx(1, 39, '2026-12-02T20:00:00+00:00', 'NS')]).jobs.length, 1, 'kickoff within 15 min -> call');
eq(w4('2026-12-02T22:45:00Z', [fx(1, 39, '2026-12-02T23:30:00+03:00', 'NS')]).jobs.length, 1, '+03:00 kickoff (20:30Z) still counts as near');
eq(w4('2026-12-02T23:20:00Z', [fx(1, 39, '2026-12-02T20:00:00+00:00', 'FT')]).jobs, [], 'finished > 3 h ago -> no call');
eq(w4('2026-12-02T20:40:00Z', [{ ...fx(1, 61, '2026-12-02T20:00:00+00:00', '1H') }]).jobs, [], 'unselected competition live -> no call');

// ---- WF-03 (cron 0 */3, Riyadh)
const w3 = (now, fixtures) => runNode('src/api-gating/wf03-build-workload.js', { 'Load Selected Competition Seasons': seasons, 'Read Existing Fixture IDs': fixtures }, now);
let o = w3('2026-12-02T09:00:00Z', [fx(1, 39, '2026-12-05T17:00:00+00:00', 'NS'), fx(2, 135, '2026-11-20T17:00:00+00:00', 'FT')]);   // 12:00 KSA
eq(o.jobs.map(j => j.competition_id), ['39'], 'only seasons with a fixture in [-2 d, +7 d]');
eq(o.gate.full_pass, false, 'not the 03:00 KSA run');
o = w3('2026-12-02T00:00:00Z', []);   // 03:00 KSA
eq(o.jobs.map(j => j.competition_id).sort(), ['135', '143', '39'], '03:00 KSA run fetches every season');

// ---- WF-09 (cron 30 */3, Riyadh)
const w9 = (now, fixtures) => runNode('src/api-gating/wf09-build-workload.js', { 'Load Selected Competition Seasons': seasons, 'Read Recently Kicked Off Fixtures': fixtures }, now);
o = w9('2026-12-02T21:30:00Z', [fx(1, 39, '2026-12-02T17:00:00+00:00', 'FT'), fx(2, 135, '2026-12-02T20:00:00+00:00', '2H')]);   // 00:30 KSA
eq(o.jobs.map(j => j.competition_id), ['39'], 'only competitions with a finished match');
o = w9('2026-12-02T21:30:00Z', [fx(3, 143, '2026-12-02T17:00:00+00:00', 'FT')]);
eq(o.jobs, [], 'competition without standings coverage never fetched');
o = w9('2026-12-03T00:30:00Z', []);   // 03:30 KSA
eq(o.jobs.map(j => j.competition_id).sort(), ['135', '39'], '03:30 KSA run fetches every season with standings');
console.log(`API gating: ${checks}/${checks} checks passed`);
