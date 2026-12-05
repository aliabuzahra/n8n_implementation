// ===== V2-R1 glue: upcoming fixtures story, 1080x1920 (node code = WF-17 render core + sha256 + glue-common + this glue) =====
// Layout decided by Ali (3 Dec): WF-27 standings-story frame and colours (#0b1626 background, #27d7a4 12 px top bar,
// #13243b header panel y 90-250 with an 8 px #27d7a4 left accent, alternating #13243b / #0f1d31 rows, #8fa0b8 footer),
// drawn with V1's Barlow fonts. Header: competition crest + name + "UPCOMING FIXTURES". Body: a date line per KSA day,
// then one row per fixture: home name + crest, kickoff "HH:MM" / "KSA" centred, away crest + name. At most 8 rows.
// Only Select Rows items with content_type UPCOMING and format STORY (and kind upcoming_story when kind is set) are rendered here; each gives one item (slide_no 1).
// Names and kickoff come from the payload rows; crests and round from the 04_fixtures row (newest id per fixture_id).
const W = 1080, H = 1920, MAX_ROWS = 8;
const C = { bg: [11, 22, 38], green: [39, 215, 164], panel: [19, 36, 59], alt: [15, 29, 49], grey: [143, 160, 184], light: [194, 203, 216], white: [255, 255, 255], line: [29, 51, 80], disc: [27, 48, 77] };
const BODY_TOP = 290, BODY_BOTTOM = 1790, DATE_H = 64, ROW_GAP = 6;
const NAME_MAX = 300, PILL = [466, 614], TIME_MAX = 120, HOME_CREST_R = 450, AWAY_CREST_L = 630;
const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const fixtures = all('Read Fixtures');
const upper = s => String(s == null ? '' : s).trim().toLocaleUpperCase('en-US');

// kickoff_ksa is "YYYY-MM-DD HH:MM" in KSA (V2-01). An ISO time with Z/offset is converted to KSA (UTC+3).
const kickoff = s => {
  const m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) throw new Error('BAD_KICKOFF: ' + String(s == null ? '' : s).slice(0, 40));
  let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if (m[6]) t = Date.parse(s) + 3 * 3600e3;
  const d = new Date(t), p = n => String(n).padStart(2, '0');
  if (!isFinite(t) || (!m[6] && (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || +m[4] > 23 || +m[5] > 59))) throw new Error('BAD_KICKOFF: ' + String(s).slice(0, 40));
  return { key: d.toISOString().slice(0, 16), time: p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()), date: DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] };
};

const fixtureRaw = fid => {
  const rows = fixtures.filter(r => r.fixture_id != null && String(r.fixture_id) === String(fid)).sort((x, y) => Number(y.id || 0) - Number(x.id || 0));
  if (!rows.length) return null;
  const raw = rows[0].raw_json;
  return typeof raw === 'string' ? safe(() => JSON.parse(raw || '{}')) || {} : (raw || {});
};

// A name at px: one line if it fits, else the best two-line split if both fit, else null.
const nameLines = (t, px) => {
  if (tw(FONTS.bcXB, px, t) <= NAME_MAX) return [t];
  const two = wrap2(FONTS.bcXB, px, t, NAME_MAX);
  return two.length === 2 && two.every(l => tw(FONTS.bcXB, px, l) <= NAME_MAX) ? two : null;
};
// Largest size (step 2, floor 24) at which both names of a row fit; at the floor, lines are cut with an ellipsis.
const rowNames = (home, away, base) => {
  for (let px = base; px >= 24; px -= 2) {
    const h = nameLines(home, px), a = nameLines(away, px);
    if (h && a) return { px, home: h, away: a };
  }
  const cut = t => wrap2(FONTS.bcXB, 24, t, NAME_MAX).slice(0, 2).map(l => ellip(FONTS.bcXB, 24, l, NAME_MAX));
  return { px: 24, home: cut(home), away: cut(away) };
};

const drawCrest = (cv, img, cx, cy, size, name) => {
  if (img) {
    const k = Math.min(size / img.w, size / img.h), nw = Math.max(1, Math.round(img.w * k)), nh = Math.max(1, Math.round(img.h * k));
    cv.drawImage(resizeRGBA(img, nw, nh), Math.round(cx - nw / 2), Math.round(cy - nh / 2));
    return;
  }
  const r = Math.round(size / 2);
  cv.ellFill([cx - r, cy - r, cx + r, cy + r], C.disc);
  cv.ellRing([cx - r, cy - r, cx + r, cy + r], 2, C.grey, 0.35);
  const t = initials(name);
  cv.text(FONTS.bcXB, fitSize(FONTS.bcXB, t, Math.round(size * 0.4), size * 0.72, 14), cx, cy, t, C.light, 0, 'c');
};
const drawLines = (cv, lines, px, x, cy, anchor) => {
  const lh = Math.round(px * 1.02), y0 = cy - (lines.length - 1) * lh / 2;
  lines.forEach((l, i) => cv.text(FONTS.bcXB, px, x, Math.round(y0 + i * lh), l, C.white, 0, anchor));
};

