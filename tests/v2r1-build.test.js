// V2-R1 Task 7a: scripts/build_v2_r1.py assembles LR V2-R1 Renderer and LR V2-M1 V2 Media Delivery from the tested
// Code-node files. Builds into a temp dir and checks the wiring (requirements 1-11 of the Task 7 brief): node code
// assembly, $() names, routing by kind, Generate Key Pool, the copied WF-27 chain and its error outputs, the write chain
// (blobs -> CAS updates -> re-read -> cleanup -> delete), no model/action persisted, logging, triggers, V2-M1, reads.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { runNodeAsync } = require('./harness-async');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'v2r1-build-'));
execFileSync('python3', [path.join(ROOT, 'scripts/build_v2_r1.py'), '--out', OUT], { encoding: 'utf8' });
const R1_FILE = 'LR-V2-R1-Renderer-SHADOW-inactive__DDGrTdSchQN4miCL.json', M1_FILE = 'LR-V2-M1-V2-Media-Delivery__VEH2KJA52Cs4BEI5.json';
const R1 = JSON.parse(fs.readFileSync(path.join(OUT, R1_FILE), 'utf8'));
const M1 = JSON.parse(fs.readFileSync(path.join(OUT, M1_FILE), 'utf8'));
fs.rmSync(OUT, { recursive: true, force: true });
const exportNodes = file => { const w = JSON.parse(read('workflows/' + file)); return Object.fromEntries(((w.activeVersion && w.activeVersion.nodes) || w.nodes).map(n => [n.name, n])); };
const WF27 = exportNodes('WF-27-Standings-Story-Builder-auto-on-table-change__2W1w5D7WBfVlAwac.json');
const Q1 = exportNodes('LR-V2-Q1-Queue-Step-Enqueue-SHADOW-inactive__mOviNZ6LRBhJbuIP.json');
const NOW = '2026-12-03T08:00:00.000Z';
const BLOBS = 'swA8nS6vwvr1SxcG', QUEUE = '4uFYDFxF5nOptshQ';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

// ---------- graph helpers ----------
const G = wf => {
  const byName = Object.fromEntries(wf.nodes.map(n => [n.name, n]));
  const node = name => { const n = byName[name]; assert.ok(n, 'node exists: ' + name); return n; };
  const outs = (name, i = 0) => (((wf.connections[name] || {}).main || [])[i] || []).map(c => c.node);
  const ins = name => {
    const r = [];
    for (const [src, c] of Object.entries(wf.connections)) (c.main || []).forEach((list, o) => (list || []).forEach(t => { if (t.node === name) r.push([src, o, t.index]); }));
    return r;
  };
  const reaches = (a, b, seen = new Set()) => {
    if (a === b) return true;
    if (seen.has(a)) return false;
    seen.add(a);
    return ((wf.connections[a] || {}).main || []).flat().some(t => t && reaches(t.node, b, seen));
  };
  return { byName, node, outs, ins, reaches };
};
const r1 = G(R1), m1 = G(M1);
// Evaluate a "={{ expr }}" boolean rule (IF / Switch) against an item's json.
const evalRule = (s, json) => new Function('$json', 'return (' + s.replace(/^=\{\{\s*/, '').replace(/\s*\}\}$/, '') + ');')(json);
const switchRoute = (n, json) => n.parameters.rules.values.findIndex(v => v.conditions.conditions.every(c => evalRule(c.leftValue, json) === c.rightValue));
const ifTrue = (n, json) => n.parameters.conditions.conditions.every(c => evalRule(c.leftValue, json) === c.rightValue);
const filters = n => n.parameters.filters.conditions.map(c => [c.keyName, c.condition, c.keyValue]);
const cols = n => Object.keys(n.parameters.columns.value).sort();
const codeOf = (...files) => files.map(read).join('\n');

