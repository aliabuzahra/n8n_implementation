// WF-C13: reading only fixtures synced in the last 7 days must give the same withdrawals as reading all fixtures.
// argv[2] = directory with events/changes/classes/insights/drafts/content/queue.json, argv[3] = wf05snap.json (fx).
const assert = require('assert'); const fs = require('fs'); const { runNode } = require('./harness');
const w = JSON.parse(fs.readFileSync('workflows/' + fs.readdirSync('workflows').find(f => f.endsWith('__nBvagnzJMjpXBjLS.json')), 'utf8'));
fs.writeFileSync('/tmp/c13_plan.js', w.nodes.find(n => n.name === 'Plan Source Withdrawals').parameters.jsCode);
if (!process.argv[3]) { console.log('c13-fixture-window: skipped (needs <c13 dir> <wf05snap.json> from a live snapshot)'); process.exit(0); }
const dir = process.argv[2], L = n => JSON.parse(fs.readFileSync(dir + '/' + n + '.json', 'utf8'));
const fx = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).fx;
const now = Date.now(), cut = new Date(now - 7 * 86400000).toISOString();
const base = { 'Read Events': L('events'), 'Read Changes': L('changes'), 'Read Classifications': L('classes'), 'Read Insights': L('insights'), 'Read Drafts': L('drafts'), 'Read Content': L('content'), 'Read Queue': L('queue') };
const strip = o => { delete o.stamp; return o; };
const full = strip(runNode('/tmp/c13_plan.js', { ...base, 'Read Fixture Snapshots': fx }, new Date(now).toISOString()));
const win = fx.filter(r => String(r.last_synced_at ?? '') >= cut);
const part = strip(runNode('/tmp/c13_plan.js', { ...base, 'Read Fixture Snapshots': win }, new Date(now).toISOString()));
assert.deepStrictEqual(part, full);
// which FULLTIME changes even reference a fixture outside the window and not yet withdrawn?
const inWin = new Set(win.map(f => String(f.fixture_id)));
const risky = L('changes').filter(c => c.change_type === 'FULLTIME' && c.processing_status !== 'WITHDRAWN' && !inWin.has(String(c.fixture_id)));
console.log(`fixtures ${fx.length} -> ${win.length}; withdrawals identical ${JSON.stringify(full.counts)}; FULLTIME changes outside window (already evaluated): ${risky.length}`);
