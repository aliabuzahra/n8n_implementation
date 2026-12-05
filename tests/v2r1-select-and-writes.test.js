// V2-R1 Task 5: Select Rows (kill switch, N = 3 oldest eligible rows), Plan Writes (blobs + CAS updates) and
// CAS Cleanup (blobs to delete when the row changed between read and write; Review Focus 4 and 5).
// Queue rows are synthetic but use V2_publish_queue's real columns and the payload shapes of rows 84-96.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { runNodeAsync } = require('./harness-async');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SELECT = read('src/v2r1/select-rows.js');
const PLAN = read('src/v2r1/sha256.js') + '\n' + read('src/v2r1/plan-writes.js'); // node code = sha256 + plan-writes
const CLEANUP = read('src/v2r1/cas-cleanup.js');
const NOW = '2026-12-03T08:00:00.000Z';
const MEDIA = 'https://vmi3593541.contaboserver.net/webhook/leaguesroundup-v2-media?asset=';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const rejects = async (p, re, m) => { await assert.rejects(p, re, m); checks++; };

const SETTINGS = (extra = {}) => Object.entries({ mode: 'SHADOW', publish_enabled: 'false', ...extra })
  .map(([setting_key, setting_value]) => ({ setting_key, setting_value }));

const slide = (fid, ko) => ({ fixture_id: fid, home: 'Home ' + fid, away: 'Away ' + fid, kickoff_ksa: ko, venue: 'V', status: 'NS' });
const row = (id, o = {}) => ({
  id, publish_key: `upcoming:39:2026-12-03:post:${id}`, content_type: 'UPCOMING', format: 'FEED_CAROUSEL', platform: 'INSTAGRAM',
  status: 'DRAFT', dry_run: true, is_test: false, competition_name: 'Premier League', league_id: '39',
  scheduled_at: '2026-12-03T10:00:00.000Z', updated_at: `2026-12-03T07:00:0${id % 10}.000Z`, render_attempts: null,
  attempt_count: 0, max_attempts: 3,
  payload_json: JSON.stringify({ title: 'UPCOMING', size: '1080x1350', slides: [slide(100 + id, '2026-12-03 20:00'), slide(200 + id, '2026-12-03 22:00')] }),
  ...o,
});
const STANDINGS_PAYLOAD = {
  title: 'Ligue 1 STANDINGS', size: '1080x1920', competition_id: 61, season_year: 2026, round: 'Regular Season - 12', group: 'Ligue 1',
  rows: [1, 2, 3, 4].map(r => ({ rank: r, team: 'T' + r, played: 12, won: 5, drawn: 2, lost: 5, gd: 0, points: 17, form: 'WDLWW' })),
};

const select = (rows, settings = SETTINGS()) => runNodeAsync(SELECT, { 'Read V2 Settings': settings, 'Read Draft Rows': rows }, NOW).then(r => r.map(i => i.json));

const nodeCode = (file, name) => {
  const w = JSON.parse(read('workflows/' + file));
  return ((w.activeVersion && w.activeVersion.nodes) || w.nodes).find(n => n.name === name).parameters.jsCode;
};
function testCopies() {
  const q1 = nodeCode('LR-V2-Q1-Queue-Step-Enqueue-SHADOW-inactive__mOviNZ6LRBhJbuIP.json', 'Plan Queue Step');
  const fn = s => s.slice(s.indexOf('function validUntil(r) {'), s.indexOf('\n}\n', s.indexOf('function validUntil(r) {')) + 2);
  ok(fn(SELECT).length > 100 && fn(SELECT) === fn(q1), 'validUntil identical to Q1 Plan Queue Step');
  for (const helper of ['const ms = ', 'const ctype = ', 'const payloadOf = ', 'const ksaToMs = ', 'const DAY = ']) {
    const line = s => s.split('\n').find(l => l.startsWith(helper));
    ok(line(SELECT) && line(SELECT) === line(q1), `${helper.trim()} identical to Q1`);
  }
  const q4 = nodeCode('LR-V2-Q4-IG-Dry-Run-Adapter-SHADOW-no-HTTP-inactive__BlUuGLXQigTJoR0P.json', 'Dry-Run Validate');
  const lines = s => s.split('\n').filter(l => l.includes('settings') && !l.startsWith('//') && !l.includes('upcoming_story') && !l.includes('max_slides'));
  eq(lines(SELECT).map(l => l.replace('this renderer', 'this adapter')), lines(q4), 'settings read + KILL_SWITCH checks identical to Q4 (adapter -> renderer)');
}

