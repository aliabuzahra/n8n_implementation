// V2-R1 Task 7a: the small Code nodes the build adds around the tested renderers:
// Fixture Keys / Context Keys (what the per-item reads look up; keys are strings: the key columns of 04/08/03/28 are string), Story Error Slides (error output of the copied WF-27
// render/encode nodes -> failed slide items), Build Logs (v2_runs + v2_state_transitions, Q1 style) and V2-M1's Prepare JPEG.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { runNodeAsync } = require('./harness-async');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const FIXTURE_KEYS = read('src/v2r1/fixture-keys.js');
const CONTEXT_KEYS = read('src/v2r1/context-keys.js');
const STORY_ERRORS = read('src/v2r1/story-error-slides.js');
const BUILD_LOGS = read('src/v2r1/build-logs.js');
const PREPARE_JPEG = read('src/v2m1/prepare-jpeg.js');
const NOW = '2026-12-03T08:00:00.000Z';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const run = (code, nodes, inputItems = []) => runNodeAsync(code, nodes, NOW, { inputItems }).then(r => r.map(i => i.json));

const card = (id, fids) => ({ queue_row_id: id, kind: 'card', slides: fids.map(f => ({ fixture_id: f, home: 'H', away: 'A' })) });
const upStory = (id, fids) => ({ queue_row_id: id, kind: 'upcoming_story', rows: fids.map(f => ({ fixture_id: f, home: 'H', away: 'A', kickoff_ksa: '2026-12-03 20:00' })) });
const stStory = (id, comp, season = 2026) => ({ queue_row_id: id, kind: 'standings_story', competition_id: comp, season_year: season, rows: [] });

async function testFixtureKeys() {
  let out = await run(FIXTURE_KEYS, { 'Select Rows': [card(1, [101, 102]), upStory(2, [201, 101]), stStory(3, 61)] });
  eq(out, [{ fixture_id: '101' }, { fixture_id: '102' }, { fixture_id: '201' }], 'card slides + upcoming story rows, deduplicated, story excluded');
  out = await run(FIXTURE_KEYS, { 'Select Rows': [{ ...card(1, []), slides: JSON.stringify([{ fixture_id: '7' }, { fixture_id: ' 8 ' }]) }] });
  eq(out, [{ fixture_id: '7' }, { fixture_id: '8' }], 'slides as JSON string, ids as strings');
  out = await run(FIXTURE_KEYS, { 'Select Rows': [card(1, [null, 'abc', 5.5, -3]), { queue_row_id: 2, kind: 'card', slides: 'not json' }] });
  eq(out, [{ fixture_id: '-1' }], 'no valid fixture id -> one item matching nothing');
  out = await run(FIXTURE_KEYS, { 'Select Rows': [stStory(3, 61)] });
  eq(out, [{ fixture_id: '-1' }], 'standings story only -> one item matching nothing');
  out = await run(FIXTURE_KEYS, { 'Select Rows': [{ ...card(1, [101]), kind: 'upcoming_story' }] });
  eq(out, [{ fixture_id: '-1' }], 'kind decides the field: an upcoming_story item reads rows, not slides');
}

async function testContextKeys() {
  const fx = [
    { id: 10, fixture_id: '101', home_team_id: '1', away_team_id: '2', competition_id: '39' },
    { id: 12, fixture_id: '101', home_team_id: '11', away_team_id: '12', competition_id: '39' }, // newest row wins, as in render-cards
    { id: 11, fixture_id: '201', home_team_id: '5', away_team_id: '6', competition_id: '39' },
  ];
  let out = await run(CONTEXT_KEYS, { 'Select Rows': [card(1, [101, 102]), upStory(2, [201]), stStory(3, 61), stStory(4, 61), stStory(5, 140)], 'Read Fixtures': fx });
  eq(out, [
    { fixture_id: '101', home_team_id: '11', away_team_id: '12', competition_id: '-1' },
    { fixture_id: '102', home_team_id: '-1', away_team_id: '-1', competition_id: '-1' },
    { fixture_id: '-1', home_team_id: '-1', away_team_id: '-1', competition_id: '61' },
    { fixture_id: '-1', home_team_id: '-1', away_team_id: '-1', competition_id: '140' },
  ], 'card fixtures (newest 04 row; no row -> teams -1), story competitions deduplicated, upcoming story needs no context');
  out = await run(CONTEXT_KEYS, { 'Select Rows': [upStory(2, [201])], 'Read Fixtures': [{}] });
  eq(out, [{ fixture_id: '-1', home_team_id: '-1', away_team_id: '-1', competition_id: '-1' }], 'nothing to look up -> one item matching nothing');
  out = await run(CONTEXT_KEYS, { 'Select Rows': [card(1, [101, 101])], 'Read Fixtures': [{ id: 1, fixture_id: '101', home_team_id: '', away_team_id: null }] });
  eq(out, [{ fixture_id: '101', home_team_id: '-1', away_team_id: '-1', competition_id: '-1' }], 'blank team ids -> -1; fixture once');
  out = await run(CONTEXT_KEYS, { 'Select Rows': [card(1, [101])], 'Read Fixtures': [{ id: 1, fixture_id: 101, home_team_id: 40, away_team_id: 50 }] });
  eq(out, [{ fixture_id: '101', home_team_id: '40', away_team_id: '50', competition_id: '-1' }], 'numeric values in a fixture row still give string keys');
  ok(out.every(o => Object.values(o).every(v => typeof v === 'string')), 'every key is a string (string columns)');
}

