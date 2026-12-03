// ===== V2-R1 glue: one 1080x1350 Night Pitch card per slide (node code = WF-17 render core + this glue) =====
// UPCOMING -> v4 (v4 error -> v3 upcoming). POSTPONED / CANCELLED -> v4 only, no v3 fallback (v3 has no status cell).
// RESULTS -> v3 result; the fixture must be FT/AET/PEN in 04_fixtures. Every slide gives one item, ok:true or ok:false.
// v4 context is assembled like WF-17 "Build v4 Context" from Read Standings / Read Team Codes / Read H2H Cache (no API calls).
const crypto = require('crypto');
const TRANSPARENT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const CREST_URL = /^https:\/\/media\.api-sports\.io\/football\/(teams|leagues)\/\d+\.png$/;
const STATUS_V4 = { ABD: 'CANC', AWD: 'CANC', WO: 'CANC', INT: 'SUSP' };
const NOT_PLAYED = ['PST', 'CANC', 'ABD', 'AWD', 'WO', 'INT', 'SUSP', 'TBD'];
const safe = f => { try { return f(); } catch (e) { return null; } };
const all = n => safe(() => $(n).all().map(i => i.json).filter(r => r && Object.keys(r).length)) || [];
const fixtures = all('Read Fixtures'), standings = all('Read Standings'), teamCodes = all('Read Team Codes'), h2hCache = all('Read H2H Cache');
const errText = e => String(e && e.message || e).slice(0, 300);

// Crests: allow-listed api-sports PNGs only; any failure -> V1's transparent 1x1 PNG (decodes to null = no crest drawn).
const crestCache = {};
const pngSize = buf => { try { if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; } catch (e) {} return null; };
const crest = async url => {
  url = String(url || '');
  if (!(url in crestCache)) crestCache[url] = (async () => {
    let buf = null;
    if (CREST_URL.test(url)) { try { buf = Buffer.from(await this.helpers.httpRequest({ method: 'GET', url, encoding: 'arraybuffer', json: false, timeout: 10000 })); } catch (e) { buf = null; } }
    const size = buf ? pngSize(buf) : null;
    if (!buf || !size || size.w > 400 || size.h > 400) buf = Buffer.from(TRANSPARENT, 'base64');
    return safeDecode(buf);
  })();
  return crestCache[url];
};

const v4Context = (row, slideIdx, slideTotal) => {
  const raw = typeof row.raw_json === 'string' ? safe(() => JSON.parse(row.raw_json || '{}')) || {} : (row.raw_json || {});
  const h = String(row.home_team_id || ''), a = String(row.away_team_id || ''), comp = String(row.competition_id || '');
  const ctx = {};
  try {
    const newest = (x, y) => Number(y.season_year || 0) - Number(x.season_year || 0) || String(y.last_synced_at || '').localeCompare(String(x.last_synced_at || ''));
    const pick = tid => {
      const rs = standings.filter(r => String(r.team_id) === tid); if (!rs.length) return null;
      const same = rs.filter(r => String(r.competition_id) === comp).sort(newest);
      const anyForm = rs.filter(r => /[WDL]/.test(String(r.form || ''))).sort(newest);
      const s = same[0] || null, f = (s && /[WDL]/.test(String(s.form || ''))) ? s : anyForm[0] || null;
      return { form: f ? String(f.form) : '', rank: s && Number(s.rank_position) ? { rank: Number(s.rank_position), pts: Number(s.points) || 0 } : null };
    };
    const ph = pick(h), pa = pick(a);
    if (ph) { ctx.form_home = ph.form; if (ph.rank) ctx.rank_home = ph.rank; }
    if (pa) { ctx.form_away = pa.form; if (pa.rank) ctx.rank_away = pa.rank; }
  } catch (e) {}
  let teamCity = '';
  try {
    const th = teamCodes.find(r => String(r.team_id) === h), ta = teamCodes.find(r => String(r.team_id) === a);
    if (th && th.team_code) ctx.home_code = String(th.team_code);
    if (ta && ta.team_code) ctx.away_code = String(ta.team_code);
    if (th && th.venue_city && th.venue_name && String(th.venue_name).trim().toLowerCase() === String(row.venue_name || '').trim().toLowerCase()) teamCity = String(th.venue_city);
  } catch (e) {}
  try {
    const c = h2hCache.filter(r => String(r.fixture_id) === String(row.fixture_id) && String(r.home_team_id) === h && String(r.away_team_id) === a && Number(r.h2h_n) >= 0)
      .sort((x, y) => String(y.fetched_at || '').localeCompare(String(x.fetched_at || '')));
    if (c[0]) ctx.h2h = { n: Number(c[0].h2h_n), hw: Number(c[0].h2h_home_wins) || 0, d: Number(c[0].h2h_draws) || 0, aw: Number(c[0].h2h_away_wins) || 0 };
  } catch (e) {}
  const city = String(((raw.fixture || {}).venue || {}).city || '').trim() || teamCity;
  if (city) ctx.venue_city = city;
  if (slideTotal > 1) ctx.slide = { i: slideIdx, total: slideTotal };
  return ctx;
};