async function testSelect() {
  testCopies();
  // Kill switch: same two throws as Q4's Dry-Run Validate.
  await rejects(select([row(1)], SETTINGS({ mode: 'LIVE' })), /^Error: KILL_SWITCH: .*mode=SHADOW and publish_enabled=false \(got mode=LIVE, publish_enabled=false\)/, 'mode LIVE throws');
  await rejects(select([row(1)], SETTINGS({ publish_enabled: 'true' })), /^Error: KILL_SWITCH: /, 'publish_enabled true throws');
  await rejects(select([row(1)], [{ setting_key: 'mode', setting_value: 'SHADOW' }]), /^Error: KILL_SWITCH: mode\/publish_enabled missing/, 'missing publish_enabled throws');
  await rejects(select([row(1)], []), /^Error: KILL_SWITCH: /, 'empty settings throws');

  const rows = [
    row(1, { scheduled_at: '2026-12-03T10:00:00.000Z' }),
    row(2, { content_type: 'RESULTS', publish_key: 'results:39:2026-12-02:post', scheduled_at: '2026-12-02T09:00:00.000Z', render_attempts: 1,
      payload_json: JSON.stringify({ slides: [{ fixture_id: 302, home: 'A', away: 'B', score: '1-0', status: 'FT', kickoff_ksa: '2026-12-02 18:00' }] }) }),
    row(3, { content_type: 'STANDINGS', format: 'STORY', publish_key: 'standings:61:2026-12-03:story', competition_name: 'Ligue 1',
      scheduled_at: '2026-12-03T06:00:00.000Z', status: 'APPROVED', is_test: true, payload_json: JSON.stringify(STANDINGS_PAYLOAD) }),
    row(4, { format: 'STORY', publish_key: 'upcoming:81:2026-12-03:story', competition_name: 'DFB Pokal', scheduled_at: '2026-12-01T00:00:00.000Z',
      payload_json: JSON.stringify({ title: 'UPCOMING FIXTURES', size: '1080x1920', rows: [slide(401, '2026-12-03 22:00')] }) }),
    row(5, { format: 'REEL_9x16', content_type: 'REEL_RESULTS', scheduled_at: '2026-11-01T00:00:00.000Z' }),
    row(6, { dry_run: false, scheduled_at: '2026-11-01T00:00:00.000Z' }),
    row(7, { scheduled_at: '2026-11-30T00:00:00.000Z', payload_json: JSON.stringify({ slides: [slide(701, '2026-12-02 20:00')] }) }), // kicked off
    row(8, { status: 'RENDERED', scheduled_at: '2026-11-01T00:00:00.000Z' }),
    row(9, { platform: 'FACEBOOK', scheduled_at: '2026-11-01T00:00:00.000Z' }),
    row(10, { content_type: 'POSTPONED', scheduled_at: '2026-12-03T12:00:00.000Z' }),
    row(11, { content_type: 'RESULTS', scheduled_at: '2026-11-01T00:00:00.000Z', payload_json: JSON.stringify({ valid_until: '2026-12-03T07:59:00Z', slides: [slide(1101, '')] }) }),
    row(12, { content_type: 'STANDINGS', format: 'STORY', scheduled_at: '2026-12-02T07:00:00.000Z', payload_json: JSON.stringify(STANDINGS_PAYLOAD) }), // scheduled + 1 day passed
    row(13, { format: 'reel_9x16', scheduled_at: '2026-11-01T00:00:00.000Z' }),
    row(14, { status: 'SUPERSEDED', scheduled_at: '2026-11-01T00:00:00.000Z' }),
  ];
  const out = await select(rows);
  eq(out.map(r => r.queue_row_id), [2, 3, 1], 'picks the 3 oldest eligible by scheduled_at; REEL, dry_run false, expired, RENDERED, other platform, UPCOMING+STORY skipped');
  const [r2, r3, r1] = out;
  eq(r1.kind, 'card', 'UPCOMING feed is a card');
  eq(r2.kind, 'card', 'RESULTS feed is a card');
  eq(r3.kind, 'standings_story', 'STANDINGS STORY is a standings story');
  eq(r1.slides.map(s => s.fixture_id), [101, 201], 'card slides unpacked from payload_json');
  eq([r1.publish_key, r1.content_type, r1.format, r1.status, r1.updated_at, r1.is_test, r1.competition_name, r1.render_attempts],
    ['upcoming:39:2026-12-03:post:1', 'UPCOMING', 'FEED_CAROUSEL', 'DRAFT', '2026-12-03T07:00:01.000Z', false, 'Premier League', 0], 'card row fields; render_attempts null -> 0');
  eq(r2.render_attempts, 1, 'render_attempts carried');
  eq([r3.status, r3.is_test, r3.competition_id, r3.season_year, r3.round, r3.group, r3.rows.length],
    ['APPROVED', true, 61, 2026, 'Regular Season - 12', 'Ligue 1', 4], 'standings story fields for Prepare Story Rows');
  ok(!('rows' in r1) && !('slides' in r3), 'card has slides only, story has rows only');

  // upcoming_story_enabled must be the string 'true'.
  for (const v of ['TRUE', '1', 'yes', 'false']) {
    const o = await select(rows, SETTINGS({ upcoming_story_enabled: v }));
    ok(!o.some(r => r.queue_row_id === 4), `upcoming story stays excluded for upcoming_story_enabled=${v}`);
  }
  const en = await select(rows, SETTINGS({ upcoming_story_enabled: 'true' }));
  eq(en.map(r => r.queue_row_id), [4, 2, 3], 'enabled: UPCOMING+STORY selected (oldest first)');
  eq([en[0].kind, en[0].competition_name, en[0].rows.map(r => r.fixture_id)], ['upcoming_story', 'DFB Pokal', [401]], 'upcoming story fields');

  // Ties on scheduled_at break by id; missing scheduled_at goes last; fewer than N eligible rows -> all of them.
  const tie = await select([row(22), row(21), row(23, { scheduled_at: null, content_type: 'RESULTS' })]);
  eq(tie.map(r => r.queue_row_id), [21, 22, 23], 'tie by id, null scheduled_at last');
  eq(await select([row(8, { status: 'RENDERED' })]), [], 'no eligible rows -> no items');
  // Unrenderable combinations are not selected.
  eq(await select([row(31, { content_type: 'NEWS' }), row(32, { content_type: 'STANDINGS', format: 'FEED_CAROUSEL' })]), [], 'no renderer -> not selected');
  // kind uses the exact strings the renderers compare, so every selected row reaches exactly one renderer
  eq(await select([row(33, { content_type: 'STANDINGS', format: 'story' }), row(34, { content_type: 'results' })]), [], 'non-uppercase content_type/format -> not selected');
  // Bad payload_json is selected (the renderer fails it and render_attempts counts it), not silently skipped.
  const bad = await select([row(41, { content_type: 'RESULTS', payload_json: '{oops' })]);
  eq([bad.length, bad[0].slides], [1, undefined], 'unparsable payload still selected, slides undefined');
}