async function testStoryErrors() {
  const prep = [
    { action: 'RENDER', queue_row_id: 7, blob_key: 'V2R1_STORY_7' },
    { action: 'FAIL', queue_row_id: 8, slide_no: 1, ok: false, error: 'ROW_COUNT: 2 (allowed 4-36)' },
    { action: 'RENDER', queue_row_id: 9, blob_key: 'V2R1_STORY_9' },
  ];
  let out = await run(STORY_ERRORS, { 'Prepare Story Rows': prep }, [{ queue_row_id: 9, blob_key: 'V2R1_STORY_9', error: 'convert failed' }]);
  eq(out, [{ queue_row_id: 9, slide_no: 1, ok: false, error: 'STORY_RENDER_FAILED: convert failed' }], 'item with queue_row_id -> that row fails');
  out = await run(STORY_ERRORS, { 'Prepare Story Rows': prep }, [{ blob_key: 'V2R1_STORY_7', error: { message: 'bad image' } }]);
  eq(out, [{ queue_row_id: 7, slide_no: 1, ok: false, error: 'STORY_RENDER_FAILED: bad image' }], 'item with only blob_key -> row from Prepare Story Rows; error object message');
  out = await run(STORY_ERRORS, { 'Prepare Story Rows': prep }, [{ error: 'Render did not produce a JPEG for V2R1_STORY_9' }]);
  eq(out.map(o => o.queue_row_id), [7, 9], 'item with only {error} -> every RENDER row fails (FAIL rows already failed)');
  eq(out[0].error, 'STORY_RENDER_FAILED: Render did not produce a JPEG for V2R1_STORY_9', 'error text kept');
  out = await run(STORY_ERRORS, { 'Prepare Story Rows': prep }, [{ error: 'x'.repeat(1000) }]);
  ok(out[0].error.length <= 321, 'error text capped');
  out = await run(STORY_ERRORS, { 'Prepare Story Rows': prep }, [{}]);
  eq(out.map(o => [o.queue_row_id, o.error]), [[7, 'STORY_RENDER_FAILED: unknown'], [9, 'STORY_RENDER_FAILED: unknown']], 'no error text -> unknown');
}

