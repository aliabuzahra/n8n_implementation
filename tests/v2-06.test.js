const assert = require('assert');
const { runNode } = require('./harness');
const NOW = '2026-12-01T07:30:00Z'; // 10:30 Riyadh -> yesterday = 2026-11-30
const win = runNode('src/v2/v2-06-prepare-window.js', {}, NOW);
assert.strictEqual(win.day, '2026-11-30');
const fx = (id, cid, h, a, hg, ag, ko = '2026-11-30T17:00:00Z', st = 'FT') => ({ fixture_id: String(id), competition_id: String(cid), home_team_id: String(h), away_team_id: String(a), home_team_name: 'H' + h, away_team_name: 'A' + a, home_goals: hg, away_goals: ag, match_status: st, kickoff_at: ko });
const goal = (fid, team, min) => ({ fixture_id: String(fid), event_type: 'Goal', event_detail: 'Normal Goal', team_id: String(team), team_name: 'x', match_minute: min, player_id: String(min) + team, player_name: 'P' + min });
const goals = (fid, h, a, hg, ag) => [...Array(hg)].map((_, i) => goal(fid, h, 10 + i)).concat([...Array(ag)].map((_, i) => goal(fid, a, 50 + i)));
const fixtures = [fx(1, 39, 10, 11, 0, 3), fx(2, 39, 12, 13, 1, 0), fx(3, 140, 14, 15, 2, 2), fx(4, 140, 16, 17, 4, 1), fx(5, 39, 18, 19, 1, 1),
  fx(6, 39, 20, 21, 2, 0, '2026-11-30T23:30:00Z'), /* 02:30 Riyadh on Dec 1: not yesterday */ fx(7, 39, 22, 23, 1, 0, '2026-11-30T15:00:00Z', 'PST')];
const events = [...goals(1, 10, 11, 0, 3), ...goals(2, 12, 13, 1, 0), ...goals(3, 14, 15, 2, 2), ...goals(4, 16, 17, 4, 0) /* 4-1 but only 4 events: mismatch */, ...goals(5, 18, 19, 1, 1)];
const standings = [{ competition_id: '39', team_id: '10', rank_position: 1 }, { competition_id: '39', team_id: '11', rank_position: 18 }];
const nodes = {
  'Prepare Window': [win], 'Read V2 Settings': [{ setting_key: 'mode', setting_value: 'SHADOW' }],
  'Read Enabled Seasons': [{ competition_id: '39', is_enabled: true, priority: 1, competition_name: 'Premier League' }, { competition_id: '140', is_enabled: true, priority: 4, competition_name: 'La Liga' }],
  'Read Fixtures Window': fixtures, 'Read Match Events': events, 'Read Match Statistics': [], 'Read Standings': standings,
  'Read V1 Publications 24h': [], 'Read Existing V2 Items': [],
};
const out = runNode('src/v2/v2-06-plan-reels.js', nodes, NOW);
const s = JSON.parse(out.run.summary_json);
assert.strictEqual(s.finished_fixtures, 5, 'yesterday, finished only');
assert.deepStrictEqual(s.quarantined.map(q => q.fixture_id), [4], 'score/events mismatch quarantined');
assert.deepStrictEqual(out.items.map(i => i.publish_key), ['reels:all:2026-11-30:top_results', 'reels:all:2026-11-30:biggest_shock']);
const shock = out.items[1];
assert.deepStrictEqual(JSON.parse(shock.fixture_ids), [1], '18th beating 1st away is the upset');
assert.ok(out.items.every(i => i.status === 'DRAFT' && i.dry_run === true && i.format === 'REEL_9x16'));
assert.strictEqual(JSON.parse(out.items[0].payload_json).size, '1080x1920');
// re-run is idempotent: both keys already planned
const again = runNode('src/v2/v2-06-plan-reels.js', { ...nodes, 'Read Existing V2 Items': out.items }, NOW);
assert.strictEqual(again.items.length, 0);
// cap respected
const full = runNode('src/v2/v2-06-plan-reels.js', { ...nodes, 'Read V1 Publications 24h': [...Array(50)].map(() => ({ publication_status: 'PUBLISHED', published_at: '2026-12-01T06:00:00Z' })) }, NOW);
assert.strictEqual(full.items.length, 0);
assert.deepStrictEqual(JSON.parse(full.run.summary_json).skipped.map(x => x.reason), ['DAILY_CAP', 'DAILY_CAP']);
console.log('V2-06: 9/9 checks passed');
