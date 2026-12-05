const assert = require('assert');
const fs = require('fs');
const run = (file, nodes, now) => {
  const RealDate = Date, fixed = RealDate.parse(now);
  class FD extends RealDate { constructor(...a) { a.length ? super(...a) : super(fixed); } static now() { return fixed; } }
  FD.parse = RealDate.parse;
  const $ = n => ({ all: () => nodes[n].map(json => ({ json })), first: () => ({ json: nodes[n][0] }) });
  return new Function('$', 'Date', '$execution', fs.readFileSync(file, 'utf8'))($, FD, { id: 'x' });
};
const NOW = '2026-11-28T21:00:00Z';
const fx = (id, kick, status = 'NS', synced = '2026-11-28T20:59:00Z') => ({ id: Number(id), fixture_id: id, competition_id: '307', season_year: 2026, kickoff_at: kick, match_status: status, last_synced_at: synced, raw_json: JSON.stringify({ fixture: { date: kick } }), snapshot_version: 'v' });
const base = {
  'Load Selected Competition Seasons': [{ competition_id: '307', season_year: 2026 }],
  'Read Stored Fixtures': [fx('1', '2026-12-20T17:00:00Z'), fx('2', '2026-11-28T21:30:00Z', 'NS', '2026-11-28T15:00:00Z')],
  'Read Refresh Requests': [{ id: 7, fixture_id: '1', request_status: 'PENDING', requested_at: 'A' }, { id: 8, fixture_id: '999', request_status: 'PENDING', requested_at: 'B' }],
};
const w = run('src/t03/wf05-build-workload.js', base, NOW)[0].json;
assert.deepStrictEqual(w.jobs[0].expected_fixtures.map(f => f.fixture_id), ['1', '2'], 'requested far-future fixture first, normal one after');
assert.deepStrictEqual(w.skipped_request_ids, [8]);
// without requests the published selection is unchanged
const w0 = run('src/t03/wf05-build-workload.js', { ...base, 'Read Refresh Requests': [] }, NOW)[0].json;
assert.deepStrictEqual(w0.jobs[0].expected_fixtures.map(f => f.fixture_id), ['2']);
const done = run('src/t03/wf05-plan-completion.js', { ...base, 'Build API Workload': [w], 'Normalize API Batch': [{ records: [{ fixture_id: '1' }, { fixture_id: '2' }] }] }, NOW);
assert.deepStrictEqual(done.map(i => [i.json.row_id, i.json.request_status, i.json.expected_requested_at]), [[7, 'DONE', 'A'], [8, 'SKIPPED', 'B']]);
console.log('WF-05 T03: 4/4 checks passed');