// ---------- Plan Writes ----------
const jpg = (seed, n = 1000) => Buffer.concat([Buffer.from([0xff, 0xd8]), crypto.createHash('sha256').update(String(seed)).digest(), Buffer.alloc(n)]);
const okSlide = (qid, no, o = {}) => {
  const b = jpg(qid + ':' + no);
  return { queue_row_id: qid, slide_no: no, ok: true, template: 'v4', width: 1080, height: 1350, bytes: b.length,
    sha256: crypto.createHash('sha256').update(b).digest('hex'), jpg_base64: b.toString('base64'), model: { home: 'x' }, ...o };
};
const sel = (id, kind, o = {}) => ({ queue_row_id: id, publish_key: `k:${id}`, content_type: kind === 'card' ? 'UPCOMING' : 'STANDINGS', format: kind === 'card' ? 'FEED_CAROUSEL' : 'STORY',
  updated_at: `2026-12-03T07:00:00.00${id % 10}Z`, status: 'DRAFT', render_attempts: 0, is_test: false, competition_name: 'C', kind, ...o });
// Generate Key Pool (n8n Crypto node, generate hex, 640 chars): the Select Rows item + key_pool.
const pool = () => crypto.randomBytes(320).toString('hex');
const plan = (selected, slides, pools = selected.map(s => ({ ...s, key_pool: pool() }))) =>
  runNodeAsync(PLAN, { 'Select Rows': selected, 'Generate Key Pool': pools }, NOW, { inputItems: slides }).then(r => { eq(r.length, 1, 'plan writes gives one item'); return r[0].json; });
