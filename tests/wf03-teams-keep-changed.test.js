// Runs the WF-03 Normalize node exactly as stored in the workflow JSON (T03 + changed-teams filter).
const assert = require('assert'); const fs = require('fs'); const glob = p => fs.readdirSync('workflows').filter(f => f.endsWith(p)).map(f => 'workflows/' + f);
const { runNode } = require('./harness');
const w = JSON.parse(fs.readFileSync(glob('__sqnauer7qMPaZ7Xt.json')[0], 'utf8'));
const code = w.nodes.find(n => n.name === 'Normalize API Batch').parameters.jsCode;
fs.writeFileSync('/tmp/wf03_norm.js', code);
const team = (id, name, logo = 'L' + id) => ({ id, name, logo });
const fx = (id, h, a, date = '2026-12-02T18:00:00+00:00') => ({ fixture: { id, date, timezone: 'UTC', status: { short: 'NS' }, venue: { id: 1, name: 'V' } }, league: { id: 39, season: 2026 }, teams: { home: h, away: a }, goals: { home: null, away: null } });
const resp = { api_ok: true, endpoint: 'fixtures', api_response: { response: [fx(1, team(10, 'Arsenal'), team(11, 'Chelsea')), fx(2, team(12, 'Spurs'), team(13, 'Leeds'))] } };
const nodes = { 'Build API Workload': [{ jobs: [{}], selected_count: 1 }], 'Load Selected Competition Seasons': [{ competition_id: '39', season_year: 2026 }],
  'Read Existing Fixture IDs': [{ fixture_id: '1', raw_json: JSON.stringify(fx(1, team(10, 'Arsenal'), team(11, 'Chelsea'))) }],
  'Read Existing Teams': [{ team_id: '10', team_name: 'Arsenal', logo_url: 'L10', raw_json: '{"other":1}' }, { team_id: '11', team_name: 'Chelsea', logo_url: 'old' }, { team_id: '12', team_name: 'Spurs', logo_url: 'L12', venue_name: 'x' }] };
const o = runNode('/tmp/wf03_norm.js', nodes, '2026-12-01T09:00:00Z', [resp]);
assert.deepStrictEqual(o.teams.map(t => t.team_id), ['11', '13'], 'changed logo (11) + new team (13); 10 and 12 unchanged');
assert.strictEqual(o.team_count, 4); assert.deepStrictEqual(o.team_write_stats, { total: 4, inserted: 1, changed: 1, heartbeats: 0, unchanged: 2 });
assert.deepStrictEqual(o.records.map(r => r.fixture_id), ['2'], 'T03: only new fixture inserted');
const o2 = runNode('/tmp/wf03_norm.js', { ...nodes, 'Read Existing Teams': [] }, '2026-12-01T09:00:00Z', [resp]);
assert.strictEqual(o2.teams.length, 4, 'empty teams table -> all written');
console.log('WF-03 teams keep-changed: 5/5 checks passed');
