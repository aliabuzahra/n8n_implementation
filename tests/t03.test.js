const assert = require('assert');
const { planDiscovery } = require('../src/t03/plan-discovery');
const { prioritise } = require('../src/t03/wf05-prioritise');
const NOW = '2026-11-28T21:00:00Z';
const raw = (date, status = 'NS', venue = 'Alinma Stadium') => JSON.stringify({ fixture: { date, status: { short: status }, venue: { name: venue } } });
const stored = (over = {}) => ({ id: 1, fixture_id: '1', kickoff_at: '2026-12-10T17:00:00+00:00', match_status: 'NS', venue_name: 'Alinma Stadium', raw_json: raw('2026-12-10T17:00:00+00:00'), ...over });
const prov = (over = {}) => ({ fixture_id: '1', competition_id: '307', season_year: 2026, kickoff_at: '2026-12-10T17:00:00+00:00', match_status: 'NS', venue_name: 'Alinma Stadium', ...over });
const tests = [];
const t = (n, f) => tests.push([n, f]);
t('new fixture is inserted, never requested', () => { const r = planDiscovery([prov({ fixture_id: '9' })], [stored()], 'WF-03', NOW); assert.deepStrictEqual(r.inserts.map(x => x.fixture_id), ['9']); assert.strictEqual(r.requests.length, 0); });
t('unchanged known fixture: nothing', () => { const r = planDiscovery([prov()], [stored()], 'WF-03', NOW); assert.strictEqual(r.inserts.length + r.requests.length, 0); });
t('equivalent timestamp with other offset: nothing', () => { const r = planDiscovery([prov({ kickoff_at: '2026-12-10T20:00:00+03:00' })], [stored()], 'WF-03', NOW); assert.strictEqual(r.requests.length, 0); });
t('far-future fixture moved closer: refresh request (RC4)', () => { const r = planDiscovery([prov({ kickoff_at: '2026-11-30T17:00:00+00:00' })], [stored()], 'WF-03', NOW); assert.deepStrictEqual(r.requests.map(x => x.reason), ['KICKOFF']); assert.strictEqual(r.inserts.length, 0); });
t('kickoff overwritten earlier but raw_json old: still requested', () => { const r = planDiscovery([prov({ kickoff_at: '2026-11-30T17:00:00+00:00' })], [stored({ kickoff_at: '2026-11-30T17:00:00+00:00' })], 'WF-03', NOW); assert.strictEqual(r.requests.length, 1); });
t('PST -> NS and venue-only change requested', () => { const r = planDiscovery([prov({ venue_name: 'King Fahd' })], [stored({ raw_json: raw('2026-12-10T17:00:00+00:00', 'PST') })], 'WF-04', NOW); assert.strictEqual(r.requests[0].reason, 'STATUS,VENUE'); });
t('missing provider venue is not treated as a change', () => { const r = planDiscovery([prov({ venue_name: '' })], [stored()], 'WF-03', NOW); assert.strictEqual(r.requests.length, 0); });
t('duplicate provider rows produce one action', () => { const r = planDiscovery([prov({ fixture_id: '9' }), prov({ fixture_id: '9' })], [], 'WF-03', NOW); assert.strictEqual(r.inserts.length, 1); });
t('WF-05: requested fixtures go first, outside the 7-day filter too', () => {
  const all = [{ fixture_id: '1' }, { fixture_id: '2' }, { fixture_id: '3' }];
  const r = prioritise([{ fixture_id: '2' }], all, [{ fixture_id: '3', request_status: 'PENDING', requested_at: 'a' }]);
  assert.deepStrictEqual(r.rows.map(x => x.fixture_id), ['3', '2']);
});
t('WF-05: request for unknown/disabled fixture is skipped, not retried forever', () => { const r = prioritise([], [{ fixture_id: '1' }], [{ fixture_id: '77', request_status: 'PENDING', requested_at: 'a' }]); assert.strictEqual(r.skipped.length, 1); });
t('WF-05: at most 20 requests per run, oldest first', () => {
  const all = Array.from({ length: 30 }, (_, i) => ({ fixture_id: String(i) }));
  const reqs = all.map((r, i) => ({ fixture_id: r.fixture_id, request_status: 'PENDING', requested_at: String(100 - i).padStart(3, '0') }));
  const r = prioritise([], all, reqs);
  assert.strictEqual(r.requested_ids.length, 20);
  assert.strictEqual(r.requested_ids[0], '29');
});
let failed = 0;
for (const [n, f] of tests) { try { f(); console.log('PASS', n); } catch (e) { failed++; console.log('FAIL', n, e.message); } }
console.log(`${tests.length - failed}/${tests.length} passed`); process.exit(failed ? 1 : 0);
