// V2-R1 Task 4: standings story (WF-27 look). The WF-27 Edit Image nodes cannot run in Node, so this covers:
// - src/v2r1/prepare-story-rows.js (V2 payload -> the per-row fields WF-27's render chain reads, + queue_row_id),
// - the WF-27 chain's Code nodes (Fetch Story Crests, Group Crests Per League, Encode Story JPEG) run on its output,
//   with Resize Crests simulated as a pass-through and Render Standings Story's expressions evaluated on Group's output,
// - src/v2r1/emit-story-slide.js (Encode output -> Task 2's slide item),
// - node identity: scripts/copy_wf27_story_nodes.py returns WF-27's nodes with identical parameters.
// Input is the real V2_publish_queue row 96 (STANDINGS / STORY, Ligue 1, 18 rows) and its 18 real 08_standings rows,
// read once, read-only, on 3 Dec 2026 (tests/fixtures/v2r1/standings-story-96.json).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { runNodeAsync } = require('./harness-async');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const PREP = read('src/v2r1/prepare-story-rows.js');
const EMIT = read('src/v2r1/sha256.js') + '\n' + read('src/v2r1/emit-story-slide.js');
const R96 = JSON.parse(read('tests/fixtures/v2r1/standings-story-96.json'));
const WF27 = JSON.parse(read('workflows/WF-27-Standings-Story-Builder-auto-on-table-change__2W1w5D7WBfVlAwac.json'));
const WF27_NODES = Object.fromEntries(((WF27.activeVersion && WF27.activeVersion.nodes) || WF27.nodes).map(n => [n.name, n]));
const COPIED = JSON.parse(execFileSync('python3', [path.join(ROOT, 'scripts/copy_wf27_story_nodes.py')], { encoding: 'utf8' }));
const NOW = '2026-12-01T12:00:00Z';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const clone = o => JSON.parse(JSON.stringify(o));

// Select Rows item as Task 5 produces it (payload rows[] and story fields unpacked).
const payload96 = () => JSON.parse(R96.queue_row.payload_json);
const q96 = (over = {}) => {
  const p = payload96();
  return { queue_row_id: 96, publish_key: R96.queue_row.publish_key, content_type: 'STANDINGS', format: 'STORY', kind: 'standings_story',
    competition_name: R96.queue_row.competition_name, rows: p.rows, competition_id: p.competition_id, season_year: p.season_year,
    round: p.round, group: p.group, ...over };
};
const st96 = () => clone(R96.standings);
const prep = (rows, standings = st96()) => runNodeAsync(PREP, { 'Select Rows': rows, 'Read Standings': standings }, NOW, {}).then(o => o.map(i => i.json));
const fakeRows = n => Array.from({ length: n }, (_, i) => ({ rank: i + 1, team: 'Team ' + (i + 1), played: 10, won: 5, drawn: 2, lost: 3, gd: 0, points: 17, form: 'WDL' }));

// --- run an n8n Code node body with binary items (the harness has no binary support) ---
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
function runBinaryNode(code, nodes, items, http) {
  const $ = name => { if (!(name in nodes)) throw new Error('no node ' + name); const arr = nodes[name]; return { all: () => arr, first: () => arr[0] }; };
  const $input = { all: () => items, first: () => items[0] };
  const helpers = {
    httpRequest: http || (async () => { throw new Error('no http mock'); }),
    prepareBinaryData: async (buf, fileName, mimeType) => ({ data: Buffer.from(buf).toString('base64'), fileName, mimeType }),
    getBinaryDataBuffer: async (k, prop) => Buffer.from(items[k].binary[prop].data, 'base64'),
  };
  return new AsyncFunction('$', '$input', 'require', code).call({ helpers }, $, $input, require);
}
// Minimal RGBA PNG header-bearing buffer of a given size (only the IHDR size is read downstream).
const pngOf = (w, h) => { const b = Buffer.alloc(64); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
// Minimal JPEG: SOI, SOF0 with the given size, filler, EOI.
const jpegOf = (w, h, fill = 1000) => {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.alloc(fill, 0x55), Buffer.from([0xff, 0xd9])]);
};
const code = name => COPIED.nodes.find(n => n.name === name).parameters.jsCode;

