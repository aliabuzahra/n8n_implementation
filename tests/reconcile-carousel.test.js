// Provider Result Reconciliation, NOT_PUBLISHED carousels (2026-12-03): the lead is re-queued without a container and
// the slides that still hold the failed attempt's child containers are cleared too, so WF-26 can rebuild the carousel.
// Values from the real Copa del Rey case of 1 Dec 23:20Z (queue rows 1277 lead, 1278/1270/1271 slides).
const assert = require('assert');
const { runNode } = require('./harness');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const NOW = '2026-12-02T02:45:00Z', H = 3600000, t0 = Date.parse('2026-12-01T23:20:26Z');
const KIDS = '18140603530784495,18140603560784495,18140601637784495,18140601685784495';
const lead = { id: 1277, queue_id: 'QUEUE_FINAL_FINAL_MATCH_RESULTS_EN_1651664_FT', queue_status: 'UNKNOWN', platform: 'INSTAGRAM', updated_at: '2026-12-01T23:20:26.429Z', provider_container_id: '18140603530784495',
  draft_key: 'DRAFT_INSIGHT_CLASS_FULLTIME_1651664_INSTAGRAM_en', last_error: 'PROVIDER_RESULT_RECONCILIATION_REQUIRED',
  details_json: JSON.stringify({ publish_attempt: { at: '2026-12-01T23:20:26.429Z', container_id: '18140603677784495', parent_container: true, children: KIDS, caption: 'Copa del Rey caption' } }) };
const slide = (id, fid, container, extra = {}) => ({ id, queue_id: `QUEUE_FINAL_FINAL_MATCH_RESULTS_EN_${fid}_FT`, queue_status: 'QUEUED', platform: 'INSTAGRAM', updated_at: '2026-12-01T23:19:52.405Z', provider_container_id: container, draft_key: `DRAFT_INSIGHT_CLASS_FULLTIME_${fid}_INSTAGRAM_en`, details_json: '{}', ...extra });
const queued = [slide(1278, 1651668, '18140603560784495'), slide(1270, 1651672, '18140601637784495'), slide(1271, 1651681, '18140601685784495'),
  slide(9999, 1, '555555555555')];   // decoy: not a child of this carousel
const cand = (row, carousel, status) => ({ row_id: row.id, queue_id: row.queue_id, updated_at: row.updated_at, is_carousel: carousel, parent_known: true,
  published_container_id: carousel ? '18140603677784495' : row.provider_container_id, row_container_id: row.provider_container_id, any_container_evidence: true, direct_media_id: '',
  expected_caption: 'caption ' + row.id, headline: '', container_created_ms: t0, last_activity_ms: t0, window_lo: t0 - 2 * 60000, window_hi: t0 + 25 * H, prior_decision: '' });
const run = ({ mode = 'LIVE', rows = [lead], carousel = true, status = 'ERROR', pubs = [], queue = queued } = {}) => runNode('src/reconcile/decide.js', {
  'Plan Reconciliation Batch': [{ mode, candidates: rows.map(r => cand(r, carousel, status)) }],
  'Read Instagram Media Window': [{ data: [{ id: '1', caption: 'something else', media_type: 'IMAGE', timestamp: '2026-12-01T23:30:00+0000' }], paging: {} }],
  'Read Publications': pubs, 'Emit Container Checks': rows.map(r => ({ row_id: r.id, container_id: carousel ? '18140603677784495' : r.provider_container_id })),
  'Read Container Status (Live)': rows.map(r => ({ id: carousel ? '18140603677784495' : r.provider_container_id, status_code: status, status })),
  'Read Unknown Queue': rows, 'Read Queued Rows': queue,
}, NOW);

// 1) carousel never published: lead without container, its three slides cleared, decoy untouched
let o = run();
eq(o.decisions[0].decision, 'NOT_PUBLISHED', 'container ERROR, no matching post');
const byId = new Map(o.writes.map(w => [w.row_id, w]));
eq(byId.get(1277).provider_container_id, '', 'lead re-queued without a container (was: kept)');
eq(byId.get(1277).queue_status, 'QUEUED', 'lead back to QUEUED');
eq([...byId.keys()].sort((a, b) => a - b), [1270, 1271, 1277, 1278], 'lead + the three slides of this carousel, not the decoy');
for (const id of [1270, 1271, 1278]) {
  const w = byId.get(id);
  ok(w.provider_container_id === '' && w.expected_status === 'QUEUED' && w.queue_status === 'QUEUED', `slide ${id} cleared with a QUEUED CAS`);
  ok(JSON.parse(w.details_json).reconciliation_sibling_reset.old_container_id.length > 0, `slide ${id} keeps the old container id as evidence`);
}
eq(o.decisions[0].sibling_resets.sort(), [1270, 1271, 1278], 'decision lists the reset slides');

// 2) a slide that went out in a published carousel is never touched
o = run({ pubs: [{ id: 1, publication_status: 'PUBLISHED', queue_id: 'QUEUE_FINAL_FINAL_MATCH_RESULTS_EN_1651660_FT', platform_post_id: '77', raw_json: JSON.stringify({ fixture_ids: [1651660, 1651672] }) }] });
ok(!o.writes.some(w => w.row_id === 1270), 'slide of fixture 1651672 already published elsewhere is left alone');
ok(o.writes.some(w => w.row_id === 1271), 'other slides still cleared');

// 3) single image: a FINISHED container under 23 h is still reused (unchanged)
const single = { ...lead, id: 500, queue_id: 'QUEUE_FINAL_FINAL_MATCH_RESULTS_EN_1557491_FT', provider_container_id: '18140601565784495', details_json: JSON.stringify({ publish_attempt: { at: '2026-12-01T23:20:26.429Z', container_id: '18140601565784495' } }) };
o = run({ rows: [single], carousel: false, status: 'FINISHED' });
eq(o.writes.map(w => [w.row_id, w.provider_container_id]), [[500, '18140601565784495']], 'single post keeps its FINISHED container; no sibling writes');

// 4) AUDIT: nothing written, but the count includes the slides
o = run({ mode: 'AUDIT' });
eq(o.writes, [], 'AUDIT writes nothing');
eq(o.writes_suppressed_in_audit, 4, 'lead + 3 slides would be written');
console.log(`Reconcile carousel: ${checks}/${checks} checks passed`);
