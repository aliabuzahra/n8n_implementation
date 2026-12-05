// ===== V2-R1 "Prepare Story Rows": STANDINGS / STORY queue rows -> the items WF-27's render chain reads =====
// Only Select Rows items with content_type STANDINGS and format STORY (and kind standings_story when kind is set).
// Replaces WF-27's "Verify Fresh Table" for V2. Its RENDER items go through the copied WF-27 nodes
// (Story Rows Ready? -> Fetch Story Crests -> Resize Crests -> Group Crests Per League -> Render Standings Story ->
// Encode Story JPEG -> Emit Story Slide); its failure items are slide items ({action: 'FAIL', queue_row_id, slide_no: 1,
// ok: false, error}; action is a string so the gate's strict check never sees undefined) and leave by the gate's false
// output, bypassing the render chain.
// Numbers (rank, P, W, D, L, GD, points) come only from the V2 payload. 08_standings ("Read Standings") is joined on
// competition_id + season_year + team name (trimmed, case-insensitive; the payload group's row first) only for the
// cosmetic team_id (crest) and description (zone colour); a team not found gets no crest and no zone colour.
// Row metrics, zone colours, name trimming, title/subtitle/footer text follow WF-27's Verify Fresh Table, except:
// 4-36 rows (V2-03 makes one story per group), subtitle = COUNTRY map or the competition name, and the group is shown
// in the footer when it is not the competition name.
const COUNTRY = { 39: 'ENGLAND', 40: 'ENGLAND', 140: 'SPAIN', 135: 'ITALY', 78: 'GERMANY', 61: 'FRANCE', 307: 'SAUDI ARABIA', 2: 'EUROPE' };
const MIN_ROWS = 4, MAX_ROWS = 36;
const key = s => String(s == null ? '' : s).trim().toLowerCase();
const parse = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (e) { return undefined; } };

// No try/catch: a missing or misnamed Read Standings node must fail the run, not render every story without crests.
const standings = $('Read Standings').all().map(i => i.json).filter(r => r && r.team_name != null);
// "competition|season|team" -> 08 rows for that key
const byTeam = new Map();
for (const s of standings) {
  const k = key(s.competition_id) + '|' + key(s.season_year) + '|' + key(s.team_name);
  if (!byTeam.has(k)) byTeam.set(k, []);
  byTeam.get(k).push(s);
}

// WF-27 zone colour rule (Verify Fresh Table), unchanged.
const zone = description => {
  const d = String(description || '').toLowerCase();
  if (/relegation/.test(d) && !/play-?off/.test(d)) return '#ff5a6a';
  if (/relegation/.test(d)) return '#ffb547';
  if (/champions league|promotion|round of 16|1\/8/.test(d) && !/play-?off|qualification|qualif/.test(d)) return '#27d7a4';
  if (/play-?off|europa|conference|qualif/.test(d)) return '#ffb547';
  if (/champions/.test(d)) return '#27d7a4';
  return '#2a3a52';
};
const trim = (s, k) => { s = String(s || ''); return s.length > k ? s.slice(0, k - 1) + '.' : s; };
const NUM = [['rank', 'rank'], ['played', 'played'], ['won', 'won'], ['drawn', 'drawn'], ['lost', 'lost'], ['gd', 'gd'], ['points', 'points']];
const fail = msg => { throw new Error(msg); };

const prepare = q => {
  const payload = parse(q.payload_json) || {};
  const field = name => (q[name] !== undefined ? q[name] : payload[name]);
  const rawRows = parse(field('rows'));
  const rows = Array.isArray(rawRows) ? rawRows : [];
  const n = rows.length;
  if (n < MIN_ROWS || n > MAX_ROWS) fail(`ROW_COUNT: ${n} (allowed ${MIN_ROWS}-${MAX_ROWS})`);
  const cid = Number(field('competition_id'));
  if (field('competition_id') == null || field('competition_id') === '' || !Number.isInteger(cid)) fail('BAD_PAYLOAD: competition_id');
  const season = Number(field('season_year'));
  if (field('season_year') == null || field('season_year') === '' || !Number.isInteger(season)) fail('BAD_PAYLOAD: season_year');
  const group = String(field('group') || '').trim();
  const name = String(q.competition_name || '').trim() || String(payload.title || '').replace(/\s*STANDINGS\s*$/i, '').trim() || group;
  if (!name) fail('BAD_PAYLOAD: competition name');

  rows.forEach((r, i) => {
    if (!r || typeof r !== 'object') fail(`BAD_ROW: ${i + 1}`);
    for (const [f] of NUM) if (r[f] == null || r[f] === '' || !Number.isFinite(Number(r[f]))) fail(`BAD_ROW: ${i + 1} ${f}`);
    if (!String(r.team || '').trim()) fail(`BAD_ROW: ${i + 1} team`);
  });

  const top = 340, bottom = 1770;
  const rowH = Math.min(78, Math.floor((bottom - top) / n));
  const crest = Math.max(28, Math.round(rowH * 0.62));
  const font = Math.max(18, Math.min(30, Math.round(rowH * 0.40)));
  const slots = rows.map((r, i) => {
    const found = byTeam.get(key(cid) + '|' + key(season) + '|' + key(r.team)) || [];
    const s = found.find(x => key(x.group_name) === key(group)) || found[0];
    const tid = s && s.team_id != null && String(s.team_id).trim() !== '' && Number.isFinite(Number(s.team_id)) ? Number(s.team_id) : '';
    const gd = Number(r.gd);
    return {
      i, rank: String(Number(r.rank)), team_id: tid, name: trim(String(r.team).trim(), n > 24 ? 24 : 26),
      p: String(Number(r.played)), w: String(Number(r.won)), d: String(Number(r.drawn)), l: String(Number(r.lost)),
      gd: (gd > 0 ? '+' : '') + String(gd), pts: String(Number(r.points)),
      zone: zone(s ? s.description : ''), bg: i % 2 ? '#0f1d31' : '#13243b', top: top + i * rowH,
    };
  });

  const seasonLabel = `${season}/${String((season + 1) % 100).padStart(2, '0')}`;
  const round = String(field('round') || '').trim();
  const md = round.match(/(\d+)\s*$/);
  const roundText = md ? `AFTER MATCHDAY ${Number(md[1])}` : (round.toUpperCase() || ' ');
  const groupText = group && key(group) !== key(name) ? trim(group, 24).toUpperCase() + '  •  ' : '';
  const blob_key = `V2R1_STORY_${q.queue_row_id}`;
  return {
    action: 'RENDER', queue_row_id: q.queue_row_id, tracker_row_id: null, competition_id: cid, competition_name_en: name, season,
    standings_hash: null, previous_hash: null, media_id: null, blob_key, image_url: null, team_count: n,
    title: name.toUpperCase(), subtitle: `${COUNTRY[cid] || name.toUpperCase()}  •  ${seasonLabel} STANDINGS`,
    footer_left: '@leaguesroundup  •  OFFICIAL STANDINGS', footer_right: groupText + roundText,
    row_h: rowH, crest_px: crest, font_px: font, slots,
  };
};

const out = [];
for (const q of $('Select Rows').all().map(i => i.json)) {
  if ((q.kind && q.kind !== 'standings_story') || String(q.content_type) !== 'STANDINGS' || String(q.format) !== 'STORY') continue;
  try {
    out.push({ json: prepare(q) });
  } catch (e) {
    out.push({ json: { action: 'FAIL', queue_row_id: q.queue_row_id, slide_no: 1, ok: false, error: String(e && e.message || e).slice(0, 300) } });
  }
}
return out;
