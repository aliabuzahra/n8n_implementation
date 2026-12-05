const assert = require('assert');
const { runNode } = require('./harness');
const api = (id, date, status = 'NS', venue = 'V') => ({ fixture: { id, date, timezone: 'UTC', status: { short: status }, venue: { id: 1, name: venue } }, league: { id: 307, season: 2026 }, teams: { home: { id: 1, name: 'A' }, away: { id: 2, name: 'B' } }, goals: {} });
const stored = (id, date, status = 'NS') => ({ id: 10 + id, fixture_id: String(id), kickoff_at: date, match_status: status, venue_name: 'V', raw_json: JSON.stringify(api(id, date, status)) });
const out = runNode('src/t03/wf04-normalize.built.js', {
  'Build API Workload': [{ jobs: [{}], selected_count: 1, eligible_count: 1, batch_limit: 1 }],
  'Load Selected Competition Seasons': [{ competition_id: '307', season_year: 2026 }],
  'Read Existing Fixture IDs': [stored(1, '2026-11-28T20:00:00+00:00', 'NS'), stored(2, '2026-11-28T20:00:00+00:00', '1H')],
}, '2026-11-28T21:00:00Z', [{ api_ok: true, endpoint: 'fixtures', api_response: { response: [
  api(1, '2026-11-28T20:00:00+00:00', '1H'),   // started: WF-05 should refresh
  api(2, '2026-11-28T20:00:00+00:00', '1H'),   // already current: nothing
  api(5, '2026-11-28T20:00:00+00:00', '1H'),   // not stored: left to WF-03
] } }]);
assert.deepStrictEqual(out.records, []);
assert.deepStrictEqual(out.refresh_requests.map(r => [r.fixture_id, r.reason, r.requested_by]), [['1', 'STATUS', 'WF-04']]);
assert.deepStrictEqual(out.not_yet_stored, ['5']);
console.log('WF-04 normalize: 3/3 checks passed');
