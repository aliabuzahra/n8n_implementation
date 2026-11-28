const assert = require('assert');
const { runNode } = require('./harness');
const api = (id, date, status = 'NS', venue = 'V') => ({ fixture: { id, date, timezone: 'UTC', status: { short: status }, venue: { id: 1, name: venue } }, league: { id: 307, season: 2026 }, teams: { home: { id: 1, name: 'A' }, away: { id: 2, name: 'B' } }, goals: {} });
const stored = (id, date) => ({ id: 10 + id, fixture_id: String(id), kickoff_at: date, match_status: 'NS', venue_name: 'V', raw_json: JSON.stringify(api(id, date)) });
const out = runNode('src/t03/wf03-normalize.built.js', {
  'Build API Workload': [{ jobs: [{}], selected_count: 1, eligible_count: 1, batch_limit: 1 }],
  'Load Selected Competition Seasons': [{ competition_id: '307', season_year: 2026 }],
  'Read Existing Fixture IDs': [stored(1, '2026-12-10T17:00:00+00:00'), stored(2, '2026-12-01T17:00:00+00:00')],
}, '2026-11-28T21:00:00Z', [{ api_ok: true, endpoint: 'fixtures', api_response: { response: [
  api(1, '2026-12-10T20:00:00+03:00'),          // unchanged (same instant)
  api(2, '2026-11-30T17:00:00+00:00'),          // known, rescheduled
  api(3, '2026-12-05T17:00:00+00:00'),          // new
] } }]);
assert.deepStrictEqual(out.records.map(r => r.fixture_id), ['3']);
assert.deepStrictEqual(out.refresh_requests.map(r => [r.fixture_id, r.reason, r.requested_by]), [['2', 'KICKOFF', 'WF-03']]);
assert.strictEqual(out.discovered_count, 3);
assert.strictEqual(out.teams.length, 2);
console.log('WF-03 normalize: 4/4 checks passed');