const renderStory = async q => {
  let rows = q.rows;
  if (typeof rows === 'string') rows = safe(() => JSON.parse(rows));
  if (!Array.isArray(rows) || !rows.length) throw new Error('NO_ROWS');
  if (rows.length > MAX_ROWS) throw new Error('TOO_MANY_ROWS');
  const list = rows.map((r, i) => ({ i, fixture_id: r.fixture_id, home: upper(r.home), away: upper(r.away), ko: kickoff(r.kickoff_ksa), raw: fixtureRaw(r.fixture_id) }))
    .sort((a, b) => a.ko.key.localeCompare(b.ko.key) || a.i - b.i);
  const groups = [...new Set(list.map(r => r.ko.date))];
  const raws = list.map(r => r.raw).filter(Boolean);
  const league = (raws[0] || {}).league || {};
  const rounds = [...new Set(raws.map(r => upper((r.league || {}).round)))];
  const title = upper(q.competition_name || league.name || '');
  const footerRight = rounds.length === 1 ? rounds[0] : '';
  for (const r of list) { const tm = (r.raw || {}).teams || {}; r.home_img = await crest((tm.home || {}).logo); r.away_img = await crest((tm.away || {}).logo); }
  const compImg = await crest(league.logo);

  const cv = new Canvas(W, H);
  cv.fill([rectC(0, 0, W, H)], C.bg);
  cv.fill([rectC(0, 0, W, 12)], C.green);
  // Header panel (WF-27: 30..1050 x 90..250, 8 px accent; crest in a 120 px box at 60,110; text from x 210)
  cv.fill([rectC(30, 90, 1050, 250)], C.panel);
  cv.fill([rectC(30, 90, 38, 250)], C.green);
  drawCrest(cv, compImg, 120, 170, 112, title || 'FIXTURES');
  const titlePx = fitSize(FONTS.bcBlack, title, 68, 810, 40);
  cv.text(FONTS.bcBlack, titlePx, 210, 146, ellip(FONTS.bcBlack, titlePx, title, 810), C.white);
  cv.text(FONTS.bcXB, 30, 212, 210, 'UPCOMING FIXTURES', C.green, 3);

  // Body: rows as tall as the space allows (cap 200), the block centred between header and footer.
  const rowH = Math.min(200, Math.floor((BODY_BOTTOM - BODY_TOP - groups.length * DATE_H) / list.length));
  const crestPx = Math.min(80, Math.round(rowH * 0.56));
  const namePx = Math.min(44, Math.round(rowH * 0.3));
  const timePx = Math.min(56, Math.round(rowH * 0.38));
  let y = BODY_TOP + Math.floor((BODY_BOTTOM - BODY_TOP - groups.length * DATE_H - list.length * rowH) / 2);
  let lastDate = null, k = 0;
  const model = [];
  for (const r of list) {
    if (r.ko.date !== lastDate) {
      lastDate = r.ko.date;
      const ty = y + DATE_H / 2 + 2;
      cv.fill([rectC(30, ty - 15, 38, ty + 15)], C.green);
      const w = cv.text(FONTS.bcXB, 30, 54, ty, r.ko.date, C.green, 2);
      cv.hline(Math.round(54 + w + 20), 1050, ty, 2, C.line);
      y += DATE_H;
    }
    const cy = y + Math.round((rowH - ROW_GAP) / 2);
    cv.fill([rectC(30, y, 1050, y + rowH - ROW_GAP)], k++ % 2 ? C.alt : C.panel);
    const n = rowNames(r.home, r.away, namePx);
    drawCrest(cv, r.home_img, HOME_CREST_R - crestPx / 2, cy, crestPx, r.home);
    drawCrest(cv, r.away_img, AWAY_CREST_L + crestPx / 2, cy, crestPx, r.away);
    drawLines(cv, n.home, n.px, HOME_CREST_R - crestPx - 18, cy, 'r');
    drawLines(cv, n.away, n.px, AWAY_CREST_L + crestPx + 18, cy, 'l');
    const ph = timePx + 44, tpx = fitSize(FONTS.bcBlack, r.ko.time, timePx, TIME_MAX, 24);
    cv.rrectFill([PILL[0], cy - ph / 2, PILL[1], cy + ph / 2], 14, C.bg);
    cv.rrectRing([PILL[0], cy - ph / 2, PILL[1], cy + ph / 2], 14, 2, C.green, 0.55);
    cv.text(FONTS.bcBlack, tpx, 540, Math.round(cy - 9), r.ko.time, C.white, 0, 'c');
    cv.text(FONTS.bcXB, 17, 540, Math.round(cy + timePx / 2 + 5), 'KSA', C.green, 3, 'c');
    model.push({ fixture_id: r.fixture_id, date: r.ko.date, time: r.ko.time, home_lines: n.home, away_lines: n.away, name_px: n.px });
    y += rowH;
  }
  // Footer (WF-27: y 1840, #8fa0b8 left, #27d7a4 right)
  cv.text(FONTS.bcXB, 24, 40, 1840, '@leaguesroundup  •  ALL TIMES KSA (UTC+3)', C.grey, 1);
  if (footerRight) cv.text(FONTS.bcXB, 24, 1040, 1840, ellip(FONTS.bcXB, 24, footerRight, 420, 1), C.green, 1, 'r');

  return { jpg: encodeJpeg(cv), model: { title, subtitle: 'UPCOMING FIXTURES', groups, rows: model, footer_right: footerRight } };
};

const out = [];
for (const q of $('Select Rows').all().map(i => i.json)) {
  if ((q.kind && q.kind !== 'upcoming_story') || String(q.content_type) !== 'UPCOMING' || String(q.format) !== 'STORY') continue;
  const base = { queue_row_id: q.queue_row_id, slide_no: 1 };
  try {
    const r = await renderStory(q);
    out.push({ json: { ...base, ok: true, template: 'upcoming_story', width: W, height: H, bytes: r.jpg.length, sha256: sha256(r.jpg), jpg_base64: r.jpg.toString('base64'), model: r.model } });
  } catch (e) {
    out.push({ json: { ...base, ok: false, error: errText(e) } });
  }
}
return out;
