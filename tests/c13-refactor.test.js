// WF-C13 refactor: simulate the new scoped-read chain node by node (data table filters + per-key lookups) and compare
// the withdrawals with the ORIGINAL planner reading full tables. Live snapshot: argv[2] = dir with the 7 tables,
// argv[3] = wf05snap.json (fixtures). Synthetic corruption scenarios always run.
const assert = require('assert'); const fs = require('fs'); const { runNode } = require('./harness');
const w = JSON.parse(fs.readFileSync('workflows/' + fs.readdirSync('workflows').find(f => f.endsWith('__nBvagnzJMjpXBjLS.json')), 'utf8'));
const node = n => w.nodes.find(x => x.name === n);
const tmp = (n, code) => { const p = '/tmp/c13_' + n.replace(/\W/g, '_') + '.js'; fs.writeFileSync(p, code); return p; };
const ORIG = tmp('orig', fs.readFileSync('src/c13/plan-original.js', 'utf8'));
const S = v => v == null ? '' : String(v);
let MATCH_NOW = Date.now();   // set per run: expressions like new Date(Date.now() - 2*86400000) use the simulated clock
function match(row, conds, json) {
  return conds.every(c => { let v = c.keyValue; if (typeof v === 'string' && v.startsWith('={{')) { const e = v.slice(3, -2).trim();
      v = e === 'false' ? false : e === '$json.key' ? json.key : /Date\.now\(\)/.test(e) ? new Function('Date', 'return (' + e + ')')(Object.assign(function (...a) { return new Date(...a); }, { now: () => MATCH_NOW })) : v; }
    const rv = row[c.keyName]; if (c.condition === 'eq') return typeof v === 'boolean' ? rv === v : S(rv) === S(v); if (c.condition === 'neq') return S(rv) !== S(v);
    if (c.condition === 'gte') return S(rv) >= S(v); if (c.condition === 'lte') return S(rv) <= S(v); throw new Error(c.condition); });
}
const TABLE = { AJiefeycRN7rKKNX: 'events', fwKnszlOq7Z8VHlJ: 'changes', '3Y5TDhzXen7VC7fM': 'classes', '2lYRaLSXfIzZzAfE': 'insights', yhmyXTcpK2hvrAej: 'drafts', OQu4zDblqa7iU46w: 'content', uLmtugZdxiV2Dq1O: 'queue' };
function runNew(db, fx, nowIso) {
  MATCH_NOW = Date.parse(nowIso);
  const out = { 'Read Fixture Snapshots': fx };
  // walk the chain from Read Fixture Snapshots to Plan Source Withdrawals
  let cur = 'Read Fixture Snapshots'; let input = fx;
  let loads = 0;
  while (true) {
    const next = w.connections[cur].main[0][0].node, n = node(next);
    if (n.type === 'n8n-nodes-base.dataTable') {
      const rows = db[TABLE[n.parameters.dataTableId.value]], conds = n.parameters.filters.conditions;
      const items = n.executeOnce ? [input[0] || {}] : (input.length ? input : [{}]);
      let res = []; for (const it of items) res.push(...rows.filter(r => match(r, conds, it)));
      loads += res.length; out[next] = res.length ? res : [{}];
    } else {
      out[next] = next === 'Plan Source Withdrawals' ? [runNode(tmp(next, n.parameters.jsCode), out, nowIso)]
        : (() => { const code = n.parameters.jsCode.replace(/return ([^;]*);\s*$/, 'return [{json:{__items:$1}}];'); return runNode(tmp(next, code), out, nowIso).__items.map(i => i.json); })();
    }
    input = out[next]; cur = next;
    if (next === 'Plan Source Withdrawals') return { plan: out[next][0], loads };
  }
}
function runOld(db, fx, nowIso) {
  return runNode(ORIG, { 'Read Fixture Snapshots': fx, 'Read Events': db.events, 'Read Changes': db.changes, 'Read Classifications': db.classes, 'Read Insights': db.insights, 'Read Drafts': db.drafts, 'Read Content': db.content, 'Read Queue': db.queue }, nowIso);
}
const ids = p => Object.fromEntries(Object.entries(p.actions).map(([k, a]) => [k, a.map(r => r.id).sort((x, y) => x - y)]));
function compare(label, db, fx, nowIso, expectReview = 0) {
  const old = runOld(db, fx, nowIso), neu = runNew(db, fx, nowIso);
  const oldIds = ids(old), newIds = ids(neu.plan);
  const reviewIds = (neu.plan.needs_review || []).map(r => r.id);
  oldIds.Queue = oldIds.Queue.filter(id => !reviewIds.includes(id));
  assert.deepStrictEqual(newIds, oldIds, label);
  assert.strictEqual(reviewIds.length, expectReview, label + ' needs_review');
  const total = Object.values(db).reduce((a, t) => a + t.length, 0);
  console.log(`${label}: identical withdrawals ${JSON.stringify(neu.plan.counts)}; rows loaded ${neu.loads} of ${total}`);
}
const NOW = new Date().toISOString();
let db, fx;
if (process.argv[3]) {
  const L = n => JSON.parse(fs.readFileSync(process.argv[2] + '/' + n + '.json', 'utf8'));
  db = { events: L('events'), changes: L('changes'), classes: L('classes'), insights: L('insights'), drafts: L('drafts'), content: L('content'), queue: L('queue') };
  fx = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).fx.filter(r => String(r.last_synced_at ?? '') >= new Date(Date.now() - 7 * 864e5).toISOString());
  compare('live snapshot', db, fx, NOW);
}
// synthetic: one chain per root cause, plus decoys
let id = 1; const mk = o => ({ id: id++, ...o });
const syn = { events: [], changes: [], classes: [], insights: [], drafts: [], content: [], queue: [] };
function chain(tag, change, qstatus = 'QUEUED', extra = {}) {
  syn.changes.push(mk({ change_key: 'C' + tag, change_type: 'GOAL', processing_status: 'COMPLETED', fixture_id: '9', competition_id: '39', detected_at: NOW, ...change }));
  syn.classes.push(mk({ classification_key: 'K' + tag, change_key: 'C' + tag, classification_status: 'COMPLETED', record_status: 'NEW' }));
  syn.insights.push(mk({ insight_key: 'I' + tag, change_key: extra.insightChange ?? 'C' + tag, classification_key: 'K' + tag, insight_status: 'COMPLETED' }));
  syn.drafts.push(mk({ draft_key: 'D' + tag, insight_key: 'I' + tag, generation_status: 'COMPLETED', approval_status: 'APPROVED' }));
  syn.content.push(mk({ content_id: 'X' + tag, draft_key: extra.contentDraft ?? 'D' + tag, insight_key: 'I' + tag, validation_status: 'APPROVED' }));
  syn.queue.push(mk({ queue_id: 'Q' + tag, draft_key: extra.queueDraft ?? 'D' + tag, content_id: 'X' + tag, queue_status: qstatus, ...(extra.queue || {}) }));
}
syn.events.push(mk({ event_key: 'E1', is_current: false, last_synced_at: NOW }), mk({ event_key: 'E2', is_current: true, last_synced_at: NOW }));
chain('withdrawn', { processing_status: 'WITHDRAWN' });
chain('event', { event_key: 'E1' });
chain('ok-event', { event_key: 'E2' });                                   // decoy: current event
chain('final', { change_type: 'FULLTIME', details_json: JSON.stringify({ snapshot: { match_status: 'FT', home_goals: 1, away_goals: 0, score_observed_at: '2026-11-30T20:00:00Z' } }) });
chain('final-ok', { change_type: 'FULLTIME', fixture_id: '8', details_json: JSON.stringify({ snapshot: { match_status: 'FT', home_goals: 2, away_goals: 2, score_observed_at: '2026-11-30T20:00:00Z' } }) });
chain('via-class', { processing_status: 'WITHDRAWN' }, 'QUEUED', { insightChange: 'C-other' });   // insight reached only via classification
chain('content-only', { processing_status: 'WITHDRAWN' }, 'QUEUED', { contentDraft: 'D-none', queueDraft: 'D-none' }); // queue reached only via content
chain('published', { processing_status: 'WITHDRAWN' }, 'PUBLISHED');
chain('inflight', { processing_status: 'WITHDRAWN' }, 'PUBLISHING');
chain('unknown', { processing_status: 'WITHDRAWN' }, 'UNKNOWN');
chain('claimed', { processing_status: 'WITHDRAWN' }, 'QUEUED', { queue: { claim_token: 't', lock_expires_at: new Date(Date.now() + 6e5).toISOString() } });
const sfx = [{ id: 1, fixture_id: '9', competition_id: '39', snapshot_version: 3, match_status: 'FT', home_goals: 1, away_goals: 1, last_synced_at: '2026-11-30T21:00:00Z', raw_json: '{}' },
             { id: 2, fixture_id: '8', competition_id: '39', snapshot_version: 3, match_status: 'FT', home_goals: 2, away_goals: 2, last_synced_at: '2026-11-30T21:00:00Z', raw_json: '{}' }];