async function testBuildLogs() {
  const T0 = '2026-12-03T07:59:00.000Z';
  const sel = [
    { queue_row_id: 1, publish_key: 'upcoming:39:2026-12-03:post:1', status: 'DRAFT' },
    { queue_row_id: 2, publish_key: 'results:39:2026-12-03:post:2', status: 'APPROVED' },
    { queue_row_id: 3, publish_key: 'standings:61:2026-12-03:story:3', status: 'DRAFT' },
    { queue_row_id: 4, publish_key: 'upcoming:39:2026-12-03:story:4', status: 'DRAFT' },
  ];
  const updates = [
    { id: 1, expected_status: 'DRAFT', expected_updated_at: 'a', data: { status: 'RENDERED', status_reason: 'RENDERED_V2R1', render_key: 'v2r1:k1:abc', rendered_media_json: '[]', media_sha256: 'f', last_error: '', updated_at: T0 } },
    { id: 2, expected_status: 'APPROVED', expected_updated_at: 'b', data: { last_error: 'slide 1: NOT_FT', render_attempts: 3, status: 'FAILED', status_reason: 'RENDER_FAILED', updated_at: T0 } },
    { id: 3, expected_status: 'DRAFT', expected_updated_at: 'c', data: { last_error: 'slide 1: x', render_attempts: 1, updated_at: T0 } },
    { id: 4, expected_status: 'DRAFT', expected_updated_at: 'd', data: { status: 'RENDERED', status_reason: 'RENDERED_V2R1', render_key: 'v2r1:k4:abc', rendered_media_json: '[]', media_sha256: 'f', last_error: '', updated_at: T0 } },
  ];
  const summary = { at: T0, selected: 4, rendered: 2, failed: 2, failed_final: 1, blobs: 3, rows: [] };
  const reread = [
    { id: 1, status: 'RENDERED', render_key: 'v2r1:k1:abc', updated_at: '2026-12-03T07:59:00Z' },
    { id: 2, status: 'FAILED', render_attempts: 3, updated_at: T0 },
    { id: 3, status: 'DRAFT', render_attempts: 1, updated_at: T0 },
    { id: 4, status: 'SUPERSEDED', updated_at: '2026-12-03T07:59:30.000Z' }, // planner superseded it between read and write
  ];
  const cleanup = { asset_keys: ['k'.repeat(32)], lost: [{ id: 4, status: 'SUPERSEDED', asset_keys: 1 }], summary: { checked: 2, kept: 1, lost: 1, delete: 1 } };
  const nodes = { 'Select Rows': sel, 'Plan Writes': [{ blobs: [], updates, summary }], 'Re-read Rows': reread, 'CAS Cleanup': [cleanup] };
  const out = await run(BUILD_LOGS, nodes);
  const runId = 'R1_202612030800000_test'; // Q1's run_id form: 15 digits of the ISO time + execution id
  const tr = out.filter(o => o.kind === 'transition');
  eq(tr.map(t => [t.publish_key, t.from_status, t.to_status, t.reason]), [
    ['upcoming:39:2026-12-03:post:1', 'DRAFT', 'RENDERED', 'RENDERED_V2R1'],
    ['results:39:2026-12-03:post:2', 'APPROVED', 'FAILED', 'RENDER_FAILED'],
  ], 'transitions only for confirmed status changes (retry row: no status change; lost CAS: none)');
  eq(tr[0], { kind: 'transition', transition_key: 'upcoming:39:2026-12-03:post:1|DRAFT>RENDERED|' + runId, publish_key: 'upcoming:39:2026-12-03:post:1',
    from_status: 'DRAFT', to_status: 'RENDERED', actor: 'LR V2-R1 Renderer', reason: 'RENDERED_V2R1', run_id: runId, at: NOW,
    details_json: JSON.stringify({ queue_row_id: 1, render_key: 'v2r1:k1:abc' }) }, 'transition row = v2_state_transitions columns (Q1 shape)');
  eq(JSON.parse(tr[1].details_json), { queue_row_id: 2, render_attempts: 3, last_error: 'slide 1: NOT_FT' }, 'FAILED transition details');
  const r = out.filter(o => o.kind === 'run');
  eq(r.length, 1, 'one run row');
  eq(out[out.length - 1].kind, 'run', 'run row last');
  const { summary_json, ...cols } = r[0];
  eq(cols, { kind: 'run', run_id: runId, workflow: 'LR V2-R1 Renderer', mode: 'SHADOW', started_at: T0, finished_at: NOW,
    planned_count: 1, skipped_count: 2, cap_remaining: null }, 'run row = v2_runs columns: planned = confirmed renders, skipped = failed rows');
  const sj = JSON.parse(summary_json);
  eq([sj.run_id, sj.selected, sj.rendered, sj.writes_confirmed, sj.writes_lost, sj.transitions, sj.blobs_deleted], [runId, 4, 2, 3, 1, 2, 1], 'summary: plan + confirmed/lost writes + cleanup');
  eq(sj.lost, [{ id: 4, status: 'SUPERSEDED', asset_keys: 1 }], 'summary: lost rows from CAS Cleanup');
  eq(sj.cleanup, cleanup.summary, 'summary: cleanup summary');

  // Q1-style updated_at compare is by instant, so a re-read returning another ISO form still confirms
  const out2 = await run(BUILD_LOGS, { ...nodes, 'Re-read Rows': [{ ...reread[0], updated_at: '2026-12-03T10:59:00+03:00' }, reread[1], reread[2], reread[3]] });
  eq(out2.filter(o => o.kind === 'transition').length, 2, 'updated_at compared as an instant');
  // a RENDERED re-read with another render_key is not this run's write
  const out3 = await run(BUILD_LOGS, { ...nodes, 'Re-read Rows': [{ ...reread[0], render_key: 'v2r1:other' }, reread[1], reread[2], reread[3]] });
  eq(out3.filter(o => o.kind === 'transition').map(t => t.to_status), ['FAILED'], 'another render_key -> no RENDERED transition');
  eq(JSON.parse(out3.find(o => o.kind === 'run').summary_json).writes_lost, 2, 'and counted as lost');
}

async function testPrepareJpeg() {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 7), Buffer.from([0xff, 0xd9])]);
  const key = 'ab'.repeat(16);
  const out = await runNodeAsync(PREPARE_JPEG, { 'Validate Key': [{ asset_key: key, valid: true }] }, NOW, { inputItems: [{ serve: true, jpg_base64: jpg.toString('base64'), sha256: 'x' }] });
  eq(out.length, 1, 'one item');
  eq(out[0].json, { bytes: jpg.length }, 'json carries no image data');
  eq([out[0].binary.data.fileName, out[0].binary.data.mimeType], [key + '.jpg', 'image/jpeg'], 'binary data: <key>.jpg, image/jpeg');
  eq(Buffer.from(out[0].binary.data.data, 'base64'), jpg, 'binary bytes = decoded jpg_base64');
}

(async () => {
  await testFixtureKeys();
  await testContextKeys();
  await testStoryErrors();
  await testBuildLogs();
  await testPrepareJpeg();
  console.log(`V2-R1 small nodes: ${checks}/${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
