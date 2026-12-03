// V2-R1 Task 2: card render glue (UPCOMING / POSTPONED / CANCELLED -> v4, RESULTS -> v3 result) on the WF-17 core.
// Fixture rows are real 04_fixtures rows (read once, 3 Dec 2026). 04_fixtures had no PST row that day, so the
// PST/ABD/INT cases use a copy of the real CANC row with its status changed (see tests below).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { runNodeAsync } = require('./harness-async');

const ROOT = path.join(__dirname, '..');
const CODE = fs.readFileSync(path.join(ROOT, 'src/render/night-pitch-core.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(ROOT, 'src/v2r1/sha256.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(ROOT, 'src/v2r1/glue-common.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(ROOT, 'src/v2r1/render-cards.js'), 'utf8');
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v2r1/fixtures.json'), 'utf8'));
const CREST = fs.readFileSync(path.join(ROOT, 'tests/fixtures/v2r1/crest.png'));
const NOW = '2026-12-03T06:00:00Z';
const byId = id => JSON.parse(JSON.stringify(FIX.find(r => String(r.fixture_id) === String(id))));
const NS = '1575244', FT = '1648356', CANC = '1640085', SLIM = '1644335';
const SCRATCH = process.env.V2R1_SCRATCH || '';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

const ALLOWED = /^https:\/\/media\.api-sports\.io\/football\/(teams|leagues)\/\d+\.png$/;
const crestHttp = calls => async opts => { calls && calls.push(opts.url); if (!ALLOWED.test(opts.url)) throw new Error('unexpected url'); return CREST; };

function run(rows, fixtures, { http = crestHttp(), standings = [], codes = [], h2h = [] } = {}) {
  return runNodeAsync(CODE, {
    'Select Rows': rows, 'Read Fixtures': fixtures, 'Read Standings': standings,
    'Read Team Codes': codes, 'Read H2H Cache': h2h,
  }, NOW, { http }).then(items => items.map(i => i.json));
}
const qrow = (id, ct, fixtureIds, extra = {}) => ({
  queue_row_id: id, publish_key: 'PK_' + id, content_type: ct, format: 'FEED_CAROUSEL',
  slides: fixtureIds.map(f => ({ fixture_id: f })), ...extra,
});
// JPEG checks: SOI ffd8, SOF0 (ffc0) height/width, size cap.
function jpegSize(b64) {
  const b = Buffer.from(b64, 'base64');
  assert.strictEqual(b.readUInt16BE(0), 0xffd8, 'JPEG SOI');
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new Error('bad JPEG marker at ' + i);
    const mk = b[i + 1], len = b.readUInt16BE(i + 2);
    if (mk === 0xc0) return { bytes: b.length, h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7), buf: b };
    i += 2 + len;
  }
  throw new Error('no SOF0');
}
function okCard(o, template, m) {
  ok(o.ok === true, m + ': ok (' + (o.error || '') + ')');
  eq(o.template, template, m + ': template');
  eq([o.width, o.height], [1080, 1350], m + ': declared size');
  const j = jpegSize(o.jpg_base64);
  eq([j.w, j.h], [1080, 1350], m + ': SOF0 size');
  ok(j.bytes <= 500000, m + ': <= 500 KB (' + j.bytes + ')');
  eq(o.bytes, j.bytes, m + ': bytes field');
  eq(o.sha256, require('crypto').createHash('sha256').update(j.buf).digest('hex'), m + ': sha256');
  return j;
}
const save = (name, o) => { if (SCRATCH && o.jpg_base64) fs.writeFileSync(path.join(SCRATCH, name), Buffer.from(o.jpg_base64, 'base64')); };
const withStatus = (row, st) => { const r = JSON.parse(JSON.stringify(row)); r.match_status = st; const raw = JSON.parse(r.raw_json); raw.fixture.status.short = st; r.raw_json = JSON.stringify(raw); return r; };
// A fixture whose raw_json makes only the v4 builder throw: buildModelV4 reads raw.lineups, v3 never does.
const v4Breaker = row => { const r = JSON.parse(JSON.stringify(row)); const raw = JSON.parse(r.raw_json); Object.defineProperty(raw, 'lineups', { get() { throw new Error('malformed lineups'); } }); r.raw_json = raw; return r; };

(async () => {
  // upcoming slide renders v4 1080x1350 <= 500 KB; crest URLs fetched only from api-sports
  {
    const calls = [];
    const out = await run([qrow(11, 'UPCOMING', [NS])], [byId(NS)], { http: crestHttp(calls) });
    eq(out.length, 1, 'upcoming: one item');
    eq([out[0].queue_row_id, out[0].slide_no], [11, 1], 'upcoming: ids');
    okCard(out[0], 'v4', 'upcoming');
    eq(calls.slice().sort(), ['https://media.api-sports.io/football/leagues/78.png', 'https://media.api-sports.io/football/teams/170.png', 'https://media.api-sports.io/football/teams/192.png'], 'upcoming: crest urls');
    save('upcoming_v4_' + NS + '.jpg', out[0]);
  }
  // v4 context from the three read nodes (form, rank, team code, h2h); no h2h row -> h2h null
  {
    const standings = [
      { team_id: '170', competition_id: '78', season_year: 2026, rank_position: 14, points: 12, form: 'WLDLW', last_synced_at: '2026-12-01' },
      { team_id: '192', competition_id: '78', season_year: 2026, rank_position: 9, points: 17, form: 'WWDLL', last_synced_at: '2026-12-01' },
    ];
    const codes = [{ team_id: '170', team_code: 'AUG' }, { team_id: '192', team_code: 'KOE' }];
    const h2h = [{ fixture_id: NS, home_team_id: '170', away_team_id: '192', h2h_n: 5, h2h_home_wins: 2, h2h_draws: 1, h2h_away_wins: 2, fetched_at: '2026-12-02' }];
    const out = await run([qrow(12, 'UPCOMING', [NS])], [byId(NS)], { standings, codes, h2h });
    okCard(out[0], 'v4', 'ctx');
    eq(out[0].model.h2h, { n: 5, hw: 2, d: 1, aw: 2 }, 'ctx: h2h from cache');
    eq([out[0].model.home_abbr, out[0].model.away_abbr], ['AUG', 'KOE'], 'ctx: team codes');
    eq([out[0].model.form_home, out[0].model.form_away], ['WLDLW', 'LLDWW'], 'ctx: form (oldest -> newest)');
    const none = await run([qrow(13, 'UPCOMING', [NS])], [byId(NS)], { standings, codes });
    eq(none[0].model.h2h, null, 'ctx: no h2h row -> null');
  }
  // results slide renders v3
  {
    const out = await run([qrow(21, 'RESULTS', [FT])], [byId(FT)]);
    okCard(out[0], 'v3', 'results');
    save('results_v3_' + FT + '.jpg', out[0]);
  }
  // CANCELLED (real CANC row) renders v4
  {
    const out = await run([qrow(31, 'CANCELLED', [CANC])], [byId(CANC)]);
    okCard(out[0], 'v4', 'cancelled');
    eq(out[0].model.status, 'CANCELLED', 'cancelled: status cell');
    save('cancelled_v4_' + CANC + '.jpg', out[0]);
  }
  // PST slide renders v4 and never v3
  {
    const pst = withStatus(byId(CANC), 'PST');
    const good = await run([qrow(41, 'POSTPONED', [CANC])], [pst]);
    okCard(good[0], 'v4', 'postponed');
    eq(good[0].model.status, 'POSTPONED', 'postponed: status cell');
    save('postponed_v4_' + CANC + '.jpg', good[0]);
    const bad = await run([qrow(42, 'POSTPONED', [CANC])], [v4Breaker(pst)]);
    eq(bad[0].ok, false, 'postponed v4 error: ok:false');
    ok(/malformed lineups/.test(bad[0].error), 'postponed v4 error: error kept (' + bad[0].error + ')');
    ok(!('jpg_base64' in bad[0]) && !('template' in bad[0]), 'postponed v4 error: no image, no v3');
    const up = await run([qrow(43, 'UPCOMING', [CANC])], [v4Breaker(pst)]);
    okCard(up[0], 'v3', 'upcoming v4 error -> v3 fallback');
  }
  // ABD maps to CANC, INT maps to SUSP (input mapping before buildModelV4)
  {
    const out = await run([qrow(51, 'CANCELLED', [CANC]), qrow(52, 'POSTPONED', [NS])], [withStatus(byId(CANC), 'ABD'), withStatus(byId(NS), 'INT')]);
    okCard(out[0], 'v4', 'ABD');
    eq(out[0].model.status, 'CANCELLED', 'ABD -> CANC');
    okCard(out[1], 'v4', 'INT');
    eq(out[1].model.status, 'SUSPENDED', 'INT -> SUSP');
  }
  // RESULTS on NS fixture -> ok:false, error mentions not finished
  {
    const out = await run([qrow(61, 'RESULTS', [NS])], [byId(NS)]);
    eq(out[0].ok, false, 'results on NS: ok:false');
    ok(/not finished/.test(out[0].error), 'results on NS: error mentions not finished (' + out[0].error + ')');
  }
  // missing fixture row -> ok:false; other slides of the same row still render
  {
    const out = await run([qrow(71, 'UPCOMING', ['999999', NS])], [byId(NS)]);
    eq(out.length, 2, 'missing: one item per slide');
    eq([out[0].slide_no, out[0].ok], [1, false], 'missing fixture: ok:false');
    ok(/not found/.test(out[0].error), 'missing fixture: error (' + out[0].error + ')');
    eq([out[1].slide_no, out[1].ok], [2, true], 'missing fixture: next slide still renders');
  }
  // crest http rejects -> still ok:true (default harness http rejects every request)
  {
    const out = await runNodeAsync(CODE, { 'Select Rows': [qrow(81, 'UPCOMING', [NS]), qrow(82, 'RESULTS', [FT])], 'Read Fixtures': [byId(NS), byId(FT)], 'Read Standings': [], 'Read Team Codes': [], 'Read H2H Cache': [] }, NOW).then(i => i.map(x => x.json));
    okCard(out[0], 'v4', 'crest reject v4');
    okCard(out[1], 'v3', 'crest reject v3');
    // crest URL off the allow-list is never fetched
    const calls = [];
    const fx = byId(NS); const raw = JSON.parse(fx.raw_json); raw.teams.home.logo = 'https://evil.example/teams/170.png'; fx.raw_json = JSON.stringify(raw);
    const o2 = await run([qrow(83, 'UPCOMING', [NS])], [fx], { http: crestHttp(calls) });
    okCard(o2[0], 'v4', 'crest off allow-list');
    ok(!calls.some(u => /evil/.test(u)), 'crest off allow-list: not fetched');
  }
  // slimmed fixture (raw_json without lineups/events, kickoff > 5 days ago) renders
  {
    const slim = byId(SLIM);
    ok(Date.parse(NOW) - Date.parse(slim.kickoff_at) > 5 * 86400e3 && !('lineups' in JSON.parse(slim.raw_json)) && !('events' in JSON.parse(slim.raw_json)), 'slim fixture is slimmed and > 5 days old');
    const out = await run([qrow(91, 'RESULTS', [SLIM]), qrow(92, 'UPCOMING', [SLIM])], [slim]);
    okCard(out[0], 'v3', 'slimmed results');
    okCard(out[1], 'v4', 'slimmed v4');
    save('results_v3_slim_' + SLIM + '.jpg', out[0]);
  }
  // names 1. FC Koln / UD Logrones render; model text equals the input
  {
    const out = await run([qrow(101, 'UPCOMING', [NS]), qrow(102, 'RESULTS', [SLIM])], [byId(NS), byId(SLIM)]);
    okCard(out[0], 'v4', 'Koln');
    eq([out[0].model.home, out[0].model.away], ['FC Augsburg', '1. FC Köln'], 'Koln: model names');
    okCard(out[1], 'v3', 'Logrones');
    eq([out[1].model.home, out[1].model.away], ['Amorebieta', 'UD Logroñés'], 'Logrones: model names');
  }
  // POSTPONED / CANCELLED slide whose fixture is back to a normal status -> ok:false STATUS_CHANGED (no upcoming card)
  {
    const out = await run([qrow(121, 'POSTPONED', [NS]), qrow(122, 'CANCELLED', [FT])], [byId(NS), byId(FT)]);
    for (const o of out) {
      eq(o.ok, false, 'status changed: ok:false (' + o.queue_row_id + ')');
      ok(/^STATUS_CHANGED/.test(o.error), 'status changed: error (' + o.error + ')');
    }
  }
  // queue row with missing / empty / string-encoded slides
  {
    const out = await run([
      { queue_row_id: 131, content_type: 'UPCOMING', format: 'FEED_CAROUSEL' },
      qrow(132, 'UPCOMING', []),
      { ...qrow(133, 'UPCOMING', []), slides: JSON.stringify([{ fixture_id: NS }]) },
      { ...qrow(134, 'UPCOMING', []), slides: 'not json' },
    ], [byId(NS)]);
    eq(out.length, 4, 'slides: one item per row');
    eq(out[0], { queue_row_id: 131, slide_no: 1, ok: false, error: 'NO_SLIDES' }, 'slides missing -> NO_SLIDES');
    eq(out[1], { queue_row_id: 132, slide_no: 1, ok: false, error: 'NO_SLIDES' }, 'slides empty -> NO_SLIDES');
    eq(out[2].queue_row_id, 133, 'slides string: row id');
    okCard(out[2], 'v4', 'slides string-encoded');
    eq(out[3], { queue_row_id: 134, slide_no: 1, ok: false, error: 'NO_SLIDES' }, 'slides bad string -> NO_SLIDES');
  }
  // unknown content type -> ok:false
  {
    const out = await run([qrow(111, 'STANDINGS', [NS])], [byId(NS)]);
    eq(out[0].ok, false, 'unknown content type: ok:false');
  }
  // Select Rows items of other kinds give no card item ($('Select Rows') returns every row, whatever the routing)
  {
    const up = { queue_row_id: 141, content_type: 'UPCOMING', format: 'STORY', kind: 'upcoming_story', rows: [{ fixture_id: NS }] };
    const st = { queue_row_id: 142, content_type: 'STANDINGS', format: 'STORY', kind: 'standings_story', rows: [] };
    const out = await run([up, qrow(143, 'UPCOMING', [NS], { kind: 'card' }), st], [byId(NS)]);
    eq(out.map(o => o.queue_row_id), [143], 'kind upcoming_story / standings_story: no card item');
    okCard(out[0], 'v4', 'kind card still renders');
    eq(await run([up, st], [byId(NS)]), [], 'only story kinds -> no items');
  }
  console.log(`V2-R1 render cards: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