compare('synthetic', syn, sfx, NOW, 3);
const plan = runNew(syn, sfx, NOW).plan;
assert.deepStrictEqual(plan.needs_review.map(r => r.queue_id).sort(), ['Qclaimed', 'Qinflight', 'Qunknown']);
assert.ok(plan.actions.Queue.some(q => q.queue_id === 'Qcontent-only') && plan.actions.Insights.some(i => i.insight_key === 'Ivia-class'));
assert.ok(!plan.actions.Changes.some(c => c.change_key === 'Cfinal-ok') && plan.actions.Changes.some(c => c.change_key === 'Cfinal'));
// 2026-12-01 (a9311740): WF-C13 only looks at non-current events and WITHDRAWN changes from the last 2 days.
// An older withdrawn change (and its descendants) is deliberately ignored; the original full-table planner would act on it.
const OLD = new Date(Date.now() - 3 * 864e5).toISOString();
chain('old-withdrawn', { processing_status: 'WITHDRAWN', detected_at: OLD });
syn.events.push(mk({ event_key: 'E-old', is_current: false, last_synced_at: OLD }));
chain('old-event', { event_key: 'E-old', detected_at: OLD });
const plan2 = runNew(syn, sfx, NOW).plan;
for (const tag of ['old-withdrawn', 'old-event']) assert.ok(!plan2.actions.Drafts.some(d => d.draft_key === 'D' + tag) && !plan2.actions.Queue.some(q => q.queue_id === 'Q' + tag), tag + ' is outside the 2-day window');
assert.ok(plan2.actions.Drafts.some(d => d.draft_key === 'Dwithdrawn'), 'recent withdrawn change still handled');
console.log('C13 refactor: all checks passed');