const BLOB_KEYS = ['asset_key', 'queue_row_id', 'publish_key', 'slide_no', 'sha256', 'width', 'height', 'bytes', 'data_base64', 'template', 'created_at', 'is_test'].sort();

async function testPlan() {
  const A = sel(1, 'card', { slides: [{}, {}, {}, {}] });
  const B = sel(2, 'card', { content_type: 'RESULTS', render_attempts: 1, slides: [{}, {}] });
  const C = sel(3, 'standings_story', { render_attempts: 2 });
  const D = sel(4, 'standings_story', { is_test: true });
  const slides = [
    okSlide(1, 3), okSlide(2, 1), okSlide(1, 1), okSlide(4, 1, { template: 'standings_story', height: 1920, model: undefined }),
    { queue_row_id: 2, slide_no: 2, ok: false, error: 'fixture 9002 not finished (NS)' }, // Review Focus 5
    okSlide(1, 4), { action: 'FAIL', queue_row_id: 3, slide_no: 1, ok: false, error: 'ROW_COUNT: 3 (allowed 4-36)' }, okSlide(1, 2, { template: 'v3' }),
  ];
  const p = await plan([A, B, C, D], slides);

  // Row A: all four ok -> RENDERED.
  const blobsA = p.blobs.filter(b => b.queue_row_id === 1);
  eq(blobsA.map(b => b.slide_no), [1, 2, 3, 4], 'row A: 4 blobs in slide order');
  ok(blobsA.every(b => /^[0-9a-f]{32}$/.test(b.asset_key)), 'asset keys are 32 lowercase hex');
  eq(new Set(p.blobs.map(b => b.asset_key)).size, p.blobs.length, 'asset keys unique');
  eq(Object.keys(blobsA[0]).sort(), BLOB_KEYS, 'blob has exactly the V2_media_blobs columns (no model/action/jpg_base64)');
  const sA = slides.filter(s => s.queue_row_id === 1).sort((a, b) => a.slide_no - b.slide_no);
  eq(blobsA.map(b => [b.sha256, b.data_base64, b.bytes, b.width, b.height, b.template]), sA.map(s => [s.sha256, s.jpg_base64, s.bytes, 1080, 1350, s.template]), 'blob bytes/hash/size/template from slides');
  eq([blobsA[0].publish_key, blobsA[0].created_at, blobsA[0].is_test], ['k:1', NOW, false], 'blob publish_key, created_at, is_test');
  const uA = p.updates.find(u => u.id === 1);
  eq([uA.expected_status, uA.expected_updated_at], ['DRAFT', A.updated_at], 'CAS on id + status + updated_at');
  eq([uA.data.status, uA.data.status_reason, uA.data.updated_at], ['RENDERED', 'RENDERED_V2R1', NOW], 'row A RENDERED');
  const media = JSON.parse(uA.data.rendered_media_json);
  eq(media, blobsA.map(b => ({ url: MEDIA + b.asset_key, sha256: b.sha256, width: 1080, height: 1350, slide_no: b.slide_no })), 'rendered_media_json: 4 URLs in slide order');
  eq(uA.data.media_sha256, sA[0].sha256, 'media_sha256 = slide 1');
  const rk = crypto.createHash('sha256').update(sA.map(s => s.sha256).join(',')).digest('hex').slice(0, 16);
  eq(uA.data.render_key, 'v2r1:k:1:' + rk, 'render_key = v2r1:<publish_key>:<16 hex of joined slide hashes>');
  ok(!('render_attempts' in uA.data), 'success leaves render_attempts');
  eq(uA.data.last_error, '', 'success clears last_error');

  // Row B: slide 2 failed -> no blobs, attempts 1 -> 2, status kept; other rows still render (Review Focus 5).
  eq(p.blobs.filter(b => b.queue_row_id === 2), [], 'row B: no blobs');
  const uB = p.updates.find(u => u.id === 2);
  eq(uB.data, { last_error: 'slide 2: fixture 9002 not finished (NS)', render_attempts: 2, updated_at: NOW }, 'row B: last_error, attempts 2, status untouched');
  eq([uB.expected_status, uB.expected_updated_at], ['DRAFT', B.updated_at], 'row B CAS');

  // Row C: third failure -> FAILED / RENDER_FAILED.
  const uC = p.updates.find(u => u.id === 3);
  eq(uC.data, { last_error: 'slide 1: ROW_COUNT: 3 (allowed 4-36)', render_attempts: 3, status: 'FAILED', status_reason: 'RENDER_FAILED', updated_at: NOW }, 'row C: third failure -> FAILED');

  // Row D: standings story ok, is_test carried, model stripped.
  const bD = p.blobs.filter(b => b.queue_row_id === 4);
  eq([bD.length, bD[0].template, bD[0].height, bD[0].is_test], [1, 'standings_story', 1920, true], 'row D story blob');
  eq(p.updates.find(u => u.id === 4).data.status, 'RENDERED', 'row D RENDERED');

  eq(p.updates.map(u => u.id), [1, 2, 3, 4], 'one update per selected row, in Select Rows order');
  eq([p.summary.selected, p.summary.rendered, p.summary.failed, p.summary.failed_final, p.summary.blobs], [4, 2, 2, 1, 5], 'summary counts');

  // Integrity and completeness checks fail the row, not the run.
  const one = async (S, items) => (await plan([S], items)).updates[0].data;
  const E = sel(5, 'card', { slides: [{}, {}] });
  eq((await one(E, [okSlide(5, 1)])).last_error, 'MISSING_SLIDES: got [1], expected 1-2', 'missing slide fails the row');
  eq((await one(E, [okSlide(5, 1), okSlide(5, 1), okSlide(5, 2)])).last_error, 'MISSING_SLIDES: got [1,1,2], expected 1-2', 'duplicate slide fails the row');
  eq((await one(E, [])).last_error, 'NO_RENDER_OUTPUT', 'no slide items -> row fails');
  eq((await one(E, [okSlide(5, 1), okSlide(5, 2, { sha256: 'f'.repeat(64) })])).last_error, 'slide 2: BAD_SLIDE: sha256 mismatch', 'hash mismatch fails the row');
  eq((await one(E, [okSlide(5, 1), okSlide(5, 2, { height: 1920 })])).last_error, 'slide 2: BAD_SLIDE: size 1080x1920, expected 1080x1350', 'wrong card size fails the row');
  eq((await one(E, [okSlide(5, 1), okSlide(5, 2, { bytes: 5 })])).last_error, 'slide 2: BAD_SLIDE: bytes 5 != 1034', 'wrong byte count fails the row');
  eq((await one(E, [okSlide(5, 1), okSlide(5, 2, { jpg_base64: Buffer.alloc(500001).toString('base64') })])).last_error, 'slide 2: BAD_SLIDE: 500001 bytes > 500000', 'over 500 KB fails the row');
  const F = sel(6, 'standings_story', { render_attempts: 5, status: 'APPROVED' });
  const dF = await one(F, [{ queue_row_id: 6, slide_no: 1, ok: false, error: 'NO_SLIDES' }]);
  eq([dF.render_attempts, dF.status], [6, 'FAILED'], 'attempts >= 3 -> FAILED');
  eq((await one(sel(7, 'card', { slides: [{}] }), [okSlide(7, 1, { height: 1920 })])).last_error, 'slide 1: BAD_SLIDE: size 1080x1920, expected 1080x1350', 'story size on a card row fails');
  eq((await plan([sel(8, 'upcoming_story')], [okSlide(8, 1, { template: 'upcoming_story', height: 1920 })])).updates[0].data.status, 'RENDERED', 'upcoming story 1080x1920 renders');
  const long = await one(E, [{ queue_row_id: 5, slide_no: 1, ok: false, error: 'x'.repeat(400) }, { queue_row_id: 5, slide_no: 2, ok: false, error: 'y'.repeat(400) }]);
  ok(long.last_error.length <= 500 && long.last_error.startsWith('slide 1: xxx'), 'last_error capped at 500 chars');
  await rejects(plan([E], [okSlide(99, 1)]), /UNKNOWN_QUEUE_ROW: 99/, 'slide item for an unselected row throws (wiring bug)');
  // Asset keys come from the row's key pool: slide n = key_pool.slice(32*(n-1), 32*n).
  const G = sel(9, 'card', { slides: [{}, {}] });
  const P = pool();
  const pg = await plan([G], [okSlide(9, 2), okSlide(9, 1)], [{ ...G, key_pool: P }]);
  eq(pg.blobs.map(b => [b.slide_no, b.asset_key]), [[1, P.slice(0, 32)], [2, P.slice(32, 64)]], 'two slides -> first two 32-hex keys of the pool, in order');
  ok(pg.blobs[0].asset_key !== pg.blobs[1].asset_key && pg.blobs.every(b => /^[0-9a-f]{32}$/.test(b.asset_key)), 'two distinct 32 lowercase hex keys');
  eq(JSON.parse(pg.updates[0].data.rendered_media_json).map(m => m.url), [MEDIA + P.slice(0, 32), MEDIA + P.slice(32, 64)], 'media URLs use the pool keys');
  const pg2 = await plan([G, sel(10, 'card', { slides: [{}] })], [okSlide(9, 1), okSlide(9, 2), okSlide(10, 1)], [{ queue_row_id: '10', key_pool: 'b'.repeat(640) }, { ...G, key_pool: P }]);
  eq(pg2.blobs.map(b => b.asset_key), [P.slice(0, 32), P.slice(32, 64), 'b'.repeat(32)], 'pool found by queue_row_id (any order, id as string)');
  const failsPool = async (pools, m) => {
    const r = await plan([G], [okSlide(9, 1), okSlide(9, 2)], pools);
    eq([r.blobs, r.updates[0].data.last_error, r.updates[0].data.render_attempts, r.summary.failed], [[], 'KEY_POOL_MISSING', 1, 1], m);
  };
  await failsPool([{ ...G, key_pool: P.slice(0, 63) }], 'short pool (63 < 64 for 2 slides) -> KEY_POOL_MISSING, counts as an attempt');
  await failsPool([], 'no pool item for the row -> KEY_POOL_MISSING');
  await failsPool([{ ...G }], 'pool item without key_pool -> KEY_POOL_MISSING');
  await failsPool([{ ...G, key_pool: P.toUpperCase() }], 'uppercase hex pool -> KEY_POOL_MISSING');
  await failsPool([{ ...G, key_pool: 'g' + P.slice(1) }], 'non-hex pool -> KEY_POOL_MISSING');
  await failsPool([{ ...G, key_pool: P }, { ...G, key_pool: pool() }], 'two pools for one row -> KEY_POOL_MISSING');
  const fp = await plan([G], [okSlide(9, 1), okSlide(9, 2)], [{ ...G, key_pool: P.slice(0, 63) }].map(x => ({ ...x, render_attempts: 2 })));
  eq(fp.updates[0].data.render_attempts, 1, 'render_attempts from Select Rows, not the pool item');
  const Hs = sel(11, 'card', { render_attempts: 2, slides: Array.from({ length: 21 }, () => ({})) });
  const h = await plan([Hs], Array.from({ length: 21 }, (_, i) => okSlide(11, i + 1)), [{ ...Hs, key_pool: P + P }]);
  eq([h.blobs, h.updates[0].data.last_error, h.updates[0].data.status], [[], 'TOO_MANY_SLIDES: 21 > 20', 'FAILED'], '21 slides -> row fails (max 20)');
  const t = sel(12, 'card', { slides: Array.from({ length: 20 }, () => ({})) });
  const tw = await plan([t], Array.from({ length: 20 }, (_, i) => okSlide(12, i + 1)), [{ ...t, key_pool: P }]);
  eq(tw.blobs.map(b => b.asset_key), Array.from({ length: 20 }, (_, i) => P.slice(32 * i, 32 * i + 32)), '20 slides use the whole 640-hex pool');

  const empty = await plan([], []);
  eq([empty.blobs, empty.updates, empty.summary.selected], [[], [], 0], 'nothing selected -> empty plan');
  return p;
}

