// WF-26: the selector must produce the same output from the scoped reads as from full drafts/queue/publications.
// argv: <drafts.json> <pubq.json {queue,pubs}> <wf05snap.json {fx}>  (live snapshots). Without args: skipped.
const assert = require('assert'); const fs = require('fs'); const { runNode } = require('./harness');
if (!process.argv[4]) { console.log('wf26-scoped-reads: skipped (needs live snapshots)'); process.exit(0); }
const w = JSON.parse(fs.readFileSync('workflows/' + fs.readdirSync('workflows').find(f => f.endsWith('__qDHcbLEBfMu7UFWA.json')), 'utf8'));
const N = n => w.nodes.find(x => x.name === n);
const SEL = '/tmp/wf26_sel.js'; fs.writeFileSync(SEL, N('Select Hourly Upcoming and Results Slots').parameters.jsCode);
const MQ = '/tmp/wf26_mq.js', MP = '/tmp/wf26_mp.js', MD = '/tmp/wf26_md.js';
const wrap = (f, n) => fs.writeFileSync(f, N(n).parameters.jsCode.replace(/return out;\s*$/, 'return [{json:{rows:out.map(i=>i.json)}}];'));
wrap(MQ, 'Read Existing Queue'); wrap(MP, 'Read Existing Publications'); wrap(MD, 'Read AI Content Drafts');
const J = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const allDrafts = J(process.argv[2]), { queue, pubs } = J(process.argv[3]), fxAll = J(process.argv[4]).fx;
const S = v => v == null ? '' : String(v);
const draftsRead = allDrafts.filter(d => d.platform === 'INSTAGRAM' && d.language === 'en' && d.media_type === 'IMAGE' && d.generation_status === 'COMPLETED');
const quota = [{ data: [{ quota_usage: 5 }] }];
let n = 0;
let withSel = 0;
for (let h = -120; h <= 30; h += 1) {
  const now = Date.parse('2026-12-01T06:00:00Z') + h * 3600e3, iso = new Date(now).toISOString();
  const ksaMid = Date.parse(new Date(now + 3 * 3600e3).toISOString().slice(0, 10) + 'T00:00:00+03:00');
  const lo = new Date(Math.min(ksaMid, now - 8 * 3600e3) - 4 * 3600e3).toISOString().slice(0, 19) + '+00:00', hi = new Date(now + 34 * 3600e3).toISOString().slice(0, 19) + '+00:00';
  const fixtures = fxAll.filter(f => S(f.kickoff_at) >= lo && S(f.kickoff_at) <= hi);
  const ids = [...new Set(fixtures.map(f => String(f.fixture_id)))];
  const likeHit = (r, id) => S(r.draft_key).includes('_' + id + '_');   // SQL LIKE '%_<id>_%' ('_' = any char) is a superset of this
  const week = new Date(now - 7 * 864e5).toISOString();
  const scoped = {
    'Read Drafts By Fixture': draftsRead.filter(d => ids.includes(String(d.fixture_id))),
    'Read Queue By Fixture': queue.filter(q => ids.some(id => likeHit(q, id))), 'Read Queue Recent': queue.filter(q => S(q.created_at) >= week),
    'Read Publications By Fixture': pubs.filter(p => ids.some(id => likeHit(p, id))), 'Read Publications Recent': pubs.filter(p => S(p.published_at) >= week),
  };
  const d = runNode(MD, scoped, iso).rows, q = runNode(MQ, scoped, iso).rows, p = runNode(MP, scoped, iso).rows;
  const base = { 'Read Stored Fixtures': fixtures, 'Read IG Publishing Quota': quota };
  const full = runNode(SEL, { ...base, 'Read AI Content Drafts': draftsRead, 'Read Existing Queue': queue, 'Read Existing Publications': pubs }, iso);
  const part = runNode(SEL, { ...base, 'Read AI Content Drafts': d, 'Read Existing Queue': q, 'Read Existing Publications': p }, iso);
  assert.deepStrictEqual(part, full, 'selector output differs at ' + iso);
  if ((full.selected_slots || []).length) withSel++;
  // Prepare Final Media Approvals: "already queued" must hold for every queue id the full table has for a window fixture
  const qIds = new Set(q.map(r => String(r.queue_id)));
  for (const r of queue) if (ids.some(id => S(r.queue_id).includes('_' + id + '_') || S(r.queue_id).endsWith('_' + id + '_FT'))) assert.ok(qIds.has(String(r.queue_id)), 'queued id missing ' + r.queue_id);
  n++;
  if (h % 24 === 0) console.log(`${iso}: fixtures ${fixtures.length}, drafts ${d.length}/${draftsRead.length}, queue ${q.length}/${queue.length}, pubs ${p.length}/${pubs.length}, slots ${(full.selected_slots || []).length}`);
}
console.log('WF-26 scoped reads: selector output identical at ' + n + ' points in time (' + withSel + ' with selected slots)');
