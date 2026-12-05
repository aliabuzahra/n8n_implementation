// V2-06 Yesterday Reels planner (SHADOW). Built from WF-36 (Yesterday Reels MVP), generalised:
// - every enabled competition, no hard-coded clubs: "big" comes from the competition priority in 02_competition_seasons,
//   an upset from the league table (winner ranked >= UPSET_GAP places below the loser in 08_standings);
// - a match is used only when its goal events add up to the final score (otherwise quarantined, as in WF-36);
// - plans two 9:16 reels per Riyadh day as DRAFT, dry_run rows in V2_publish_queue: TOP_RESULTS (up to 5 matches)
//   and BIGGEST_SHOCK (1 match). The render spec (Shotstack-style edit) rides in payload_json for the V2 renderer.
// Never calls a platform or a renderer. Counts toward the shared V1 + V2 daily cap.
const S = Object.fromEntries($('Read V2 Settings').all().map(i => [i.json.setting_key, i.json.setting_value]));
const mode = String(S.mode || 'SHADOW');
const CAP = Number(S.ig_daily_cap || 50);
const TOP_N = Number(S.reels_top_results || 5), MIN_MATCHES = Number(S.reels_min_matches || 3), UPSET_GAP = Number(S.reels_upset_rank_gap || 8);
const w = $('Prepare Window').first().json, day = w.day;
const now = Date.now(), OFF = 3 * 3600000, iso = new Date(now).toISOString();
const ksa = ms => new Date(ms + OFF).toISOString();
const runId = 'V2-06_' + ksa(now).slice(0, 19).replace(/[^0-9]/g, '') + '_' + $execution.id;
const rows = n => $(n).all().map(i => i.json).filter(r => r && Object.keys(r).length);

const seasons = rows('Read Enabled Seasons').filter(s => String(s.is_enabled) === 'true');
const enabled = new Map(seasons.map(s => [String(s.competition_id), s]));
const prio = cid => Number((enabled.get(String(cid)) || {}).priority ?? 99);
const compName = cid => (enabled.get(String(cid)) || {}).competition_name || ('Competition ' + cid);
const fixtures = rows('Read Fixtures Window').filter(f => enabled.has(String(f.competition_id))
  && ['FT', 'AET', 'PEN'].includes(String(f.match_status || '').toUpperCase())
  && f.home_goals !== null && f.away_goals !== null && Number.isFinite(Number(f.home_goals)) && Number.isFinite(Number(f.away_goals))
  && ksa(Date.parse(f.kickoff_at)).slice(0, 10) === day);
const ids = new Set(fixtures.map(f => String(f.fixture_id)));
const events = rows('Read Match Events').filter(e => ids.has(String(e.fixture_id)) && e.is_current !== false);
const stats = rows('Read Match Statistics').filter(s => ids.has(String(s.fixture_id)));
const table = new Map(rows('Read Standings').map(r => [String(r.competition_id) + '|' + String(r.team_id), Number(r.rank_position)]));

const results = [];
for (const f of fixtures) {
  const unique = new Map();
  for (const e of events.filter(e => String(e.fixture_id) === String(f.fixture_id))) {
    const k = [e.match_minute, e.added_time_minutes || 0, e.event_type, e.event_detail, e.team_id, e.player_id].join('|');
    if (!unique.has(k)) unique.set(k, e);
  }
  const goals = [...unique.values()].filter(e => String(e.event_type).toLowerCase() === 'goal' && !/cancelled|disallowed|missed penalty|penalty missed|penalty saved|no goal/i.test(String(e.event_detail || '')));
  const hg = Number(f.home_goals), ag = Number(f.away_goals);
  const home = goals.filter(e => String(e.team_id) === String(f.home_team_id) || String(e.team_name) === String(f.home_team_name)).length;
  const reconciled = home === hg && goals.length - home === ag;
  const st = (team, type) => (stats.find(s => String(s.team_id) === String(team) && s.statistic_type === type) || {}).statistic_value ?? null;
  const margin = Math.abs(hg - ag), total = hg + ag, late = goals.some(e => Number(e.match_minute) >= 80);
  const rh = table.get(String(f.competition_id) + '|' + String(f.home_team_id)), ra = table.get(String(f.competition_id) + '|' + String(f.away_team_id));
  const winnerRank = hg > ag ? rh : ag > hg ? ra : null, loserRank = hg > ag ? ra : ag > hg ? rh : null;
  const upset = Number.isFinite(winnerRank) && Number.isFinite(loserRank) && winnerRank - loserRank >= UPSET_GAP;
  const big = Math.max(8, 32 - 3 * Math.min(prio(f.competition_id), 8));
  const importance = Math.min(100, big + Math.min(total, 10) * 3 + Math.min(margin, 8) * 4 + (late ? 8 : 0) + (upset ? 10 : 0));
  const shockScore = (upset ? 60 + Math.min(winnerRank - loserRank, 15) * 2 : 0) + Math.min(margin, 9) * 5 + Math.min(total, 10) * 2 + (late ? 3 : 0);
  results.push({
    fixture_id: Number(f.fixture_id), competition_id: Number(f.competition_id), competition: compName(f.competition_id),
    home: f.home_team_name, away: f.away_team_name, home_goals: hg, away_goals: ag, reconciled,
    warning: reconciled ? null : 'GOAL_EVENTS_SCORE_MISMATCH_REQUIRES_SOURCE_REVIEW',
    goals: reconciled ? goals.sort((a, b) => Number(a.match_minute) - Number(b.match_minute)).map(e => ({ minute: e.match_minute, team: e.team_name, player: e.player_name })) : [],
    stats: { home_shots: st(f.home_team_id, 'Total Shots'), away_shots: st(f.away_team_id, 'Total Shots'), home_xg: st(f.home_team_id, 'expected_goals'), away_xg: st(f.away_team_id, 'expected_goals') },
    importance, shockScore, upset, ranks: { home: rh ?? null, away: ra ?? null },
    category: upset ? 'UPSET' : margin >= 5 ? 'SCORELINE_SHOCK' : total >= 5 ? 'GOAL_FEST' : 'NOTABLE_RESULT',
  });
}
const safe = results.filter(r => r.reconciled);
const top = safe.slice().sort((a, b) => b.importance - a.importance || a.fixture_id - b.fixture_id).slice(0, TOP_N);
const shock = safe.slice().filter(r => r.category !== 'NOTABLE_RESULT').sort((a, b) => b.shockScore - a.shockScore || b.importance - a.importance || a.fixture_id - b.fixture_id)[0];
const line = r => `${r.home} ${r.home_goals}–${r.away_goals} ${r.away}`;
const reels = [];
if (top.length >= MIN_MATCHES) reels.push({ type: 'TOP_RESULTS', fixtures: top, scenes: [{ text: 'YESTERDAY IN FOOTBALL', seconds: 2 }, ...top.map((r, i) => ({ text: line(r), sub: `${r.competition} · ${String(i + 1).padStart(2, '0')} / ${String(top.length).padStart(2, '0')}`, fixture_id: r.fixture_id, seconds: 4 })), { text: 'Follow @leaguesroundup', seconds: 3 }], caption: `Yesterday in football (${day}): ${top.map(line).join(' · ')}` });
if (shock) reels.push({ type: 'BIGGEST_SHOCK', fixtures: [shock], scenes: [{ text: shock.upset ? 'GIANTS STUNNED!' : shock.category === 'GOAL_FEST' ? 'WHAT A GAME!' : 'UNBELIEVABLE SCORELINE!', seconds: 3 }, { text: line(shock), sub: shock.competition, fixture_id: shock.fixture_id, seconds: 6 }, { text: shock.goals.length ? `Key goal: ${shock.goals.at(-1).player} ${shock.goals.at(-1).minute}′` : 'FULL TIME', seconds: 5 }, { text: 'Which result shocked you most? @leaguesroundup', seconds: 4 }], caption: `Biggest shock of ${day}: ${line(shock)} (${shock.competition})` });