function testGeneral() {
  for (const [label, wf, g] of [['R1', R1, r1], ['M1', M1, m1]]) {
    const names = wf.nodes.map(n => n.name), ids = wf.nodes.map(n => n.id);
    eq(new Set(names).size, names.length, label + ': node names unique');
    eq(new Set(ids).size, ids.length, label + ': node ids unique');
    ok(wf.active !== true, label + ': not marked active');
    eq(wf.settings.executionOrder, 'v1', label + ': execution order v1');
    let bad = [];
    for (const [src, c] of Object.entries(wf.connections)) {
      if (!g.byName[src]) bad.push('source ' + src);
      for (const t of (c.main || []).flat()) if (!t || !g.byName[t.node]) bad.push('target of ' + src);
    }
    eq(bad, [], label + ': every connection names existing nodes');
    const orphans = wf.nodes.filter(n => !/Trigger$|\.webhook$|stickyNote$/.test(n.type) && !g.ins(n.name).length).map(n => n.name);
    eq(orphans, [], label + ': every node except triggers and notes has an input');
    const code = wf.nodes.filter(n => n.type === 'n8n-nodes-base.code');
    eq(code.filter(n => /\brequire\s*\(/.test(n.parameters.jsCode)).map(n => n.name), [], label + ': no Code node calls require');
    eq(code.filter(n => /\bcrypto\s*\./.test(n.parameters.jsCode)).map(n => n.name), [], label + ': no Code node uses a global crypto');
    for (const n of wf.nodes.filter(n => n.type === 'n8n-nodes-base.dataTable')) eq(n.typeVersion, 1.1, `${label} ${n.name}: dataTable typeVersion 1.1`);
  }
  // The committed build output, when present, is exactly what the script builds now.
  for (const [file, wf] of [[R1_FILE, R1], [M1_FILE, M1]]) {
    const p = path.join(ROOT, 'workflows', file);
    if (!fs.existsSync(p)) continue;
    // The server export adds metadata (id, versionId, ...); its nodes and connections must equal the build output.
    const live = JSON.parse(fs.readFileSync(p, 'utf8')), lv = live.activeVersion || live;
    eq({ nodes: lv.nodes, connections: lv.connections }, { nodes: wf.nodes, connections: wf.connections }, file + ' (server export) matches scripts/build_v2_r1.py');
  }
  // The only placeholder is the new table's id, in the three nodes that touch V2_media_blobs.
  const withPlaceholder = wf => wf.nodes.filter(n => JSON.stringify(n).includes(BLOBS)).map(n => n.name);
  eq(withPlaceholder(R1), ['Insert Blobs', 'Delete Blobs'], 'R1: V2_media_blobs id placeholder only in Insert Blobs / Delete Blobs');
  eq(withPlaceholder(M1), ['Read One Blob'], 'M1: V2_media_blobs id placeholder only in Read One Blob');
}

// 1. Node code = the files on disk, concatenated in the documented order.
function testCodeAssembly() {
  const CORE = 'src/render/night-pitch-core.js', SHA = 'src/v2r1/sha256.js', GLUE = 'src/v2r1/glue-common.js';
  const expected = {
    'Render Cards': [CORE, SHA, GLUE, 'src/v2r1/render-cards.js'],
    'Render Upcoming Story': [CORE, SHA, GLUE, 'src/v2r1/render-upcoming-story.js'],
    'Emit Story Slide': [SHA, 'src/v2r1/emit-story-slide.js'],
    'Plan Writes': [SHA, 'src/v2r1/plan-writes.js'],
    'Select Rows': ['src/v2r1/select-rows.js'],
    'Prepare Story Rows': ['src/v2r1/prepare-story-rows.js'],
    'CAS Cleanup': ['src/v2r1/cas-cleanup.js'],
    'Fixture Keys': ['src/v2r1/fixture-keys.js'],
    'Context Keys': ['src/v2r1/context-keys.js'],
    'Render Story Errors': ['src/v2r1/story-error-slides.js'],
    'Encode Story Errors': ['src/v2r1/story-error-slides.js'],
    'Build Logs': ['src/v2r1/build-logs.js'],
  };
  for (const [name, files] of Object.entries(expected)) eq(r1.node(name).parameters.jsCode, codeOf(...files), `R1 ${name}: jsCode = ${files.join(' + ')}`);
  const m1Expected = { 'Validate Key': ['src/v2m1/validate-key.js'], 'Authorize Delivery': [SHA, 'src/v2m1/authorize.js'], 'Prepare JPEG': ['src/v2m1/prepare-jpeg.js'] };
  for (const [name, files] of Object.entries(m1Expected)) eq(m1.node(name).parameters.jsCode, codeOf(...files), `M1 ${name}: jsCode = ${files.join(' + ')}`);
  // The render core inside V2-R1 is WF-17's (core identity, spec "Tests (repo)")
  const wf17 = exportNodes('WF-17-Original-Image-Production__gMx3XqV3cyqAjYE1.json')['Render v3 Card'].parameters.jsCode;
  const core = read(CORE);
  ok(wf17.startsWith(core) && r1.node('Render Cards').parameters.jsCode.startsWith(core) && r1.node('Render Upcoming Story').parameters.jsCode.startsWith(core),
    'Render Cards / Render Upcoming Story start with the same core as WF-17 Render v3 Card');
}

// 2. Every $('...') in every node (Code and expressions) names a node of the same workflow.
function testNodeRefs() {
  for (const [label, wf, g] of [['R1', R1, r1], ['M1', M1, m1]]) {
    const missing = [];
    let helperRefs = 0;
    for (const n of wf.nodes) {
      const s = JSON.stringify(n.parameters);
      for (const m of s.matchAll(/\$\(\s*\\?'([^'\\]+)\\?'\s*\)/g)) if (!g.byName[m[1]]) missing.push(`${n.name} -> ${m[1]}`);
      // helpers that call $(name) for a literal name: glue-common all(), Build Logs rowsOf(), Authorize rows(), Q1 itemList()
      for (const m of s.matchAll(/\b(?:all|rowsOf|rows|itemList)\(\s*\\?'([^'\\]+)\\?'/g)) { helperRefs++; if (!g.byName[m[1]]) missing.push(`${n.name} -> ${m[1]} (helper)`); }
    }
    eq(missing, [], label + ': every $() reference (direct or through a helper) names a node in the workflow');
    ok(helperRefs >= (label === 'R1' ? 9 : 2), label + ': helper references were found and checked');
  }
  for (const n of ['Select Rows', 'Read V2 Settings', 'Read Draft Rows', 'Read Fixtures', 'Read Standings', 'Read Team Codes', 'Read H2H Cache',
    'Generate Key Pool', 'Prepare Story Rows', 'Re-read Rows', 'Plan Writes', 'CAS Cleanup', 'Build Logs']) ok(r1.byName[n], 'R1 has node ' + n);
  for (const n of ['Validate Key', 'Read One Blob', 'Read Queue Row']) ok(m1.byName[n], 'M1 has node ' + n);
}

// 3. Route by kind; every slide output merges into Plan Writes' single input.
function testRouting() {
  const sw = r1.node('Route by Kind');
  eq(sw.type, 'n8n-nodes-base.switch', 'Route by Kind is a Switch');
  eq(r1.outs('Rows For Render'), ['Route by Kind'], 'Rows For Render -> Route by Kind');
  eq(['card', 'upcoming_story', 'standings_story', 'other'].map(kind => switchRoute(sw, { kind })), [0, 1, 2, -1], 'kind -> output 0/1/2, unknown kind -> none');
  eq([0, 1, 2].map(i => r1.outs('Route by Kind', i)), [['Render Cards'], ['Render Upcoming Story'], ['Prepare Story Rows']], 'outputs -> renderers');
  eq(r1.outs('Prepare Story Rows'), ['Story Rows Ready?'], 'Prepare Story Rows -> Story Rows Ready?');
  const chain = ['Story Rows Ready?', 'Fetch Story Crests', 'Resize Crests', 'Group Crests Per League', 'Render Standings Story', 'Encode Story JPEG', 'Emit Story Slide'];
  for (let i = 0; i + 1 < chain.length; i++) eq(r1.outs(chain[i]), [chain[i + 1]], `${chain[i]} -> ${chain[i + 1]}`);
  eq(r1.outs('Story Rows Ready?', 1), ['Collect Slides'], 'Story Rows Ready? false -> Collect Slides');
  const m = r1.node('Collect Slides');
  eq([m.type, m.parameters.mode, m.parameters.numberInputs], ['n8n-nodes-base.merge', 'append', 6], 'Collect Slides: Merge append, 6 inputs');
  eq(r1.ins('Collect Slides').sort((a, b) => a[2] - b[2]), [['Render Cards', 0, 0], ['Render Upcoming Story', 0, 1], ['Emit Story Slide', 0, 2],
    ['Story Rows Ready?', 1, 3], ['Render Story Errors', 0, 4], ['Encode Story Errors', 0, 5]], 'Collect Slides inputs: one slide source per input');
  eq(r1.ins('Plan Writes'), [['Collect Slides', 0, 0]], 'Plan Writes has one input: Collect Slides');
  // the context reads run before any renderer
  eq(r1.ins('Context Read').sort((a, b) => a[2] - b[2]), [['Read Standings', 0, 0], ['Read Team Codes', 0, 1], ['Read H2H Cache', 0, 2]], 'Context Read merges the three context reads');
  eq([r1.node('Context Read').parameters.mode, r1.node('Context Read').parameters.numberInputs], ['append', 3], 'Context Read: append, 3 inputs');
  eq(r1.outs('Context Read'), ['Rows For Render'], 'Context Read -> Rows For Render');
  for (const n of ['Render Cards', 'Render Upcoming Story', 'Prepare Story Rows']) ok(r1.reaches('Read Fixtures', n) && r1.reaches('Read H2H Cache', n) && r1.reaches('Read Standings', n), n + ' runs after the reads');
}

// Run Rows For Render + Switch on real Select Rows output shapes.
async function testRoutingRuns() {
  const sel = [{ queue_row_id: 1, kind: 'card' }, { queue_row_id: 2, kind: 'standings_story' }, { queue_row_id: 3, kind: 'upcoming_story' }];
  const rows = (await runNodeAsync(r1.node('Rows For Render').parameters.jsCode, { 'Select Rows': sel }, NOW, { inputItems: [{}, {}, {}] })).map(i => i.json);
  eq(rows, sel, 'Rows For Render re-emits the Select Rows items');
  eq(rows.map(j => switchRoute(r1.node('Route by Kind'), j)), [0, 2, 1], 'each row goes to its kind\'s renderer');
}

// 4. Generate Key Pool
function testKeyPool() {
  const n = r1.node('Generate Key Pool');
  eq([n.type, n.parameters], ['n8n-nodes-base.crypto', { action: 'generate', dataPropertyName: 'key_pool', encodingType: 'hex', stringLength: 640 }], 'Crypto generate hex 640 -> key_pool');
  ok(!n.executeOnce, 'one item per Select Rows item (not executeOnce)');
  eq(r1.ins('Generate Key Pool'), [['Select Rows', 0, 0]], 'fed by Select Rows only');
  ok(r1.reaches('Generate Key Pool', 'Plan Writes'), 'runs before Plan Writes');
  ok([1, 2].includes(n.typeVersion), 'Crypto typeVersion exists in the exports');
}

// 5. Copied WF-27 nodes: identical parameters; render/encode continue on error into the merge.
async function testStoryCopies() {
  for (const name of ['Fetch Story Crests', 'Resize Crests', 'Group Crests Per League', 'Render Standings Story', 'Encode Story JPEG']) {
    const n = r1.node(name), w = WF27[name];
    eq([n.type, n.typeVersion], [w.type, w.typeVersion], name + ': type/version = WF-27');
    const want = name === 'Group Crests Per League' ? { ...w.parameters, jsCode: w.parameters.jsCode.replace("$('Verify Fresh Table')", "$('Prepare Story Rows')") } : w.parameters;
    eq(n.parameters, want, name + ': parameters = WF-27' + (name === 'Group Crests Per League' ? ' (one $() renamed)' : ''));
    ok(n.id !== w.id, name + ': new id');
  }
  eq(r1.node('Story Rows Ready?').parameters, WF27['Fresh Table Ready?'].parameters, 'Story Rows Ready? = WF-27 Fresh Table Ready?');
  eq(['Fetch Story Crests', 'Resize Crests', 'Group Crests Per League', 'Render Standings Story', 'Encode Story JPEG'].map(n => r1.node(n).onError || null),
    [null, null, null, 'continueErrorOutput', 'continueErrorOutput'], 'render + encode continue on error (error output); crest nodes unchanged');
  eq(r1.outs('Render Standings Story', 1), ['Render Story Errors'], 'Render Standings Story error output -> Render Story Errors');
  eq(r1.outs('Encode Story JPEG', 1), ['Encode Story Errors'], 'Encode Story JPEG error output -> Encode Story Errors');
  // the error node turns an error item into a failed slide item for its row
  const prep = [{ action: 'RENDER', queue_row_id: 96, blob_key: 'V2R1_STORY_96' }];
  const out = (await runNodeAsync(r1.node('Encode Story Errors').parameters.jsCode, { 'Prepare Story Rows': prep }, NOW, { inputItems: [{ blob_key: 'V2R1_STORY_96', error: 'boom' }] })).map(i => i.json);
  eq(out, [{ queue_row_id: 96, slide_no: 1, ok: false, error: 'STORY_RENDER_FAILED: boom' }], 'error item -> {queue_row_id, slide_no 1, ok false, error}');
}

// A real Plan Writes run: one rendered card row (2 slides, with model), one failed row, one row at its 3rd failure.
async function planRun() {
  const jpg = Buffer.alloc(2000, 9), sha = require('crypto').createHash('sha256').update(jpg).digest('hex');
  const okSlide = (id, no, w, h, extra = {}) => ({ queue_row_id: id, slide_no: no, ok: true, template: 'v4', width: w, height: h, bytes: jpg.length, sha256: sha, jpg_base64: jpg.toString('base64'), ...extra });
  const sel = [
    { queue_row_id: 1, publish_key: 'upcoming:39:2026-12-03:post:1', kind: 'card', status: 'DRAFT', updated_at: '2026-12-03T07:00:01.000Z', render_attempts: 0, is_test: false, slides: [{}, {}] },
    { queue_row_id: 2, publish_key: 'standings:61:2026-12-03:story:2', kind: 'standings_story', status: 'DRAFT', updated_at: '2026-12-03T07:00:02.000Z', render_attempts: 0 },
    { queue_row_id: 3, publish_key: 'results:39:2026-12-03:post:3', kind: 'card', status: 'APPROVED', updated_at: '2026-12-03T07:00:03.000Z', render_attempts: 2, slides: [{}] },
  ];
  const pool = sel.map(s => ({ ...s, key_pool: 'ab'.repeat(320) }));
  const slides = [okSlide(1, 1, 1080, 1350, { model: { home: 'X' } }), okSlide(1, 2, 1080, 1350, { model: { home: 'Y' }, action: 'RENDER' }),
    { queue_row_id: 2, slide_no: 1, ok: false, error: 'ROW_COUNT: 2', action: 'FAIL' }, { queue_row_id: 3, slide_no: 1, ok: false, error: 'NOT_FT' }];
  const out = await runNodeAsync(r1.node('Plan Writes').parameters.jsCode, { 'Select Rows': sel, 'Generate Key Pool': pool }, NOW, { inputItems: slides });
  return out[0].json;
}

// 6 + 7. Write chain, CAS filters, column sets = what Plan Writes produces; no model/action persisted.
async function testWrites() {
  const plan = await planRun();
  eq(plan.updates.map(u => u.data.status || 'retry'), ['RENDERED', 'retry', 'FAILED'], 'plan run has one update of each shape');
  eq(r1.outs('Plan Writes'), ['Split Out Blobs'], 'Plan Writes -> Split Out Blobs');
  const sb = r1.node('Split Out Blobs');
  eq([sb.type, sb.parameters.fieldToSplitOut, sb.alwaysOutputData], ['n8n-nodes-base.splitOut', 'blobs', true], 'Split Out Blobs: blobs, alwaysOutputData (no blobs -> one empty item)');
  eq(r1.outs('Split Out Blobs'), ['Has Blob?'], 'Split Out Blobs -> Has Blob?');
  eq([ifTrue(r1.node('Has Blob?'), plan.blobs[0]), ifTrue(r1.node('Has Blob?'), {})], [true, false], 'Has Blob?: a blob true, the empty item false');
  eq([r1.outs('Has Blob?', 0), r1.outs('Has Blob?', 1)], [['Insert Blobs'], ['Plan For Updates']], 'Has Blob? true -> Insert Blobs, false -> Plan For Updates');
  const ins = r1.node('Insert Blobs');
  eq([ins.parameters.operation, ins.parameters.dataTableId.value], ['insert', BLOBS], 'Insert Blobs: insert into V2_media_blobs');
  eq(cols(ins), Object.keys(plan.blobs[0]).sort(), 'Insert Blobs columns = the blob fields Plan Writes produces');
  eq(cols(ins), ['asset_key', 'bytes', 'created_at', 'data_base64', 'height', 'is_test', 'publish_key', 'queue_row_id', 'sha256', 'slide_no', 'template', 'width'], 'Insert Blobs columns = spec columns');
  eq(r1.outs('Insert Blobs'), ['Plan For Updates'], 'Insert Blobs -> Plan For Updates');
  ok(r1.node('Plan For Updates').executeOnce === true, 'Plan For Updates runs once');
  const pfu = (await runNodeAsync(r1.node('Plan For Updates').parameters.jsCode, { 'Plan Writes': [plan] }, NOW, { inputItems: [{}, {}] })).map(i => i.json);
  eq(pfu, [{ updates: plan.updates }], 'Plan For Updates -> one item {updates}');
  const su = r1.node('Split Out Updates');
  eq([r1.outs('Plan For Updates'), su.parameters.fieldToSplitOut], [['Split Out Updates'], 'updates'], 'Plan For Updates -> Split Out Updates (updates)');
  eq(r1.outs('Split Out Updates'), ['Route Update'], 'Split Out Updates -> Route Update');
  const ru = r1.node('Route Update');
  eq(plan.updates.map(u => switchRoute(ru, u)), [0, 2, 1], 'Route Update: RENDERED -> 0, retry -> 2, FAILED -> 1');
  const cas = ['CAS Rendered', 'CAS Failed', 'CAS Retry'];
  eq([0, 1, 2].map(i => r1.outs('Route Update', i)), cas.map(c => [c]), 'Route Update outputs -> CAS nodes');
  const byShape = { 'CAS Rendered': plan.updates[0], 'CAS Failed': plan.updates[2], 'CAS Retry': plan.updates[1] };
  for (const name of cas) {
    const n = r1.node(name);
    eq([n.parameters.operation, n.parameters.dataTableId.value, n.parameters.matchType], ['update', QUEUE, 'allConditions'], name + ': update V2_publish_queue, all conditions');
    eq(filters(n), [['id', 'eq', '={{ $json.id }}'], ['status', 'eq', '={{ $json.expected_status }}'], ['updated_at', 'eq', '={{ $json.expected_updated_at }}']], name + ': CAS on id + status + updated_at');
    eq(cols(n), Object.keys(byShape[name].data).sort(), name + ': columns = exactly the fields Plan Writes sets for this outcome');
    ok(Object.values(n.parameters.columns.value).every(v => /^=\{\{ \$json\.data\.[a-z0-9_]+ \}\}$/.test(v)), name + ': values from $json.data');
    ok(n.alwaysOutputData === true, name + ': alwaysOutputData (a lost CAS still continues to the re-read)');
  }
  eq(r1.ins('Updates Done').sort((a, b) => a[2] - b[2]), cas.map((c, i) => [c, 0, i]), 'CAS nodes -> Updates Done');
  eq([r1.node('Updates Done').parameters.mode, r1.node('Updates Done').parameters.numberInputs], ['append', 3], 'Updates Done: append, 3 inputs');
  eq(r1.outs('Updates Done'), ['Selected Ids'], 'Updates Done -> Selected Ids');
  const sel = [{ queue_row_id: 1 }, { queue_row_id: 2 }, { queue_row_id: 3 }];
  eq((await runNodeAsync(r1.node('Selected Ids').parameters.jsCode, { 'Select Rows': sel }, NOW, { inputItems: [{}] })).map(i => i.json), [{ id: 1 }, { id: 2 }, { id: 3 }], 'Selected Ids: one item per selected row');
  const rr = r1.node('Re-read Rows');
  eq(r1.outs('Selected Ids'), ['Re-read Rows'], 'Selected Ids -> Re-read Rows');
  eq([rr.parameters.operation, rr.parameters.dataTableId.value, filters(rr), rr.alwaysOutputData, !!rr.executeOnce], ['get', QUEUE, [['id', 'eq', '={{ $json.id }}']], true, false],
    'Re-read Rows: V2_publish_queue by each selected id, alwaysOutputData, once per item');
  eq(r1.outs('Re-read Rows'), ['CAS Cleanup'], 'Re-read Rows -> CAS Cleanup');
  // A selected row missing from the re-read fails the run (no delete)
  await assert.rejects(runNodeAsync(r1.node('CAS Cleanup').parameters.jsCode, { 'Plan Writes': [plan], 'Re-read Rows': [{}] }, NOW), /REREAD_MISSING/);
  checks++;
  const sk = r1.node('Split Out Asset Keys');
  eq([r1.outs('CAS Cleanup'), sk.parameters.fieldToSplitOut, sk.parameters.options.destinationFieldName, sk.alwaysOutputData], [['Split Out Asset Keys'], 'asset_keys', 'asset_key', true],
    'CAS Cleanup -> Split Out Asset Keys (asset_keys -> asset_key)');
  eq(r1.outs('Split Out Asset Keys'), ['Has Key?'], 'Split Out Asset Keys -> Has Key?');
  eq([ifTrue(r1.node('Has Key?'), { asset_key: 'ab'.repeat(16) }), ifTrue(r1.node('Has Key?'), {})], [true, false], 'Has Key?: key true, empty item false');
  eq([r1.outs('Has Key?', 0), r1.outs('Has Key?', 1)], [['Delete Blobs'], ['Build Logs']], 'Has Key? true -> Delete Blobs, false -> Build Logs');
  const del = r1.node('Delete Blobs');
  eq([del.parameters.operation, del.parameters.dataTableId.value, filters(del)], ['deleteRows', BLOBS, [['asset_key', 'eq', '={{ $json.asset_key }}']]], 'Delete Blobs: V2_media_blobs by asset_key');
  eq(r1.outs('Delete Blobs'), ['Build Logs'], 'Delete Blobs -> Build Logs');
  // 7. model and action never persisted
  const keysDeep = (o, acc = new Set()) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { acc.add(k); keysDeep(v, acc); } return acc; };
  const persisted = keysDeep({ blobs: plan.blobs, updates: plan.updates });
  ok(!persisted.has('model') && !persisted.has('action'), 'Plan Writes blobs/updates carry no model / action (slides had both)');
  eq(JSON.parse(plan.updates[0].data.rendered_media_json).map(m => m.url), plan.blobs.map(b => 'https://vmi3593541.contaboserver.net/webhook/leaguesroundup-v2-media?asset=' + b.asset_key), 'media URL = V2-M1 static path + ?asset=<key>');
  ok(plan.updates.every(u => !/"(model|action)"/.test(String(u.data.rendered_media_json || ''))), 'rendered_media_json has no model / action');
  for (const n of ['Insert Blobs', ...cas]) ok(!cols(r1.node(n)).some(c => c === 'model' || c === 'action'), n + ': no model / action column');
}

// 8. Logging, copied from Q1
function testLogging() {
  ok(r1.node('Build Logs').executeOnce === true, 'Build Logs runs once');
  eq(r1.outs('Build Logs'), ['Has Transitions?'], 'Build Logs -> Has Transitions?');
  eq([r1.outs('Has Transitions?', 0), r1.outs('Has Transitions?', 1)], [['Insert State Transitions'], ['Has Run To Log?']], 'Has Transitions? true -> transitions, false -> Has Run To Log?');
  eq(r1.outs('Insert State Transitions'), ['Build Run Row'], 'Insert State Transitions -> Build Run Row');
  eq(r1.outs('Build Run Row'), ['Log Run (v2_runs)'], 'Build Run Row -> Log Run (v2_runs)');
  eq(r1.outs('Has Run To Log?'), ['Build Run Row (no trans)'], 'Has Run To Log? -> Build Run Row (no trans)');
  eq(r1.outs('Build Run Row (no trans)'), ['Log Run (v2_runs, no transitions)'], 'Build Run Row (no trans) -> Log Run (v2_runs, no transitions)');
  for (const [mine, q1] of [['Has Transitions?', 'Has Transitions?'], ['Insert State Transitions', 'Insert State Transitions'], ['Build Run Row', 'Build Run Row'],
    ['Log Run (v2_runs)', 'Insert v2_runs'], ['Has Run To Log?', 'Has Run To Log?'], ['Build Run Row (no trans)', 'Build Run Row (no trans)'],
    ['Log Run (v2_runs, no transitions)', 'Insert v2_runs (no trans)']]) eq([r1.node(mine).type, r1.node(mine).parameters], [Q1[q1].type, Q1[q1].parameters], mine + ' = Q1 ' + q1);
  eq(r1.node('Log Run (v2_runs)').parameters.dataTableId.value, '6iHNKrmxmeTjKWIv', 'v2_runs table');
  eq(r1.node('Log Run (v2_runs, no transitions)').parameters.dataTableId.value, '6iHNKrmxmeTjKWIv', 'v2_runs table (no transitions path)');
  eq(r1.node('Insert State Transitions').parameters.dataTableId.value, 'WQ9IX7oTdOOWJjjt', 'v2_state_transitions table');
}

// 9. Triggers, settings, sticky note
function testTriggers() {
  eq(r1.node('Manual Run').type, 'n8n-nodes-base.manualTrigger', 'manual trigger');
  const s = r1.node('Every 10 min (inactive)');
  eq([s.type, s.parameters.rule.interval], ['n8n-nodes-base.scheduleTrigger', [{ field: 'minutes', minutesInterval: 10 }]], 'schedule every 10 min');
  eq([r1.outs('Manual Run'), r1.outs('Every 10 min (inactive)')], [['Read V2 Settings'], ['Read V2 Settings']], 'both triggers -> Read V2 Settings');
  const note = R1.nodes.find(n => n.type === 'n8n-nodes-base.stickyNote');
  ok(note && /SHADOW/.test(note.parameters.content) && /INACTIVE/i.test(note.parameters.content) && /src\/v2r1/.test(note.parameters.content) && /build_v2_r1\.py/.test(note.parameters.content), 'sticky note: SHADOW, inactive, source paths');
  ok(M1.nodes.some(n => n.type === 'n8n-nodes-base.stickyNote' && /src\/v2m1/.test(n.parameters.content)), 'M1 sticky note with source path');
  eq([R1.settings.saveDataSuccessExecution, R1.settings.errorWorkflow], ['none', 'eCD4YLeC7sGIsiWt'], 'R1: no image-sized success executions kept; WF-C02 error workflow');
}

// 10. V2-M1
async function testM1() {
  const wh = m1.node('Serve V2 Media');
  eq([wh.type, wh.parameters.httpMethod, wh.parameters.path, wh.parameters.responseMode], ['n8n-nodes-base.webhook', 'GET', 'leaguesroundup-v2-media', 'responseNode'], 'webhook GET static path leaguesroundup-v2-media (key in ?asset=), respond via node');
  ok(/^[0-9a-f-]{36}$/.test(wh.webhookId), 'webhookId set');
  const order = ['Serve V2 Media', 'Validate Key', 'Key Valid?', 'Read One Blob', 'Read Queue Row', 'Authorize Delivery', 'Serve?', 'Prepare JPEG', 'Return JPEG'];
  for (let i = 0; i + 1 < order.length; i++) eq(m1.outs(order[i]), [order[i + 1]], `${order[i]} -> ${order[i + 1]}`);
  eq([m1.outs('Key Valid?', 1), m1.outs('Serve?', 1)], [['Return 404'], ['Return 404']], 'invalid key / not served -> Return 404');
  // the IFs read what the Code nodes produce
  const vk = async asset_key => (await runNodeAsync(m1.node('Validate Key').parameters.jsCode, {}, NOW, { inputItems: [{ query: { asset: asset_key } }] }))[0].json;
  eq([ifTrue(m1.node('Key Valid?'), await vk('ab'.repeat(16))), ifTrue(m1.node('Key Valid?'), await vk('../x'))], [true, false], 'Key Valid? follows Validate Key');
  eq([ifTrue(m1.node('Serve?'), { serve: true, jpg_base64: 'x' }), ifTrue(m1.node('Serve?'), { serve: false })], [true, false], 'Serve? follows Authorize Delivery');
  const blob = m1.node('Read One Blob'), q = m1.node('Read Queue Row');
  eq([blob.parameters.dataTableId.value, filters(blob), blob.parameters.returnAll, blob.parameters.limit, blob.executeOnce, blob.alwaysOutputData],
    [BLOBS, [['asset_key', 'eq', "={{ $('Validate Key').first().json.asset_key }}"]], false, 2, true, true], 'Read One Blob: by asset_key, at most 2 rows (Authorize needs exactly one)');
  eq([q.parameters.dataTableId.value, filters(q), q.executeOnce, q.alwaysOutputData],
    [QUEUE, [['id', 'eq', "={{ $('Read One Blob').first().json.queue_row_id ?? -1 }}"]], true, true], 'Read Queue Row: V2_publish_queue by blob.queue_row_id');
  const ok200 = m1.node('Return JPEG').parameters, nf = m1.node('Return 404').parameters;
  eq([ok200.respondWith, ok200.inputFieldName, ok200.options.responseCode, ok200.options.responseHeaders.entries],
    ['binary', 'data', 200, [{ name: 'Content-Type', value: 'image/jpeg' }, { name: 'Cache-Control', value: 'no-store' }]], 'Return JPEG: binary data, image/jpeg, no-store');
  eq([nf.respondWith, nf.options.responseCode, nf.options.responseHeaders.entries], ['noData', 404, [{ name: 'Cache-Control', value: 'no-store' }]], 'Return 404: empty body, no-store');
  eq(M1.nodes.filter(n => n.type === 'n8n-nodes-base.dataTable').map(n => n.parameters.operation), ['get', 'get'], 'M1 only reads');
}

// 11. Reads
function testReads() {
  const rd = r1.node('Read Draft Rows');
  eq([rd.parameters.dataTableId.value, rd.parameters.matchType, filters(rd), rd.executeOnce], [QUEUE, 'anyCondition', [['status', 'eq', 'DRAFT'], ['status', 'eq', 'APPROVED']], true], 'Read Draft Rows: DRAFT or APPROVED');
  eq([r1.node('Read V2 Settings').parameters.dataTableId.value, r1.node('Read V2 Settings').executeOnce], ['bl0jvgb6SXRemPcx', true], 'Read V2 Settings: V2_settings');
  const perItem = { 'Read Fixtures': ['Aj3qo0erZYZh5cEF', 'allConditions', [['fixture_id', 'eq', '={{ String($json.fixture_id) }}']]],
    'Read Standings': ['zOfDyM5LURQBGcfk', 'anyCondition', [['team_id', 'eq', '={{ String($json.home_team_id) }}'], ['team_id', 'eq', '={{ String($json.away_team_id) }}'], ['competition_id', 'eq', '={{ String($json.competition_id) }}']]],
    'Read Team Codes': ['SLKM8RXLiJfCkM7D', 'anyCondition', [['team_id', 'eq', '={{ String($json.home_team_id) }}'], ['team_id', 'eq', '={{ String($json.away_team_id) }}']]],
    'Read H2H Cache': ['jeJvSdJrhfcIsTwA', 'allConditions', [['fixture_id', 'eq', '={{ String($json.fixture_id) }}']]] };
  for (const [name, [tid, match, f]] of Object.entries(perItem)) {
    const n = r1.node(name);
    eq([n.parameters.dataTableId.value, n.parameters.matchType, filters(n), !!n.executeOnce, n.alwaysOutputData, n.parameters.returnAll], [tid, match, f, false, true, true], name + ': table, filter (String() as WF-17: string key columns), once per key item, alwaysOutputData');
  }
  eq(exportNodes('WF-17-Original-Image-Production__gMx3XqV3cyqAjYE1.json')['Read v4 H2H Cache'].parameters.dataTableId.value, 'jeJvSdJrhfcIsTwA', 'H2H table id = WF-17 Read v4 H2H Cache');
  eq([r1.ins('Read Fixtures'), r1.ins('Read Standings'), r1.ins('Read Team Codes'), r1.ins('Read H2H Cache')],
    [[['Fixture Keys', 0, 0]], [['Context Keys', 0, 0]], [['Context Keys', 0, 0]], [['Context Keys', 0, 0]]], 'reads fed by their key nodes');
  eq(r1.ins('Context Keys'), [['Read Fixtures', 0, 0]], 'Context Keys after Read Fixtures (team ids come from 04_fixtures)');
  eq(R1.nodes.filter(n => n.type === 'n8n-nodes-base.httpRequest').length, 0, 'no HTTP Request node (no API-Football)');
}

(async () => {
  testGeneral();
  testCodeAssembly();
  testNodeRefs();
  testRouting();
  await testRoutingRuns();
  testKeyPool();
  await testStoryCopies();
  await testWrites();
  testLogging();
  testTriggers();
  await testM1();
  testReads();
  console.log(`V2-R1 build: ${checks}/${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
