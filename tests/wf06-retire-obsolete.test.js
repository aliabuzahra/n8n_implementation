// WF-06 "Retire Obsolete Events" filters on {{ $json.event_key }}, but Normalize API Batch emitted the key only as
// business_key, so the update matched no row and corrected events stayed is_current=true (0 retired rows in
// 05_match_events as of 2026-12-01). Real case: fixture 1550212 Lecce 1-2 Atalanta, Berisha's goal moved 9' -> 8'.
const assert = require('assert');
const { runNode } = require('./harness');
const NOW = '2026-11-30T17:50:00Z';
const ev = (min, synced) => ({ id: 13000 + min, event_key: `1550212_${min}_0_867_335071_0_Goal_Normal Goal`, fixture_id: '1550212',
  is_current: true, last_synced_at: synced });
const providerEvent = { time: { elapsed: 8, extra: null }, team: { id: 867, name: 'Lecce' }, player: { id: 335071, name: 'Medon Berisha' },
  assist: { id: null, name: null }, type: 'Goal', detail: 'Normal Goal', comments: null };
const nodes = {
  'Build API Workload': [{ jobs: [], cached_requests: [{ api_ok: true, fixture_id: '1550212', competition_id: '135', season_year: 2026,
    request_observed_at: '2026-11-30T17:46:35.924Z', snapshot_version: 'v2', api_response: { response: [providerEvent] } }],
    selected_count: 1, eligible_count: 1, batch_limit: 100, stale_cache_count: 0, missing_block_count: 0 }],
  'Load Selected Competition Seasons': [{ competition_id: '135', season_year: 2026 }],
  'Read Existing Events': [ev(9, '2026-11-30T17:41:28.060Z')],
};
// The update node's filter: id = row_id AND event_key = event_key AND last_synced_at = expected_synced_at.
const retireMatches = (o, row) => o.row_id === row.id && o.event_key === row.event_key && o.expected_synced_at === row.last_synced_at;
const row = nodes['Read Existing Events'][0];

const before = runNode('src/wf06/normalize-api-batch.before.js', nodes, NOW);
assert.strictEqual(before.obsolete.length, 1, 'stale 9\' goal is detected as obsolete');
assert.strictEqual(retireMatches(before.obsolete[0], row), false, 'bug: published code never matches the row');

const after = runNode('src/wf06/normalize-api-batch.js', nodes, NOW);
assert.strictEqual(after.obsolete.length, 1);
assert.strictEqual(retireMatches(after.obsolete[0], row), true, 'fix: the update filter now matches the stale row');
assert.deepStrictEqual(after.records.map(r => r.event_key), ['1550212_8_0_867_335071_0_Goal_Normal Goal'], 'corrected goal upserted');
// Nothing else changes: same records and same obsolete rows apart from the added field.
assert.deepStrictEqual(after.records, before.records);
assert.deepStrictEqual(after.obsolete.map(({ event_key, ...o }) => o), before.obsolete);
console.log('WF-06 retire obsolete: 6/6 checks passed');
