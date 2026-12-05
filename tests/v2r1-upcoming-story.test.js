// V2-R1 Task 3: upcoming fixtures story (1080x1920, WF-27 standings-story frame, V1 Barlow fonts) on the WF-17 core.
// Input is the real V2_publish_queue row 91 (UPCOMING / STORY, DFB Pokal, 4 fixtures) and its 4 real 04_fixtures rows,
// read once, read-only, on 3 Dec 2026 (tests/fixtures/v2r1/upcoming-story-91.json).
// V2R1_WRITE_PREVIEW=1 also writes docs/v2-r1/upcoming-story-preview.jpg (crests fail: media.api-sports.io is
// blocked here) and docs/v2-r1/upcoming-story-preview-crests.jpg (generated coloured-circle crests).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { runNodeAsync } = require('./harness-async');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CORE = read('src/render/night-pitch-core.js') + '\n' + read('src/v2r1/sha256.js') + '\n' + read('src/v2r1/glue-common.js');
const CODE = CORE + '\n' + read('src/v2r1/render-upcoming-story.js');
const R91 = JSON.parse(read('tests/fixtures/v2r1/upcoming-story-91.json'));
const NOW = '2026-12-01T06:00:00Z';
const NAME_MAX = 300; // px a team name line may take (layout constant in render-upcoming-story.js)

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

// Generated placeholder crest: a filled circle of one colour on transparent, as an RGBA PNG.
function circlePng(rgb, size = 200) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2), a = Math.max(0, Math.min(1, size / 2 - 4 - d));
      const ring = d > size / 2 - 22 ? 1 : 0;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = ring ? 255 : rgb[0]; raw[o + 1] = ring ? 255 : rgb[1]; raw[o + 2] = ring ? 255 : rgb[2]; raw[o + 3] = Math.round(a * 255);
    }
  }
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PALETTE = [[200, 30, 45], [30, 90, 200], [240, 200, 40], [20, 150, 80], [120, 40, 160], [230, 120, 20], [60, 60, 60], [0, 160, 200], [180, 0, 90]];
const ALLOWED = /^https:\/\/media\.api-sports\.io\/football\/(teams|leagues)\/\d+\.png$/;
const circleHttp = calls => async opts => {
  calls && calls.push(opts.url);
  if (!ALLOWED.test(opts.url)) throw new Error('unexpected url');
  const id = Number(opts.url.match(/(\d+)\.png$/)[1]);
  return circlePng(PALETTE[id % PALETTE.length]);
};
const blockedHttp = async () => { throw new Error('CONNECT 403 (proxy)'); };

function run(rows, fixtures, http = circleHttp()) {
  return runNodeAsync(CODE, { 'Select Rows': rows, 'Read Fixtures': fixtures }, NOW, { http }).then(items => items.map(i => i.json));
}
// Select Rows item as Task 5 produces it (payload rows[] unpacked).
const q91 = (rows) => ({
  queue_row_id: R91.queue_row.id, publish_key: R91.queue_row.publish_key, content_type: 'UPCOMING', format: 'STORY',
  kind: 'upcoming_story', competition_name: R91.queue_row.competition_name,
  rows: rows || JSON.parse(R91.queue_row.payload_json).rows,
});
const fx91 = () => JSON.parse(JSON.stringify(R91.fixtures));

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
function okStory(o, m) {
  ok(o.ok === true, m + ': ok (' + (o.error || '') + ')');
  eq([o.slide_no, o.template, o.width, o.height], [1, 'upcoming_story', 1080, 1920], m + ': slide_no/template/size');
  const j = jpegSize(o.jpg_base64);
  eq([j.w, j.h], [1080, 1920], m + ': SOF0 size');
  ok(j.bytes <= 500000, m + ': <= 500 KB (' + j.bytes + ')');
  eq(o.bytes, j.bytes, m + ': bytes field');
  eq(o.sha256, require('crypto').createHash('sha256').update(j.buf).digest('hex'), m + ': sha256');
  return j;
}
// Measure name lines with the core's own text metrics.
async function lineWidths(model) {
  const code = CORE + '\nconst m=' + JSON.stringify(model) + ';\nreturn m.rows.map(r=>({json:{w:[...r.home_lines,...r.away_lines].map(t=>tw(FONTS.bcXB,r.name_px,t,0))}}));';
  return (await runNodeAsync(code, {}, NOW, {})).map(i => i.json.w);
}
const longRow = (i, day) => ({ fixture_id: 9000 + i, home: 'Borussia Mönchengladbach', away: 'UD Logroñés', kickoff_ksa: '2026-12-' + String(day).padStart(2, '0') + ' 2' + (i % 4) + ':30' });