// ---------- CAS Cleanup (Review Focus 4) ----------
async function testCleanup(p) {
  const run = (reread) => runNodeAsync(CLEANUP, { 'Plan Writes': [p], 'Re-read Rows': reread }, NOW).then(r => { eq(r.length, 1, 'cleanup gives one item'); return r[0].json; });
  const u = id => p.updates.find(x => x.id === id);
  const keys = id => p.blobs.filter(b => b.queue_row_id === id).map(b => b.asset_key);
  const won = id => ({ id, status: 'RENDERED', render_key: u(id).data.render_key, rendered_media_json: u(id).data.rendered_media_json, updated_at: NOW });

  let c = await run([won(1), won(4), { id: 2, status: 'DRAFT' }, { id: 3, status: 'FAILED' }]);
  eq([c.asset_keys, c.lost], [[], []], 'all CAS won -> nothing to delete');

  // Rows 2 and 3 failed (no blobs) but were selected: the re-read must still return them.
  const failedRows = [{ id: 2, status: 'DRAFT' }, { id: 3, status: 'FAILED' }];
  c = await run([{ id: 1, status: 'SUPERSEDED', render_key: '', rendered_media_json: '' }, won(4), ...failedRows]);
  eq(c.asset_keys, keys(1), 'row 1 superseded between read and write -> its 4 blobs deleted');
  eq(c.lost, [{ id: 1, status: 'SUPERSEDED', asset_keys: 4 }], 'lost row reported');

  // Re-read returns no item for a selected row -> run failure (throw), never a delete (Task 7 guard).
  const missing = reread => runNodeAsync(CLEANUP, { 'Plan Writes': [p], 'Re-read Rows': reread }, NOW);
  await rejects(missing([won(1), ...failedRows]), /REREAD_MISSING: 4/, 'rendered row missing from re-read -> throws, nothing deleted');
  await rejects(missing([won(1), won(4), { id: 2, status: 'DRAFT' }]), /REREAD_MISSING: 3/, 'failed row (no blobs) missing from re-read -> throws');
  await rejects(missing([{}]), /REREAD_MISSING: 1,2,3,4/, 're-read gave only the empty alwaysOutputData item -> throws');
  await rejects(missing([]), /REREAD_MISSING/, 're-read gave nothing -> throws');

  c = await run([{ ...won(1), render_key: 'v2r1:k:1:0000000000000000' }, won(4), ...failedRows]);
  eq(c.asset_keys, keys(1), 'RENDERED by another render_key -> blobs deleted');

  const other = JSON.parse(u(1).data.rendered_media_json).map(m => ({ ...m, url: MEDIA + 'a'.repeat(32) }));
  c = await run([{ ...won(1), rendered_media_json: JSON.stringify(other) }, won(4), ...failedRows]);
  eq(c.asset_keys, keys(1), 'same render_key but another run\'s URLs (concurrent run won) -> this run\'s blobs deleted');

  const oldForm = JSON.parse(u(1).data.rendered_media_json).map(m => ({ ...m, url: m.url.replace('?asset=', '/') + '.jpg' }));
  c = await run([{ ...won(1), rendered_media_json: JSON.stringify(oldForm) }, won(4), ...failedRows]);
  eq(c.asset_keys, keys(1), 'URL in the old /<key>.jpg form is not this run\'s URL -> blobs deleted');

  c = await run([{ ...won(1), id: '1' }, won(4), ...failedRows]);
  eq(c.asset_keys, [], 'id compared as string');
  eq(c.summary, { checked: 2, kept: 2, lost: 0, delete: 0 }, 'cleanup summary');
  const none = await runNodeAsync(CLEANUP, { 'Plan Writes': [{ blobs: [], updates: [], summary: {} }], 'Re-read Rows': [] }, NOW);
  eq(none[0].json.asset_keys, [], 'no blobs -> nothing to delete');
}

(async () => {
  await testSelect();
  const p = await testPlan();
  await testCleanup(p);
  console.log(`V2-R1 select and writes: ${checks}/${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