// POSTPONED/CANCELLED only: the fixture must still be in a "not played" status (else STATUS_CHANGED).
// v4 status cell maps only NS/TBD/PST/CANC/SUSP: map the other "not played" codes on a copy of the row.
const withV4Status = row => {
  const raw = typeof row.raw_json === 'string' ? JSON.parse(row.raw_json || '{}') : (row.raw_json || {});
  const fx = raw.fixture || {}, st = fx.status || {};
  const code = String(st.short || row.match_status || '');
  if (!NOT_PLAYED.includes(code)) throw new Error('STATUS_CHANGED: fixture ' + row.fixture_id + ' is ' + (code || 'empty') + ', not postponed/cancelled');
  const mapped = STATUS_V4[code];
  if (!mapped) return row;
  return { ...row, match_status: mapped, raw_json: { ...raw, fixture: { ...fx, status: { ...st, short: mapped } } } };
};

const encode = cv => {
  let q = 92, jpg = encodeJPEG(cv.px, 1080, 1350, q);
  while (jpg.length > 450000 && q > 70) { q -= 8; jpg = encodeJPEG(cv.px, 1080, 1350, q); }
  if (jpg.length > 500000) throw new Error('JPEG too large ' + jpg.length);
  return Buffer.from(jpg);
};

const renderSlide = async (q, slide, idx, total) => {
  const ct = String(q.content_type || '');
  const kind = { UPCOMING: 'upcoming', POSTPONED: 'v4only', CANCELLED: 'v4only', RESULTS: 'result' }[ct];
  if (!kind) throw new Error('content_type ' + ct + ' has no card renderer');
  const fid = String(slide && slide.fixture_id || '');
  const rows = fixtures.filter(r => r.fixture_id != null && String(r.fixture_id) === fid).sort((x, y) => Number(y.id || 0) - Number(x.id || 0));
  if (!fid || !rows.length) throw new Error('fixture row ' + fid + ' not found');
  const row = rows[0];
  if (kind === 'result' && !['FT', 'AET', 'PEN'].includes(String(row.match_status))) throw new Error('fixture ' + fid + ' not finished (' + row.match_status + ')');
  const raw = typeof row.raw_json === 'string' ? safe(() => JSON.parse(row.raw_json || '{}')) || {} : (row.raw_json || {});
  const tm = raw.teams || {};
  const imgs = { home: await crest((tm.home || {}).logo), away: await crest((tm.away || {}).logo), comp: await crest((raw.league || {}).logo) };
  if (kind !== 'result') {
    try {
      const m = buildModelV4(kind === 'v4only' ? withV4Status(row) : row, v4Context(row, idx, total));
      const jpg = encode(renderCardV4(m, FONTS, imgs));
      return { template: 'v4', jpg, model: { fixture_id: m.fixture_id, home: m.home, away: m.away, home_abbr: m.home_abbr, away_abbr: m.away_abbr, form_home: m.form_home.join(''), form_away: m.form_away.join(''), h2h: m.h2h, status: m.cells[5].v } };
    } catch (e4) {
      if (kind === 'v4only') throw e4;
    }
  }
  const mode = kind === 'result' ? 'result' : 'upcoming';
  const m = buildModel(row, mode);
  const jpg = encode(renderCard(m, FONTS, imgs));
  return { template: 'v3', jpg, model: { fixture_id: m.fixture_id, home: m.home, away: m.away, mode, score: mode === 'result' ? m.home_goals + '-' + m.away_goals : null } };
};

const out = [];
for (const q of $('Select Rows').all().map(i => i.json)) {
  let slides = q.slides;
  if (typeof slides === 'string') slides = safe(() => JSON.parse(slides));
  if (!Array.isArray(slides) || !slides.length) { out.push({ json: { queue_row_id: q.queue_row_id, slide_no: 1, ok: false, error: 'NO_SLIDES' } }); continue; }
  for (let i = 0; i < slides.length; i++) {
    const base = { queue_row_id: q.queue_row_id, slide_no: i + 1 };
    try {
      const r = await renderSlide(q, slides[i], i + 1, slides.length);
      out.push({ json: { ...base, ok: true, template: r.template, width: 1080, height: 1350, bytes: r.jpg.length, sha256: crypto.createHash('sha256').update(r.jpg).digest('hex'), jpg_base64: r.jpg.toString('base64'), model: r.model } });
    } catch (e) {
      out.push({ json: { ...base, ok: false, error: errText(e) } });
    }
  }
}
return out;