(async () => {
  // Row 91 (4 rows, one day) -> one 1080x1920 JPEG <= 500 KB; crests fetched only from api-sports
  {
    const calls = [];
    const out = await run([q91()], fx91(), circleHttp(calls));
    eq(out.length, 1, 'row 91: one item');
    eq(out[0].queue_row_id, 91, 'row 91: queue_row_id');
    okStory(out[0], 'row 91');
    eq([...new Set(calls)].sort(), [
      'https://media.api-sports.io/football/leagues/81.png',
      ...[157, 159, 163, 172, 181, 183, 191, 192].map(t => 'https://media.api-sports.io/football/teams/' + t + '.png'),
    ].sort(), 'row 91: crest urls');
    eq(calls.length, 9, 'row 91: each crest fetched once');
    const m = out[0].model;
    eq(m.title, 'DFB POKAL', 'row 91: title');
    eq(m.subtitle, 'UPCOMING FIXTURES', 'row 91: subtitle');
    eq(m.rows.map(r => [r.date, r.time]), [['TUESDAY 1 DECEMBER', '20:00'], ['TUESDAY 1 DECEMBER', '20:00'], ['TUESDAY 1 DECEMBER', '22:45'], ['TUESDAY 1 DECEMBER', '22:45']], 'row 91: date/time');
    eq(m.groups, ['TUESDAY 1 DECEMBER'], 'row 91: one date line');
    eq(m.rows.map(r => r.home_lines.join(' ')), ['HOLSTEIN KIEL', 'VFB STUTTGART', 'BAYERN MÜNCHEN', 'BORUSSIA MÖNCHENGLADBACH'], 'row 91: home names');
    eq(m.rows.map(r => r.away_lines.join(' ')), ['1. FC KÖLN', 'DYNAMO DRESDEN', 'HERTHA BSC', 'SV DARMSTADT 98'], 'row 91: away names');
    eq(m.footer_right, 'ROUND OF 16', 'row 91: round from 04_fixtures');
    for (const [i, ws] of (await lineWidths(m)).entries()) ok(ws.every(w => w <= NAME_MAX), 'row 91: names fit row ' + i + ' ' + ws);
    if (process.env.V2R1_WRITE_PREVIEW) fs.writeFileSync(path.join(ROOT, 'docs/v2-r1/upcoming-story-preview-crests.jpg'), Buffer.from(out[0].jpg_base64, 'base64'));
  }
  // Crest download fails (api-sports blocked) -> placeholders, still renders
  {
    const out = await run([q91()], fx91(), blockedHttp);
    okStory(out[0], 'crests blocked');
    if (process.env.V2R1_WRITE_PREVIEW) fs.writeFileSync(path.join(ROOT, 'docs/v2-r1/upcoming-story-preview.jpg'), Buffer.from(out[0].jpg_base64, 'base64'));
  }
  // 9 rows -> ok:false TOO_MANY_ROWS, no image
  {
    const rows = Array.from({ length: 9 }, (_, i) => longRow(i, 1 + i));
    const out = await run([q91(rows)], fx91());
    eq(out, [{ queue_row_id: 91, slide_no: 1, ok: false, error: 'TOO_MANY_ROWS' }], '9 rows: TOO_MANY_ROWS');
  }
  // 8 rows on 8 days with long accented names (most crowded layout) -> renders, names fit
  {
    const rows = Array.from({ length: 8 }, (_, i) => longRow(i, 1 + i));
    const out = await run([q91(rows)], fx91());
    okStory(out[0], '8 rows / 8 days');
    eq(out[0].model.groups.length, 8, '8 rows: 8 date lines');
    eq(out[0].model.rows[0].home_lines.join(' '), 'BORUSSIA MÖNCHENGLADBACH', '8 rows: long name kept whole');
    for (const [i, ws] of (await lineWidths(out[0].model)).entries()) ok(ws.every(w => w <= NAME_MAX), '8 rows: names fit row ' + i + ' ' + ws);
    if (process.env.V2R1_SCRATCH) fs.writeFileSync(path.join(process.env.V2R1_SCRATCH, 'upcoming-story-8rows.jpg'), Buffer.from(out[0].jpg_base64, 'base64'));
  }
  // Unsorted rows are grouped by day and ordered by kickoff
  {
    const rows = [
      { fixture_id: 1, home: 'A', away: 'B', kickoff_ksa: '2026-12-02 21:00' },
      { fixture_id: 2, home: 'C', away: 'D', kickoff_ksa: '2026-12-01 18:30' },
      { fixture_id: 3, home: 'E', away: 'F', kickoff_ksa: '2026-12-02 17:00' },
    ];
    const out = await run([q91(rows)], []);
    okStory(out[0], 'unsorted');
    eq(out[0].model.rows.map(r => r.fixture_id), [2, 3, 1], 'unsorted: kickoff order');
    eq(out[0].model.groups, ['TUESDAY 1 DECEMBER', 'WEDNESDAY 2 DECEMBER'], 'unsorted: date lines');
    eq(out[0].model.footer_right, '', 'unsorted: no fixture rows -> no round');
  }
  // Fixture rows missing from 04_fixtures -> no crests are fetched, names from the payload, still renders
  {
    const calls = [];
    const out = await run([q91()], [], circleHttp(calls));
    okStory(out[0], 'no fixture rows');
    eq(calls, [], 'no fixture rows: nothing fetched');
  }
  // Crest URL off the allow-list is never fetched
  {
    const fx = fx91();
    const raw = JSON.parse(fx[0].raw_json); raw.teams.home.logo = 'https://evil.example/x.png'; fx[0].raw_json = JSON.stringify(raw);
    const calls = [];
    const out = await run([q91()], fx, circleHttp(calls));
    okStory(out[0], 'off allow-list');
    ok(!calls.includes('https://evil.example/x.png'), 'off allow-list: not fetched');
  }
  // rows as a JSON string; no rows; bad kickoff
  {
    const out = await run([{ ...q91(), rows: JSON.stringify(q91().rows) }], fx91());
    okStory(out[0], 'string rows');
    for (const rows of [undefined, [], 'not json']) {
      const o = await run([{ ...q91(), rows }], fx91());
      eq(o, [{ queue_row_id: 91, slide_no: 1, ok: false, error: 'NO_ROWS' }], 'no rows: ' + JSON.stringify(rows));
    }
    const bad = await run([q91([{ fixture_id: 1, home: 'A', away: 'B', kickoff_ksa: 'soon' }])], []);
    eq([bad[0].ok, bad[0].error], [false, 'BAD_KICKOFF: soon'], 'bad kickoff');
  }
  // Only UPCOMING/STORY items are rendered here; a failing row does not stop the next one
  {
    const card = { queue_row_id: 5, content_type: 'UPCOMING', format: 'FEED_CAROUSEL', slides: [{ fixture_id: 1648356 }] };
    const standings = { queue_row_id: 6, content_type: 'STANDINGS', format: 'STORY', rows: [] };
    const out = await run([card, { ...q91(), queue_row_id: 7, rows: [] }, standings, q91()], fx91());
    eq(out.map(o => [o.queue_row_id, o.ok]), [[7, false], [91, true]], 'mixed: only upcoming stories, in order');
  }
  // kind decides too: an item of another kind is skipped even with UPCOMING/STORY fields
  {
    const other = [{ ...q91(), queue_row_id: 8, kind: 'card' }, { ...q91(), queue_row_id: 9, kind: 'standings_story' }];
    eq(await run(other, fx91()), [], 'kind card / standings_story: no story item');
    const st = { queue_row_id: 6, content_type: 'STANDINGS', format: 'STORY', kind: 'standings_story', rows: [] };
    const card = { queue_row_id: 5, content_type: 'UPCOMING', format: 'FEED_CAROUSEL', kind: 'card', slides: [{ fixture_id: 1648356 }] };
    eq((await run([card, st, q91()], fx91())).map(o => o.queue_row_id), [91], 'kind upcoming_story only');
  }
  console.log('V2-R1 upcoming story: ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