// Cap and duplicates: same rules as V2-02 (V1 publications + V2 rows in the last 24h; publish_key is the identity).
const v1Used = rows('Read V1 Publications 24h').filter(p => p.publication_status === 'PUBLISHED' && now - Date.parse(p.published_at || p.created_at || 0) <= 86400000).length;
const existing = rows('Read Existing V2 Items').filter(r => r.publish_key);
const existingKeys = new Set(existing.map(r => r.publish_key));
const v2Used = existing.filter(r => r.platform === 'INSTAGRAM' && r.status !== 'FAILED' && String(r.is_test) !== 'true' && String(r.counts_toward_cap) !== 'false' && now - Date.parse(r.created_at || r.createdAt || 0) <= 86400000).length;
let capLeft = Math.max(0, CAP - v1Used - v2Used);
const items = [], skipped = [];
for (const r of reels) {
  const key = `reels:all:${day}:${r.type.toLowerCase()}`;
  if (existingKeys.has(key)) { skipped.push({ publish_key: key, reason: 'ALREADY_PLANNED' }); continue; }
  if (capLeft < 1) { skipped.push({ publish_key: key, reason: 'DAILY_CAP' }); continue; }
  capLeft--;
  const ids = r.fixtures.map(x => x.fixture_id);
  items.push({
    publish_key: key, unique_key: 'instagram|' + key, content_type: 'REEL_' + r.type, platform: 'INSTAGRAM', format: 'REEL_9x16',
    league_id: r.fixtures.length === 1 ? String(r.fixtures[0].competition_id) : 'all', competition_name: r.fixtures.length === 1 ? r.fixtures[0].competition : 'All competitions',
    slot_date_riyadh: day, slot_key: 'REELS_' + r.type, part_no: 1, part_total: 1, fixture_ids: JSON.stringify(ids), item_count: ids.length,
    payload_json: JSON.stringify({ size: '1080x1920', duration_s: r.scenes.reduce((a, s) => a + s.seconds, 0), scenes: r.scenes, matches: r.fixtures, safe_area: { top_px: 250, bottom_px: 400 }, renderer: 'V2-R1 (planned)', source: 'V2-06' }),
    caption: r.caption.slice(0, 2000), status: 'DRAFT', status_reason: 'PLANNED_SHADOW', mode, dry_run: true, is_test: $execution.mode !== 'production', counts_toward_cap: true,
    priority: 5, revision: 1, attempt_count: 0, max_attempts: 3, scheduled_at: day + 'T' + (r.type === 'TOP_RESULTS' ? '10:00' : '13:00') + ':00+03:00', plan_run_id: runId, created_at: iso, updated_at: iso,
  });
}
const quarantined = results.filter(r => !r.reconciled).map(r => ({ fixture_id: r.fixture_id, warning: r.warning }));
const summary = { run_id: runId, mode, day, finished_fixtures: fixtures.length, usable: safe.length, quarantined, top: top.map(r => r.fixture_id), shock: shock ? shock.fixture_id : null, skipped, cap: { cap: CAP, v1_used_24h: v1Used, v2_used_24h: v2Used, left_after_plan: capLeft }, publish_calls: 0, render_calls: 0 };
return [{ json: { run: { run_id: runId, workflow: 'V2-06 Yesterday Reels Planner', mode, started_at: iso, finished_at: new Date().toISOString(), planned_count: items.length, skipped_count: skipped.length + quarantined.length, cap_remaining: capLeft, summary_json: JSON.stringify(summary) }, items } }];
