const assert = require('assert');
const fs = require('fs');
const { runNode } = require('./harness');
const lib = fs.readFileSync('src/sync/changed-rows.lib.js', 'utf8');
const tmp = (f) => { const p = '/tmp/kc_' + f.replace(/\W/g, '_') + '.js'; fs.writeFileSync(p, lib + '\n' + fs.readFileSync(f, 'utf8')); return p; };
const NOW = '2026-12-01T09:00:00Z';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
// WF-01
const comp = (id, name, extra = {}) => ({ competition_id: String(id), competition_name: name, competition_type: 'League', country_name: 'England', country_code: 'GB', logo_url: 'l' + id, source: 'API-Football', last_synced_at: NOW, raw_json: JSON.stringify({ league: { id, name } }), ...extra });
const norm = { records: [comp(39, 'Premier League'), comp(40, 'Championship'), comp(41, 'League One')], record_count: 3, request_count: 1 };
const stored01 = [{ id: 1, ...comp(39, 'Premier League'), last_synced_at: '2026-11-01T00:00:00Z', competition_type: 'League' },
  { id: 2, ...comp(40, 'Championship', { logo_url: 'old' }) }];
const o1 = runNode(tmp('src/sync/wf01-keep-changed.js'), { 'Normalize API Batch': [norm] }, NOW, stored01);
ok(o1.records.map(r => r.competition_id).join() === '40,41', 'only changed (40) + new (41); unchanged 39 skipped despite older last_synced_at');
ok(o1.write_stats.inserted === 1 && o1.write_stats.changed === 1 && o1.write_stats.unchanged === 1, 'stats');
ok(o1.record_count === 3 && o1.request_count === 1, 'normalize fields kept');
const o1b = runNode(tmp('src/sync/wf01-keep-changed.js'), { 'Normalize API Batch': [norm] }, NOW, []);
ok(o1b.records.length === 3, 'empty table -> all inserted');
// null vs '' and number vs string treated equal
const o1c = runNode(tmp('src/sync/wf01-keep-changed.js'), { 'Normalize API Batch': [{ records: [comp(1, 'X', { country_code: '' })] }] }, NOW, [{ id: 9, ...comp(1, 'X', { country_code: null }) }]);
ok(o1c.records.length === 0, "null == ''");
// duplicate stored rows: any differing -> write
const o1d = runNode(tmp('src/sync/wf01-keep-changed.js'), { 'Normalize API Batch': [{ records: [comp(1, 'X')] }] }, NOW, [{ id: 9, ...comp(1, 'X') }, { id: 10, ...comp(1, 'Old') }]);
ok(o1d.records.length === 1, 'duplicate stored row that differs -> rewrite');
// WF-09
const st = (cid, g, team, pts, upd = '2026-12-01T08:00:00+00:00') => ({ standing_key: [cid, 2026, g, team].join('_'), competition_id: String(cid), season_year: 2026, group_name: g, rank_position: 1, team_id: String(team), team_name: 'T' + team, played: 10, wins: 5, draws: 0, losses: 5, goals_for: 9, goals_against: 9, goal_difference: 0, points: pts, form: 'WWLLW', description: '', last_synced_at: NOW, raw_json: JSON.stringify({ team: { id: team }, points: pts, update: upd }) });
const recs = [st(39, 'PL', 1, 30), st(39, 'PL', 2, 20), st(140, 'LL', 3, 10), st(140, 'LL', 4, 9)];
const stored09 = [st(39, 'PL', 1, 30, '2026-11-30T00:00:00+00:00'), st(39, 'PL', 2, 19), st(140, 'LL', 3, 10, 'x'), st(140, 'LL', 4, 9, 'y')].map((r, i) => ({ id: i + 1, ...r, last_synced_at: '2026-11-30T00:00:00Z' }));
const o9 = runNode(tmp('src/sync/wf09-keep-changed.js'), { 'Normalize API Batch': [{ records: recs, record_count: 4 }] }, NOW, stored09);
ok(o9.records.map(r => r.team_id).join() === '2,3', 'PL: only changed team 2 (no heartbeat needed); LL unchanged -> one heartbeat row');
ok(o9.write_stats.changed === 1 && o9.write_stats.heartbeats === 1 && o9.write_stats.unchanged === 3, 'raw_json.update ignored');
const o9b = runNode(tmp('src/sync/wf09-keep-changed.js'), { 'Normalize API Batch': [{ records: recs }] }, NOW, recs.map((r, i) => ({ id: i, ...r })));
ok(o9b.records.length === 2 && o9b.write_stats.heartbeats === 2, 'nothing changed -> exactly one write per group');
console.log('sync keep-changed: ' + n + '/' + n + ' checks passed');