// Runs the copied chain on prepared items: Fetch -> (Resize = pass-through) -> Group -> Render (expressions only) -> Encode -> Emit.
async function runChain(prepared, jpegFor) {
  const renderItems = gate(prepared)[0].map(json => ({ json }));
  const urls = [];
  const http = async o => { urls.push(o.url); const m = o.url.match(/\/(teams|leagues)\/(\d+)\.png$/); if (!m) throw new Error('404'); return m[1] === 'leagues' ? pngOf(120, 100) : pngOf(48, 40); };
  const fetched = await runBinaryNode(code('Fetch Story Crests'), {}, renderItems, http);
  const grouped = await runBinaryNode(code('Group Crests Per League'), { 'Prepare Story Rows': prepared.map(json => ({ json })) }, fetched);
  const rendered = grouped.map(g => ({ json: g.json, binary: { data: { data: jpegFor(g.json).toString('base64') } } }));
  const encoded = await runBinaryNode(code('Encode Story JPEG'), {}, rendered);
  const slides = await runBinaryNode(EMIT, { 'Prepare Story Rows': prepared.map(json => ({ json })) }, encoded);
  return { urls, fetched, grouped, encoded, slides: slides.map(i => i.json) };
}
// Story Rows Ready? (copy of WF-27 Fresh Table Ready?): strict string equals on $json.action. Returns [true, false] outputs.
function gate(items) {
  const c = COPIED.gate.parameters.conditions;
  eq([c.options.typeValidation, c.combinator, c.conditions.length, c.conditions[0].operator], ['strict', 'and', 1, { type: 'string', operation: 'equals' }], 'gate: one strict string-equals condition');
  const expr = c.conditions[0].leftValue.slice(3, -2).trim();
  const t = [], f = [];
  for (const j of items) {
    const v = new Function('$json', 'return (' + expr + ')')(j);
    ok(typeof v === 'string', 'gate: left value is a string for queue row ' + j.queue_row_id + ' (strict validation)');
    (v === c.conditions[0].rightValue ? t : f).push(j);
  }
  return [t, f];
}
// Every `={{ ... }}` expression in Render Standings Story, evaluated on one Group output item.
function renderExpressions() {
  const out = [];
  const walk = v => { if (typeof v === 'string' && v.startsWith('={{')) out.push(v.slice(3, -2).trim()); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(WF27_NODES['Render Standings Story'].parameters);
  return out;
}

(async () => {
  // Node identity: the copied nodes are WF-27's nodes, parameters deep-equal, new ids
  {
    eq(COPIED.nodes.map(n => n.name), ['Fetch Story Crests', 'Resize Crests', 'Group Crests Per League', 'Render Standings Story', 'Encode Story JPEG'], 'copied chain nodes in order');
    for (const n of COPIED.nodes) {
      const w = WF27_NODES[n.name];
      eq([n.type, n.typeVersion], [w.type, w.typeVersion], n.name + ': type/version');
      ok(n.id !== w.id && /^[0-9a-f-]{36}$/.test(n.id), n.name + ': new id');
      if (n.name === 'Group Crests Per League') {
        // The only change: the node it reads its per-league items from ("Verify Fresh Table" in WF-27).
        const wcode = w.parameters.jsCode;
        eq(wcode.split("$('Verify Fresh Table')").length, 2, 'WF-27 Group reads Verify Fresh Table exactly once');
        eq(n.parameters, { ...w.parameters, jsCode: wcode.replace("$('Verify Fresh Table')", "$('Prepare Story Rows')") }, n.name + ': parameters = WF-27 with the one node reference renamed');
      } else {
        eq(n.parameters, w.parameters, n.name + ': parameters deep-equal WF-27');
      }
    }
    eq(COPIED.gate.name, 'Story Rows Ready?', 'gate name');
    eq(COPIED.gate.parameters, WF27_NODES['Fresh Table Ready?'].parameters, 'gate parameters = WF-27 Fresh Table Ready? (action == RENDER)');
    ok(COPIED.gate.id !== WF27_NODES['Fresh Table Ready?'].id, 'gate: new id');
    const ids = [...COPIED.nodes, COPIED.gate].map(n => n.id);
    eq(new Set(ids).size, ids.length, 'ids unique');
    // Deep copy: WF-27 export file is not changed by the script
    eq(JSON.parse(read('workflows/WF-27-Standings-Story-Builder-auto-on-table-change__2W1w5D7WBfVlAwac.json')), WF27, 'WF-27 export unchanged');
  }

  // Ligue 1 (row 96): 18 prepared rows, team_id + zone from 08_standings, numbers from the payload
  const p96 = payload96();
  {
    const out = await prep([q96()]);
    eq(out.length, 1, 'row 96: one item');
    const j = out[0];
    eq([j.action, j.queue_row_id, j.competition_id, j.season, j.competition_name_en, j.team_count], ['RENDER', 96, 61, 2026, 'Ligue 1', 18], 'row 96: header fields');
    eq(j.slots.length, 18, 'row 96: 18 slots');
    const byName = new Map(R96.standings.map(s => [s.team_name, s]));
    eq(j.slots.map(s => s.team_id), p96.rows.map(r => Number(byName.get(r.team).team_id)), 'row 96: team_id from 08_standings');
    eq(j.slots[0], { i: 0, rank: '1', team_id: 85, name: 'Paris Saint Germain', p: '12', w: '9', d: '2', l: '1', gd: '+15', pts: '29', zone: '#27d7a4', bg: '#13243b', top: 340 }, 'row 96: PSG slot');
    eq(j.slots.map(s => [s.rank, s.p, s.w, s.d, s.l, s.pts]), p96.rows.map(r => [r.rank, r.played, r.won, r.drawn, r.lost, r.points].map(String)), 'row 96: numbers = payload');
    eq(j.slots.map(s => s.gd), p96.rows.map(r => (r.gd > 0 ? '+' : '') + r.gd), 'row 96: gd signed');
    const zone = n => j.slots.find(s => s.name === n).zone;
    eq(['Nice', 'Stade Brestois 29', 'Monaco', 'Auxerre', 'Angers', 'Le Havre'].map(zone), ['#ffb547', '#ffb547', '#2a3a52', '#ffb547', '#ff5a6a', '#ff5a6a'], 'row 96: zone colours from description (WF-27 rule)');
    eq(j.slots.map(s => s.bg), j.slots.map((s, i) => (i % 2 ? '#0f1d31' : '#13243b')), 'row 96: alternating row bg');
    eq(j.slots.map(s => s.top), j.slots.map((s, i) => 340 + i * 78), 'row 96: row tops');
    eq([j.row_h, j.crest_px, j.font_px], [78, 48, 30], 'row 96: WF-27 row metrics for 18 rows');
    eq(j.title, 'LIGUE 1', 'row 96: title');
    eq(j.subtitle, 'FRANCE  •  2026/27 STANDINGS', 'row 96: subtitle from COUNTRY map');
    eq(j.footer_left, '@leaguesroundup  •  OFFICIAL STANDINGS', 'row 96: footer left');
    eq(j.footer_right, 'AFTER MATCHDAY 12', 'row 96: footer right from round');
    eq(j.blob_key, 'V2R1_STORY_96', 'row 96: blob_key carries queue_row_id through Encode');
  }

  // Full chain (Edit Image simulated): fetch urls, every Render expression resolves, slide item out
  {
    const prepared = await prep([q96()]);
    const jpg = jpegOf(1080, 1920, 300000);
    const r = await runChain(prepared, () => jpg);
    eq(r.urls.length, 19, 'chain: league crest + 18 team crests requested');
    eq(r.urls[0], 'https://media.api-sports.io/football/leagues/61.png', 'chain: league crest url');
    ok(r.urls.slice(1).every(u => /^https:\/\/media\.api-sports\.io\/football\/teams\/\d+\.png$/.test(u)), 'chain: team crest urls');
    eq(r.grouped.length, 1, 'chain: one grouped item');
    const g = r.grouped[0].json;
    const exprs = renderExpressions();
    ok(exprs.length > 600, 'chain: render expressions found (' + exprs.length + ')');
    const bad = exprs.filter(e => { const v = new Function('$json', 'return (' + e + ')')(g); return v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v)); });
    eq(bad, [], 'chain: every Render expression resolves on Group output');
    eq(g.s[0].name, 'Paris Saint Germain', 'chain: slot 0 name');
    eq(g.s[17].pts, String(p96.rows[17].points), 'chain: slot 17 points');
    eq(g.s[18].has, false, 'chain: unused template slot hidden');
    for (let i = 0; i < 36; i++) ok(r.grouped[0].binary['crest_' + i], 'chain: crest binary ' + i);
    eq(r.slides, [{ queue_row_id: 96, slide_no: 1, ok: true, template: 'standings_story', width: 1080, height: 1920, bytes: jpg.length,
      sha256: crypto.createHash('sha256').update(jpg).digest('hex'), jpg_base64: jpg.toString('base64') }], 'chain: slide item');
  }

  // Unknown team -> empty team_id, neutral zone, no throw; its crest request fails -> transparent crest, story still renders
  {
    const rows = clone(p96.rows); rows[3].team = 'Nowhere FC';
    const out = await prep([q96({ rows })]);
    eq([out.length, out[0].action], [1, 'RENDER'], 'unknown team: still renders');
    eq([out[0].slots[3].team_id, out[0].slots[3].zone, out[0].slots[3].name], ['', '#2a3a52', 'Nowhere FC'], 'unknown team: no crest id, no zone colour');
    eq(out[0].slots.filter(s => s.team_id === '').length, 1, 'unknown team: others still joined');
    const r = await runChain(out, () => jpegOf(1080, 1920));
    eq([r.slides.length, r.slides[0].ok], [1, true], 'unknown team: chain still gives a slide');
  }

  // Row count 4..36
  {
    eq(await prep([q96({ rows: fakeRows(3) })]), [{ action: 'FAIL', queue_row_id: 96, slide_no: 1, ok: false, error: 'ROW_COUNT: 3 (allowed 4-36)' }], '3 rows -> ROW_COUNT');
    eq(await prep([q96({ rows: fakeRows(37) })]), [{ action: 'FAIL', queue_row_id: 96, slide_no: 1, ok: false, error: 'ROW_COUNT: 37 (allowed 4-36)' }], '37 rows -> ROW_COUNT');
    const four = await prep([q96({ rows: fakeRows(4) })]);
    eq([four[0].action, four[0].slots.length, four[0].row_h, four[0].crest_px, four[0].font_px], ['RENDER', 4, 78, 48, 30], '4 rows render');
    const rows36 = fakeRows(36); rows36[0].team = 'Borussia Mönchengladbach II';
    const many = await prep([q96({ rows: rows36 })]);
    eq([many[0].action, many[0].slots.length, many[0].row_h, many[0].crest_px, many[0].font_px], ['RENDER', 36, 39, 28, 18], '36 rows render with WF-27 metrics');
    eq(many[0].slots[0].name, 'Borussia Mönchengladbac.', '36 rows: names trimmed to 24 (WF-27 rule for > 24 rows)');
    const r = await runChain(many, () => jpegOf(1080, 1920));
    eq(r.slides[0].ok, true, '36 rows: chain gives a slide');
    for (const rows of [undefined, [], 'not json']) {
      eq(await prep([q96({ rows })]), [{ action: 'FAIL', queue_row_id: 96, slide_no: 1, ok: false, error: 'ROW_COUNT: 0 (allowed 4-36)' }], 'no rows: ' + JSON.stringify(rows));
    }
  }

  // Points/rank are the payload's even when 08_standings differs
  {
    const st = st96().map(s => ({ ...s, points: s.points + 100, rank_position: 19 - s.rank_position, played: 99 }));
    const out = await prep([q96()], st);
    eq(out[0].slots.map(s => [s.rank, s.pts, s.p]), p96.rows.map(r => [String(r.rank), String(r.points), String(r.played)]), 'points/rank/played from payload, not 08');
    eq(out[0].slots.map(s => s.team_id), p96.rows.map(r => Number(R96.standings.find(s => s.team_name === r.team).team_id)), 'team_id still joined');
  }

  // Join key: competition_id + season_year + team name (trimmed, case-insensitive); other competitions/seasons ignored
  {
    const st = [
      { competition_id: '2', season_year: 2026, group_name: 'UEFA Champions League', team_id: '9001', team_name: 'Lille', description: 'Relegation' },
      { competition_id: '61', season_year: 2025, group_name: 'Ligue 1', team_id: '9002', team_name: 'Lille', description: 'Relegation' },
      ...st96().map(s => ({ ...s, team_name: '  ' + s.team_name.toUpperCase() + ' ' })),
    ];
    const out = await prep([q96()], st);
    const lille = out[0].slots.find(s => s.name === 'Lille');
    eq([lille.team_id, lille.zone], [79, '#ffb547'], 'join: Lille from Ligue 1 2026 only (Europa League -> amber)');
    eq(out[0].slots.filter(s => s.team_id === '').length, 0, 'join: trimmed, case-insensitive names all match');
    const none = await prep([q96()], []);
    eq([none[0].action, none[0].slots.every(s => s.team_id === '' && s.zone === '#2a3a52')], ['RENDER', true], 'join: empty 08_standings -> no crests, no zones, still renders');
  }

  // Missing Read Standings node -> the run fails (wiring error), not a story without crests
  {
    await assert.rejects(runNodeAsync(PREP, { 'Select Rows': [q96()] }, NOW, {}), /no node Read Standings/); checks++;
  }

  // Same team name in two groups of one competition -> the row of the payload's group wins
  {
    const st = st96().filter(s => s.team_name !== 'Lyon');
    st.push({ competition_id: '61', season_year: 2026, group_name: 'Other', team_id: '7777', team_name: 'Lyon', description: 'Relegation' });
    st.push({ competition_id: '61', season_year: 2026, group_name: 'Ligue 1', team_id: '80', team_name: 'Lyon', description: '' });
    const out = await prep([q96()], st);
    eq(out[0].slots.find(s => s.name === 'Lyon').team_id, 80, 'join: payload group preferred');
  }

  // Subtitle: COUNTRY map or the competition name; group shown in the footer when it is not the competition name
  {
    const o = await prep([q96({ competition_id: 999, competition_name: 'Copa Test', group: 'Group A', round: 'Group Stage - 3', rows: fakeRows(4) })], []);
    eq([o[0].title, o[0].subtitle, o[0].footer_right], ['COPA TEST', 'COPA TEST  •  2026/27 STANDINGS', 'GROUP A  •  AFTER MATCHDAY 3'], 'unmapped competition + group');
    const pl = await prep([q96({ competition_id: 39, competition_name: 'Premier League', group: 'Premier League', season_year: 2025, round: 'Regular Season - 14' })], []);
    eq([pl[0].title, pl[0].subtitle, pl[0].footer_right], ['PREMIER LEAGUE', 'ENGLAND  •  2025/26 STANDINGS', 'AFTER MATCHDAY 14'], 'mapped competition');
    const nr = await prep([q96({ round: 'Quarter-finals' })]);
    eq(nr[0].footer_right, 'QUARTER-FINALS', 'round without a number -> round text');
    const fallback = await prep([q96({ competition_name: '' })]);
    eq(fallback[0].competition_name_en, 'Ligue 1', 'competition name falls back to payload group/title');
  }

  // Payload fields read from payload_json when Select Rows does not unpack them; rows as JSON string
  {
    const q = { queue_row_id: 96, content_type: 'STANDINGS', format: 'STORY', competition_name: 'Ligue 1', payload_json: R96.queue_row.payload_json };
    const a = await prep([q]);
    const b = await prep([q96()]);
    eq(a, b, 'payload_json fallback = unpacked');
    eq(await prep([q96({ rows: JSON.stringify(p96.rows) })]), b, 'rows as JSON string');
  }

  // Bad payload -> failure item (no throw)
  {
    const rows = clone(p96.rows); rows[5].points = 'x';
    eq(await prep([q96({ rows })]), [{ action: 'FAIL', queue_row_id: 96, slide_no: 1, ok: false, error: 'BAD_ROW: 6 points' }], 'non-numeric points');
    const rows2 = clone(p96.rows); rows2[0].team = ' ';
    eq(await prep([q96({ rows: rows2 })]), [{ action: 'FAIL', queue_row_id: 96, slide_no: 1, ok: false, error: 'BAD_ROW: 1 team' }], 'empty team name');
    eq(await prep([q96({ competition_id: null })]), [{ action: 'FAIL', queue_row_id: 96, slide_no: 1, ok: false, error: 'BAD_PAYLOAD: competition_id' }], 'no competition_id');
    eq(await prep([q96({ season_year: 'x' })]), [{ action: 'FAIL', queue_row_id: 96, slide_no: 1, ok: false, error: 'BAD_PAYLOAD: season_year' }], 'no season_year');
  }

  // Only STANDINGS/STORY items; a failing row does not stop the next one; failures bypass the render chain
  {
    const card = { queue_row_id: 5, content_type: 'RESULTS', format: 'FEED_CAROUSEL', slides: [{ fixture_id: 1 }] };
    const up = { queue_row_id: 6, content_type: 'UPCOMING', format: 'STORY', rows: [] };
    const out = await prep([card, q96({ queue_row_id: 7, rows: fakeRows(3) }), up, q96(), q96({ queue_row_id: 8, competition_id: 39, competition_name: 'Premier League', rows: fakeRows(20) })]);
    eq(out.map(o => [o.queue_row_id, o.action]), [[7, 'FAIL'], [96, 'RENDER'], [8, 'RENDER']], 'mixed: only standings stories, in order');
    const [yes, no] = gate(out);
    eq(yes.map(o => o.queue_row_id), [96, 8], 'mixed: RENDER items take the gate true branch');
    eq(no, [{ action: 'FAIL', queue_row_id: 7, slide_no: 1, ok: false, error: 'ROW_COUNT: 3 (allowed 4-36)' }], 'mixed: failure item takes the false branch unchanged');
    eq(new Set(yes.map(o => o.blob_key)).size, 2, 'mixed: blob keys unique');
    const r = await runChain(out, j => jpegOf(1080, 1920, j.queue_row_id));
    eq(r.slides.map(s => [s.queue_row_id, s.ok, s.bytes]), [[96, true, 96 + 23], [8, true, 8 + 23]], 'mixed: chain maps each JPEG back to its queue row');
    eq(r.urls.filter(u => /leagues/.test(u)), ['https://media.api-sports.io/football/leagues/61.png', 'https://media.api-sports.io/football/leagues/39.png'], 'mixed: league crests per story');
  }

  // Emit: size cap, wrong size, unknown blob
  {
    const prepared = await prep([q96()]);
    const big = await runChain(prepared, () => jpegOf(1080, 1920, 500001));
    eq([big.slides[0].queue_row_id, big.slides[0].ok, big.slides[0].error], [96, false, 'JPEG_TOO_LARGE: 500024'], 'emit: > 500 KB fails the slide');
    eq(Object.keys(big.slides[0]).sort(), ['error', 'ok', 'queue_row_id', 'slide_no'], 'emit: failure shape');
    const wrong = await runChain(prepared, () => jpegOf(1080, 1350));
    eq([wrong.slides[0].ok, wrong.slides[0].error], [false, 'BAD_JPEG_SIZE: 1080x1350'], 'emit: wrong size fails the slide');
    const enc = [{ json: { blob_key: 'V2R1_STORY_404', data_base64: jpegOf(1080, 1920).toString('base64'), byte_length: 1023 } }];
    await assert.rejects(runBinaryNode(EMIT, { 'Prepare Story Rows': prepared.map(json => ({ json })) }, enc), /UNKNOWN_BLOB_KEY: V2R1_STORY_404/); checks++;
  }

  // kind decides too: an item of another kind is skipped even with STANDINGS/STORY fields
  {
    const out = await prep([q96({ queue_row_id: 1, kind: 'card' }), q96({ queue_row_id: 2, kind: 'upcoming_story' }), q96()]);
    eq(out.map(o => [o.queue_row_id, o.action]), [[96, 'RENDER']], 'kind card / upcoming_story: no prep item');
    const up = { queue_row_id: 3, content_type: 'UPCOMING', format: 'STORY', kind: 'upcoming_story', rows: [] };
    const card = { queue_row_id: 4, content_type: 'RESULTS', format: 'FEED_CAROUSEL', kind: 'card', slides: [] };
    eq(await prep([up, card]), [], 'other kinds only -> no items');
  }
  console.log('V2-R1 standings story: ' + checks + '/' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
