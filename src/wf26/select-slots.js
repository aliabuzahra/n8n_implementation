const rows = name => {
  try { return $(name).all().map(i => i.json).filter(r => r && r.id != null); } catch { return []; }
};
const obj = v => {
  try { return typeof v === "string" ? JSON.parse(v || "{}") : (v ?? {}); } catch { return {}; }
};
const now = Date.now();
const hourBucket = new Date(now).toISOString().slice(0, 13).replace(/[^0-9]/g, "");

const PRIORITY = {
  "39": 1, "307": 2, "2": 3, "140": 4, "135": 5, "78": 6, "61": 7,
  "3": 8, "848": 9, "531": 10, "45": 11, "143": 12, "137": 13, "81": 14, "1": 0,
  "66": 15, "48": 12, "40": 17
};
const COMP_NAME_EN = {
  "39": "Premier League", "307": "Roshn Saudi League", "2": "UEFA Champions League",
  "140": "La Liga", "135": "Serie A", "78": "Bundesliga", "61": "Ligue 1",
  "3": "UEFA Europa League", "848": "UEFA Conference League", "531": "UEFA Super Cup",
  "45": "FA Cup", "143": "Copa del Rey", "137": "Coppa Italia", "81": "DFB Pokal",
  "66": "Coupe de France", "48": "EFL Cup", "40": "EFL Championship",
  "5": "UEFA Nations League", "36": "AFCON Qualifiers", "536": "CONCACAF Nations League", "10": "International Friendlies"
};
const compRank = cid => PRIORITY[String(cid)] ?? 99;
const compNameEn = cid => COMP_NAME_EN[String(cid)] || "European Football";

function extractMatchMeta(fixture, draft) {
  const raw = obj(fixture.raw_json);
  const fx = raw.fixture || {};
  const v = fx.venue || {};
  const lg = raw.league || {};
  const cap = String(draft.caption || "");
  const koMatch = cap.match(/Kickoff:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/i);
  const kDate = new Date(fixture.kickoff_at);
  const ksaDate = Number.isFinite(kDate.getTime()) ? new Date(kDate.getTime() + 3 * 3600000) : null;
  const match_date = (koMatch ? koMatch[1] : null) || (ksaDate ? ksaDate.toISOString().slice(0, 10) : "2026-10-28");
  const kickoff_ksa = (koMatch ? koMatch[2] : null) || (ksaDate ? ksaDate.toISOString().slice(11, 16) : "22:45");
  const kickoff_utc = Number.isFinite(kDate.getTime()) ? kDate.toISOString().slice(11, 16) : "19:45";
  const competition_id = Number(fixture.competition_id);
  const competition_name = compNameEn(competition_id);
  const round_name = fixture.round_name || lg.round || "Official Round";
  const venue_name = fixture.venue_name || v.name || "Official Stadium";
  const venue_city = fixture.venue_city || v.city || "Host City";
  const referee_name = String(fx.referee || "").split(",")[0].trim() || "Official Appointed";
  const home_team_id = Number(fixture.home_team_id);
  const away_team_id = Number(fixture.away_team_id);
  return {
    competition_id,
    competition_name,
    round_name,
    match_date,
    kickoff_ksa,
    kickoff_utc,
    venue_name,
    venue_city,
    referee_name,
    home_team_id,
    away_team_id,
    home_logo_url: home_team_id ? `https://media.api-sports.io/football/teams/${home_team_id}.png` : "",
    away_logo_url: away_team_id ? `https://media.api-sports.io/football/teams/${away_team_id}.png` : "",
    competition_logo_url: competition_id ? `https://media.api-sports.io/football/leagues/${competition_id}.png` : ""
  };
}

// Editorial exclusion: EFL Championship (league 40) is disabled; EFL Cup (48) remains enabled.
const fixtures = rows("Read Stored Fixtures").filter(f => Number(f.competition_id) !== 40);
const drafts = rows("Read AI Content Drafts").filter(d =>
  Number(d.competition_id ?? -1) !== 40 &&
  d.platform === "INSTAGRAM" &&
  d.language === "en" &&
  d.media_type === "IMAGE" &&
  d.generation_status === "COMPLETED" &&
  d.review_status !== "REJECTED"
);
const queueRows = rows("Read Existing Queue");
const pubRows = rows("Read Existing Publications");

// 2026-11-07: a slide counts as published only if it is really live — its own row is PUBLISHING/PUBLISHED,
// or its container is a child of a published carousel. A container that was created but never published
// (run ran out of time) is resumable, not "published".
const qObj = v => { try { return typeof v === "string" ? JSON.parse(v || "{}") : (v ?? {}); } catch { return {}; } };
const liveChildContainers = new Set();
const leadsWithoutChildren = [];
for (const q of queueRows) {
  if (!["PUBLISHING", "PUBLISHED"].includes(q.queue_status)) continue;
  const lp = qObj(q.details_json).live_publish || {};
  const kids = String(lp.children || "").split(",").map(x => x.trim()).filter(Boolean);
  if (kids.length) kids.forEach(k => liveChildContainers.add(k));
  else if (lp.media_type === "CAROUSEL_ALBUM" || qObj(q.details_json).live_container?.is_carousel_item) leadsWithoutChildren.push(String(q.queue_id));
}
// Older carousels recorded no children list: fall back to the publication's fixture list for that queue suffix.
const legacyCarouselQueueIds = new Set();
for (const p of pubRows) {
  if (p.publication_status !== "PUBLISHED" || !leadsWithoutChildren.includes(String(p.queue_id))) continue;
  const m = String(p.queue_id).match(/^(QUEUE_.+_)(\d+)(_[A-Z0-9]+)$/);
  if (!m) continue;
  for (const f of (qObj(p.raw_json).fixture_ids || [])) legacyCarouselQueueIds.add(m[1] + f + m[3]);
}
const alreadyPublishedDraftKeys = new Set([
  ...queueRows.filter(q => ["PUBLISHING", "PUBLISHED"].includes(q.queue_status)
    || (String(q.provider_container_id ?? "").trim() !== "" && liveChildContainers.has(String(q.provider_container_id).trim()))
    || legacyCarouselQueueIds.has(String(q.queue_id))).map(q => String(q.draft_key)),
  ...pubRows.filter(p => p.publication_status === "PUBLISHED").map(p => String(p.draft_key))
]);

const fixtureById = new Map(fixtures.map(f => [Number(f.fixture_id), f]));


const draftsByFixture = new Map();
for (const d of drafts) {
  const fid = Number(d.fixture_id);
  if (!draftsByFixture.has(fid)) draftsByFixture.set(fid, []);
  draftsByFixture.get(fid).push(d);
}
// fixture-level "already published" per content type.
// 2026-11-28 (T13): a pre-match post is identified by fixture + the kickoff it announced. The kickoff is read from
// IMMUTABLE evidence: the content_snapshot WF-22 stored on the queue row when the post was queued. The current draft
// caption is mutable (WF-13 rewrites it after a reschedule) and is only a last resort for rows without a snapshot.
// An old revision being published never blocks the current revision; the current revision being published does.
const publishedFixtureType = new Set();
const draftByKey = new Map(rows("Read AI Content Drafts").map(d => [String(d.draft_key), d]));
const queueById = new Map(queueRows.map(q => [String(q.queue_id), q]));
const tokenFromCaption = c => { const m = String(c || "").match(/Kickoff:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/i); const t = m ? Date.parse(m[1] + "T" + m[2] + ":00+03:00") : NaN; return Number.isFinite(t) ? new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") : null; };
const kickoffToken = d => {
 const v = String(d?.draft_key || "").match(/CLASS_PRE_MATCH_\d+_(\d{8}T\d{6}Z)/);
 return v ? v[1] : tokenFromCaption(d?.caption);
};
const snapshotToken = q => { const s = obj(obj(q?.details_json).content_snapshot); return tokenFromCaption(s.caption); };
const markPublished = (draftKey, q) => {
 const m = String(draftKey || "").match(/CLASS_(PRE_MATCH|FULLTIME)_(\d+)/);
 if (!m) return;
 if (m[1] === "FULLTIME") { publishedFixtureType.add(Number(m[2]) + "|FULLTIME_ANALYSIS"); return; }
 const legacy = String(draftKey).match(/CLASS_PRE_MATCH_\d+_(\d{8}T\d{6}Z)/);
 const token = (legacy && legacy[1]) || snapshotToken(q) || kickoffToken(draftByKey.get(String(draftKey)) || {});
 publishedFixtureType.add(Number(m[2]) + "|PRE_MATCH_ANALYSIS|" + (token || "UNKNOWN"));
};
for (const q of queueRows) {
 const live = ["PUBLISHING", "PUBLISHED"].includes(q.queue_status)
  || (String(q.provider_container_id ?? "").trim() !== "" && liveChildContainers.has(String(q.provider_container_id).trim()))
  || legacyCarouselQueueIds.has(String(q.queue_id));
 if (live) markPublished(q.draft_key, q);
}
for (const p of pubRows) if (p.publication_status === "PUBLISHED") markPublished(p.draft_key, queueById.get(String(p.queue_id)));
const keyToFixtureType = (k, d) => {
 const m = String(k || "").match(/CLASS_(PRE_MATCH|FULLTIME)_(\d+)/);
 if (!m) return null;
 if (m[1] === "FULLTIME") return Number(m[2]) + "|FULLTIME_ANALYSIS";
 return Number(m[2]) + "|PRE_MATCH_ANALYSIS|" + (kickoffToken(d || draftByKey.get(String(k)) || { draft_key: k }) || "UNKNOWN");
};
// Pre-match: revision-aware (fixture + announced kickoff). Other types keep the draft_key check.
const isPublished = d => {
 if (d.content_type === "PRE_MATCH_ANALYSIS") return publishedFixtureType.has(keyToFixtureType(d.draft_key, d)) || publishedFixtureType.has(Number(d.fixture_id) + "|PRE_MATCH_ANALYSIS|UNKNOWN");
 return alreadyPublishedDraftKeys.has(String(d.draft_key)) || publishedFixtureType.has(keyToFixtureType(d.draft_key, d));
};

// Daily per-competition preview: target 4h before first kickoff; permit later readiness.
// All scheduled fixtures on the same Saudi calendar date belong to one preview.
const ksaDay = ms => new Date(ms + 3 * 3600000).toISOString().slice(0,10);
const todayKsa = ksaDay(now);
const dayFixtures = fixtures.filter(f => {
  const st = String(f.match_status ?? "").toUpperCase();
  const k = Date.parse(f.kickoff_at);
  return ["", "NS", "TBD", "TIMED"].includes(st) && Number.isFinite(k) && ksaDay(k) === todayKsa && k > now;
});
const byCompetition = new Map();
for (const f of dayFixtures) {
  const cid = Number(f.competition_id);
  if (!byCompetition.has(cid)) byCompetition.set(cid, []);
  byCompetition.get(cid).push(f);
}
const upcomingCandidates = [];
const missingPrematchDrafts = [];
for (const [cid, group] of byCompetition) {
  const firstKickoff = Math.min(...group.map(f => Date.parse(f.kickoff_at)));
  const leadMinutes = (firstKickoff - now) / 60000;
  // Never publish too early; if drafts become ready late, allow until first kickoff.
  if (leadMinutes > 240 || leadMinutes <= 0) continue;
  const chosen = [];
  let incomplete = false;
  let alreadyOut = 0;
  for (const f of group) {
    const fid = Number(f.fixture_id);
    const pre = (draftsByFixture.get(fid) || []).filter(d => d.content_type === "PRE_MATCH_ANALYSIS" && kickoffToken(d) === new Date(Date.parse(f.kickoff_at)).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z")).sort((a,b) => Number(b.id)-Number(a.id));
    // 2026-11-07: skip only fixtures already live; the rest of the competition still gets its preview.
    if (pre.some(isPublished)) { alreadyOut++; continue; }
    if (!pre[0]) {
      missingPrematchDrafts.push({fixture_id:fid,competition_id:cid,kickoff_at:f.kickoff_at,minutes_to_kickoff:Math.round((Date.parse(f.kickoff_at)-now)/60000)});
      continue;
    }
    chosen.push({draft:pre[0],fixture:f,diffMinutes:(Date.parse(f.kickoff_at)-now)/60000,rank:compRank(cid)});
  }
  // Publish the competition preview with whatever PRE_MATCH drafts are ready.
  // Missing fixtures are skipped and listed in missing_prematch_drafts; do not block the rest.
  if (chosen.length > 0) upcomingCandidates.push(...chosen);
}
upcomingCandidates.sort((a,b) => (a.rank-b.rank) || (a.diffMinutes-b.diffMinutes) || (Number(a.fixture.fixture_id)-Number(b.fixture.fixture_id)));

// Post 2: results.
// 2026-12-02: per-competition mode from 02_competition_seasons.results_post_mode (node "Read Results Post Mode"):
//   SINGLE        one post per result, right after that match (previous behaviour for the top leagues);
//   DAY_CAROUSEL  one carousel per competition per Riyadh day, after its last match. A fixture that is still not
//                 settled (not finished, or finished without a FULLTIME draft) holds the carousel until its expected
//                 end + RESULTS_DAY_WAIT_MIN; after that the ready results go out and the late one posts alone later.
// Empty/unknown mode: SINGLE for the hard-coded top leagues, DAY_CAROUSEL otherwise.
const RESULTS_WINDOW_MIN = 60;
const RESULTS_GRACE_MIN = 20;        // overlap with previous run so nothing slips between runs
const RESULTS_EARLY_MIN = 20;        // estimate may be slightly after the real final whistle
const LATE_DRAFT_MAX_MIN = 180;      // a match whose FT draft only became ready after the last run
// 2026-11-08: catch-up. A result that missed its window (run crashed or timed out on a busy evening)
// is still posted up to 8h after full time; at most MAX_RESULTS_PER_RUN per run so runs never time out.
const RESULTS_CATCHUP_MAX_MIN = 480;
const MAX_RESULTS_PER_RUN = 10;
const RESULTS_DAY_WAIT_MIN = 60;
const EXPECTED_MATCH_MIN = 112;
const SINGLE_RESULT_COMPS = new Set([39, 140, 135, 78, 61, 307, 2]);
const RESULTS_EXCLUDED_STATUS = new Set(["PST", "CANC", "ABD", "AWD", "WO"]);
const FINISHED_STATUS = new Set(["FT", "AET", "PEN"]);
const resultsModeByComp = new Map();
{
  let modeRows = [];
  try { modeRows = $("Read Results Post Mode").all().map(i => i.json).filter(r => r && r.competition_id != null); } catch (e) {}
  modeRows.sort((a, b) => Number(a.season_year || 0) - Number(b.season_year || 0));   // newest season wins
  for (const r of modeRows) {
    const m = String(r.results_post_mode ?? "").trim().toUpperCase();
    if (m === "SINGLE" || m === "DAY_CAROUSEL") resultsModeByComp.set(String(r.competition_id), m);
  }
}
const resultsModeOf = cid => resultsModeByComp.get(String(cid)) || (SINGLE_RESULT_COMPS.has(Number(cid)) ? "SINGLE" : "DAY_CAROUSEL");
const ksaDayOf = ms => new Date(ms + 10800000).toISOString().slice(0, 10);
const matchEnd = f => {
  const st = String(f.match_status ?? "").toUpperCase();
  const raw = obj(f.raw_json);
  const kMs = Date.parse(f.kickoff_at);
  const secondHalfSec = Number(raw?.fixture?.periods?.second);
  const extra = st === "AET" ? 35 : (st === "PEN" ? 50 : 0);
  if (Number.isFinite(secondHalfSec) && secondHalfSec > 0) return { endMs: secondHalfSec * 1000 + (52 + extra) * 60000, endSource: "second_half_start+52m" };
  if (Number.isFinite(kMs)) return { endMs: kMs + (EXPECTED_MATCH_MIN + extra) * 60000, endSource: "kickoff+112m" };
  return { endMs: Date.parse(f.last_synced_at || f.updated_at), endSource: "last_synced" };
};
const resultsCandidates = [];
const missingFulltimeDrafts = [];
const resultsWaitingDayCarousel = [];
const dayGroups = new Map();
for (const f of fixtures) {
  const st = String(f.match_status ?? "").toUpperCase();
  const cid = Number(f.competition_id);
  const fid = Number(f.fixture_id);
  const kMs = Date.parse(f.kickoff_at);
  const mode = resultsModeOf(cid);
  if (mode === "DAY_CAROUSEL") {
    if (!Number.isFinite(kMs) || RESULTS_EXCLUDED_STATUS.has(st)) continue;
    const key = cid + "|" + ksaDayOf(kMs);
    if (!dayGroups.has(key)) dayGroups.set(key, { competition_id: cid, day: ksaDayOf(kMs), fixtures: [] });
    dayGroups.get(key).fixtures.push(f);
    continue;
  }
  if (!FINISHED_STATUS.has(st)) continue;
  const { endMs, endSource } = matchEnd(f);
  const finishedAgoMin = Number.isFinite(endMs) ? ((now - endMs) / 60000) : 9999;
  const ft = (draftsByFixture.get(fid) || []).filter(d => d.content_type === "FULLTIME_ANALYSIS").sort((a, b) => Number(b.id) - Number(a.id));
  const inWindow = finishedAgoMin >= -RESULTS_EARLY_MIN && finishedAgoMin <= (RESULTS_WINDOW_MIN + RESULTS_GRACE_MIN);
  const draftReadyMs = ft[0] ? Date.parse(ft[0].created_at || ft[0].createdAt || "") : NaN;
  const lateDraft = !inWindow && finishedAgoMin > 0 && finishedAgoMin <= LATE_DRAFT_MAX_MIN && Number.isFinite(draftReadyMs) && (now - draftReadyMs) <= 65 * 60000;
  const catchUp = !inWindow && !lateDraft && finishedAgoMin > 0 && finishedAgoMin <= RESULTS_CATCHUP_MAX_MIN;
  if (!inWindow && !lateDraft && !catchUp) continue;
  if (ft.some(isPublished)) continue;
  const chosen = ft[0];
  if (!chosen) { missingFulltimeDrafts.push({ fixture_id: fid, competition_id: cid, home_team: f.home_team_name, away_team: f.away_team_name, status: st, finished_ago_min: Math.round(finishedAgoMin) }); continue; }
  resultsCandidates.push({ draft: chosen, fixture: f, rank: compRank(cid), kMs: Number.isFinite(kMs) ? kMs : 0, finishedAgoMin: Math.round(finishedAgoMin), endSource, lateDraft, mode: "SINGLE" });
}
for (const g of dayGroups.values()) {
  const ready = [];
  const waitingOn = [];
  let holdUntil = -Infinity;
  let lastEnd = -Infinity;
  for (const f of g.fixtures) {
    const st = String(f.match_status ?? "").toUpperCase();
    const fid = Number(f.fixture_id);
    const kMs = Date.parse(f.kickoff_at);
    const ft = (draftsByFixture.get(fid) || []).filter(d => d.content_type === "FULLTIME_ANALYSIS").sort((a, b) => Number(b.id) - Number(a.id));
    if (FINISHED_STATUS.has(st)) {
      const { endMs, endSource } = matchEnd(f);
      if (Number.isFinite(endMs)) lastEnd = Math.max(lastEnd, endMs);
      if (ft.some(isPublished)) continue;
      if (ft[0]) { ready.push({ draft: ft[0], fixture: f, rank: compRank(g.competition_id), kMs, finishedAgoMin: Math.round((now - endMs) / 60000), endSource, lateDraft: false, mode: "DAY_CAROUSEL", day_key: g.competition_id + "_" + g.day }); continue; }
      const until = (Number.isFinite(endMs) ? endMs : now) + RESULTS_DAY_WAIT_MIN * 60000;
      holdUntil = Math.max(holdUntil, until);
      waitingOn.push({ fixture_id: fid, status: st, reason: "NO_FULLTIME_DRAFT", wait_until: new Date(until).toISOString() });
      if (now - endMs <= RESULTS_CATCHUP_MAX_MIN * 60000) missingFulltimeDrafts.push({ fixture_id: fid, competition_id: g.competition_id, home_team: f.home_team_name, away_team: f.away_team_name, status: st, finished_ago_min: Math.round((now - endMs) / 60000) });
      continue;
    }
    // not finished yet (scheduled, live, suspended): hold until its expected end + wait
    const until = kMs + (EXPECTED_MATCH_MIN + RESULTS_DAY_WAIT_MIN) * 60000;
    holdUntil = Math.max(holdUntil, until);
    waitingOn.push({ fixture_id: fid, status: st || "NS", reason: "NOT_FINISHED", wait_until: new Date(until).toISOString() });
  }
  if (!ready.length) continue;
  // too old to post (same 8h catch-up limit, measured from the day's last final whistle)
  if (Number.isFinite(lastEnd) && now - lastEnd > RESULTS_CATCHUP_MAX_MIN * 60000) continue;
  if (now < holdUntil) {
    resultsWaitingDayCarousel.push({ competition_id: g.competition_id, day: g.day, ready_fixture_ids: ready.map(c => Number(c.fixture.fixture_id)), waiting_on: waitingOn, release_after: new Date(holdUntil).toISOString() });
    continue;
  }
  resultsCandidates.push(...ready);
}

// ===== Per-competition grouping: one post per competition per content type =====
const COMP_TAGS = {
  "39": "#PremierLeague #EPL", "307": "#RoshnSaudiLeague #SaudiProLeague", "2": "#ChampionsLeague #UCL",
  "140": "#LaLiga", "135": "#SerieA", "78": "#Bundesliga", "61": "#Ligue1",
  "3": "#EuropaLeague #UEL", "848": "#ConferenceLeague #UECL", "531": "#UEFASuperCup",
  "45": "#FACup", "143": "#CopaDelRey", "137": "#CoppaItalia", "81": "#DFBPokal",
  "66": "#CoupeDeFrance", "48": "#CarabaoCup #EFLCup", "40": "#EFLChampionship", "1": "#WorldCup"
};
// Instagram API carousel limit is 20 (Meta Content Publishing docs, checked 2026-11-07). Groups are split evenly.
// SAFE_SLIDES: if Instagram rejects a >10-slide carousel, the precomputed fallback_parts (<=10 each) are published instead.
const MAX_SLIDES = 20;
const SAFE_SLIDES = 10;
const evenChunks = (arr, max) => { const n = Math.ceil(arr.length / max) || 1, size = Math.ceil(arr.length / n); const out = []; for (let k = 0; k < n; k++) out.push(arr.slice(k * size, (k + 1) * size)); return out.filter(c => c.length); };
// 2026-11-08: Instagram refuses API posts at 50 in a rolling 24h on this account (it reports quota_total 100).
// Uses Instagram's real count ("Read IG Publishing Quota"), so the cap is the real limit: post only while used < 50.
const IG_DAILY_CAP = 50;
const tagify = s => "#" + String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]/g, "");
function groupByComp(cands) {
  const days = new Map();
  for (const c of cands) {
    const ms = Date.parse(c.fixture.kickoff_at);
    if (!Number.isFinite(ms)) throw new Error("Invalid kickoff for fixture " + c.fixture.fixture_id);
    const ksa = new Date(ms + 10800000).toISOString().slice(0,16).replace(/[^0-9]/g,"");
    const cid = Number(c.fixture.competition_id);
    const day = ksa.slice(0,8);
    const key = cid + "_" + day;
    if (!days.has(key)) days.set(key,{competition_id:cid,rank:c.rank,day,items:[]});
    days.get(key).items.push({candidate:c,ksa});
  }
  const groups = [];
  for (const d of days.values()) {
    d.items.sort((a,b)=>a.ksa.localeCompare(b.ksa)||Number(a.candidate.fixture.fixture_id)-Number(b.candidate.fixture.fixture_id));
    // Split order (2026-11-07): 1) group by kickoff time, 2) split any time group over MAX_SLIDES evenly,
    // 3) merge neighbouring groups (in kickoff order) while they still fit in MAX_SLIDES.
    const times = [];
    for (const x of d.items) {
      const last = times[times.length - 1];
      if (last && last.ksa === x.ksa) last.items.push(x.candidate); else times.push({ ksa: x.ksa, items: [x.candidate] });
    }
    const pieces = times.flatMap(t => evenChunks(t.items, MAX_SLIDES));
    const merged = [];
    for (const piece of pieces) {
      const last = merged[merged.length - 1];
      if (last && last.length + piece.length <= MAX_SLIDES) last.push(...piece); else merged.push([...piece]);
    }
    merged.forEach((items, i) => groups.push({ competition_id: d.competition_id, rank: d.rank, kickoff_ksa_key: merged.length === 1 ? d.day : d.day + "_" + String(i + 1).padStart(2, "0"), items }));
  }
  return groups.sort((a,b)=>(a.rank-b.rank)||(a.competition_id-b.competition_id)||a.kickoff_ksa_key.localeCompare(b.kickoff_ksa_key));
}
const upcomingGroups = groupByComp(upcomingCandidates);
// Results groups: SINGLE = one post per result; DAY_CAROUSEL = one carousel per competition + Riyadh day,
// split evenly into parts of at most MAX_RESULTS_PER_RUN slides. Whole groups are deferred (never cut) when a run
// already has MAX_RESULTS_PER_RUN results, so a run never times out.
const resultsGroups = [];
{
  const byKey = new Map();
  for (const c of resultsCandidates) {
    const cid = Number(c.fixture.competition_id);
    if (c.mode !== "DAY_CAROUSEL") { resultsGroups.push({ competition_id: cid, rank: c.rank, items: [c], kMs: c.kMs }); continue; }
    if (!byKey.has(c.day_key)) byKey.set(c.day_key, { competition_id: cid, rank: c.rank, items: [] });
    byKey.get(c.day_key).items.push(c);
  }
  for (const g of byKey.values()) {
    g.items.sort((a, b) => (a.kMs - b.kMs) || (Number(a.fixture.fixture_id) - Number(b.fixture.fixture_id)));
    for (const part of evenChunks(g.items, MAX_RESULTS_PER_RUN)) resultsGroups.push({ competition_id: g.competition_id, rank: g.rank, items: part, kMs: part[0].kMs });
  }
  resultsGroups.sort((a, b) => (a.rank - b.rank) || (a.competition_id - b.competition_id) || (b.kMs - a.kMs));
}
const resultsOverflow = [];
{
  let taken = 0;
  const keep = [];
  for (const g of resultsGroups) {
    if (taken > 0 && taken + g.items.length > MAX_RESULTS_PER_RUN) { resultsOverflow.push(...g.items.map(c => Number(c.fixture.fixture_id))); continue; }
    taken += g.items.length;
    keep.push(g);
  }
  resultsGroups.length = 0;
  resultsGroups.push(...keep);
}

// Instagram API publishing cap (rolling 24h) — estimate from our own publication log + standings story trackers
const dayAgo = now - 24 * 3600000;
const pubIds24h = new Set();
for (const p of pubRows) {
  if (p.publication_status !== "PUBLISHED") continue;
  const t = Date.parse(p.published_at || p.created_at);
  if (Number.isFinite(t) && t >= dayAgo) pubIds24h.add(String(p.platform_post_id || p.publication_id || p.id));
}
let stories24h = 0;
for (const q of queueRows) {
  if (!(Number(q.id) >= 1 && Number(q.id) <= 8)) continue;
  const t = Date.parse(q.published_at || "");
  if (Number.isFinite(t) && t >= dayAgo) stories24h++;
}
const used24hEstimate = pubIds24h.size + stories24h;
// Prefer Instagram's own count (content_publishing_limit.quota_usage); fall back to our estimate.
let igQuotaUsage = null;
try { const qd = $("Read IG Publishing Quota").first().json; const u = Number(qd && qd.data && qd.data[0] && qd.data[0].quota_usage); if (Number.isFinite(u)) igQuotaUsage = u; } catch (e) {}
const used24h = igQuotaUsage === null ? used24hEstimate : Math.max(igQuotaUsage, 0);
let capRemaining = Math.max(0, IG_DAILY_CAP - used24h);

const selectedSlots = [];
const posts = [];
const deferredUpcoming = [];
const deferredResults = [];
const deferredDueToCap = [];
let postOrder = 0;

// Caption v3 (2026-10-29): no "Slide N:" labels, no placeholder venue/referee, normalized city names, English-only text.
const CAP_PLACEHOLDERS = new Set(["", "official stadium", "host city", "official appointed", "official round", "tbd", "n/a"]);
const CITY_FIX = { "daman": "Dammam", "ad-dammam": "Dammam", "ad dammam": "Dammam", "er-riyadh": "Riyadh", "ar-riyadh": "Riyadh", "jiddah": "Jeddah", "jedda": "Jeddah", "makkah al mukarramah": "Makkah", "al-madinah": "Madinah", "buraydah": "Buraidah" };
const capClean = v => { const t = String(v ?? "").replace(/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]+/g, "").replace(/\s{2,}/g, " ").replace(/^[\s,·\-–—|()]+|[\s,·\-–—|(]+$/g, "").trim(); return CAP_PLACEHOLDERS.has(t.toLowerCase()) ? "" : t; };
const capCity = v => { const c = capClean(v); return CITY_FIX[c.toLowerCase()] || c; };
const capVenue = s => { const vn = capClean(s.venue_name); let vc = capCity(s.venue_city); if (vc && vn.toLowerCase().includes(vc.toLowerCase())) vc = ""; return [vn, vc].filter(Boolean).join(", "); };
function buildCaption(type, compName, rounds, items) {
  const isUp = type === "UPCOMING_NEXT_HOUR";
  const n = items.length;
  const rnd = rounds.map(capClean).filter(Boolean);
  const head = `🏆 ${capClean(compName)}${rnd.length ? " • " + rnd.join(" / ") : ""}`;
  const sub = isUp
    ? (n > 1 ? `⚽🔥 TODAY’S FIXTURES — ${n} matches (swipe 👉)` : `⚽🔥 TODAY’S FIXTURES`)
    : (n > 1 ? `🏁🔥 FULL-TIME RESULTS — ${n} matches (swipe 👉)` : `🏁🔥 FULL-TIME RESULT`);
  const lines = items.map(s => {
    const home = capClean(s.home_team), away = capClean(s.away_team);
    const venue = capVenue(s);
    const ref = capClean(s.referee_name);
    if (isUp) {
      const l = [`⚽ ${home} vs ${away}`, `📅 ${s.match_date} | ⏰ ${s.kickoff_ksa} KSA (UTC+3) / ${s.kickoff_utc} UTC`];
      const l3 = [venue ? `🏟️ ${venue}` : "", ref ? `👨‍⚖️ Referee: ${ref}` : ""].filter(Boolean).join(" | ");
      if (l3) l.push(l3);
      return l.join("\n");
    }
    const extra = s.pens ? ` (${s.pens} on penalties)` : (s.match_status === "AET" ? " (after extra time)" : "");
    const l = [`🏁 ${home} ${s.home_score ?? ""}-${s.away_score ?? ""} ${away}${extra}`];
    if (venue) l.push(`🏟️ ${venue}`);
    return l.join("\n");
  });
  const footer = isUp
    ? `📊 ${n > 1 ? "Swipe through the cards" : "On the card"}: official crests, kickoff in KSA (UTC+3) & UTC, date and stadium.`
    : `📊 ${n > 1 ? "Swipe through the cards" : "On the card"}: final score, half-time score, goalscorers and key match stats.`;
  const teamTags = [];
  for (const s of items) for (const t of [s.home_team, s.away_team]) { const tg = tagify(t); if (tg.length > 2 && !teamTags.includes(tg)) teamTags.push(tg); }
  const typeTags = isUp ? "#MatchPreview #UpcomingMatches" : "#FullTime #FootballResults";
  const tags = [(COMP_TAGS[String(items[0].competition_id)] || "").split(" ")[0], ...(!isUp && items.length === 1 ? teamTags.slice(0, 2) : []), isUp ? "#UpcomingMatches" : "#FullTime", "#LeaguesRoundup"].filter(Boolean).join(" ").split(/\s+/).filter((t,i,a) => a.findIndex(x => x.toLowerCase() === t.toLowerCase()) === i).slice(0,5).join(" ");
  return `${head}\n${sub}\n\n${lines.join("\n\n")}\n\n${footer}\n\n${tags}`.replace(/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]+/g, "");
}

function emitGroups(groups, type, deferredList) {
  for (const g of groups) {
    const parts = evenChunks(g.items, MAX_SLIDES);
    for (let part = 0; part < parts.length; part++) {
    const slice = parts[part];
    if (capRemaining <= 0) { for (const c of slice) { deferredDueToCap.push(Number(c.fixture.fixture_id)); deferredList.push(Number(c.fixture.fixture_id)); } continue; }
    capRemaining--;
    postOrder++;
    const isUp = type === "UPCOMING_NEXT_HOUR";
    const group = isUp
      ? "CAROUSEL_UPCOMING_" + g.competition_id + "_EN_" + g.kickoff_ksa_key + "_PART_" + (part + 1)
      : "CAROUSEL_RESULTS_" + g.competition_id + "_" + slice[0].fixture.fixture_id + "_EN";
    const groupSlots = slice.map((item, idx) => {
      const meta = extractMatchMeta(item.fixture, item.draft);
      const base = {
        slot_type: type,
        carousel_group: group,
        post_order: postOrder,
        slide_index: idx + 1,
        total_slides: slice.length,
        window_matches_count: slice.length,
        language: "en",
        draft_key: item.draft.draft_key,
        fixture_id: Number(item.draft.fixture_id),
        home_team_id: meta.home_team_id,
        away_team_id: meta.away_team_id,
        competition_id: meta.competition_id,
        home_team: item.fixture.home_team_name,
        away_team: item.fixture.away_team_name,
        competition_name: meta.competition_name,
        round_name: meta.round_name,
        match_date: meta.match_date,
        kickoff_ksa: meta.kickoff_ksa,
        kickoff_utc: meta.kickoff_utc,
        venue_name: meta.venue_name,
        venue_city: meta.venue_city,
        referee_name: meta.referee_name,
        home_logo_url: meta.home_logo_url,
        away_logo_url: meta.away_logo_url,
        competition_logo_url: meta.competition_logo_url,
        headline: item.draft.headline,
        caption: item.draft.caption,
        hashtags: item.draft.hashtags,
        decision: "APPROVED",
        content_version: Number(item.draft.content_version || 1),
        expected_updated_at: item.draft.updated_at,
        review_request_id: (isUp ? "DAILY_UPCOMING_EN_" : "MATCH_RESULTS_EN_") + item.draft.fixture_id + "_" + (isUp ? todayKsa.replace(/-/g,"") : "FT"),
        reviewer_id: "HOURLY_AUTO_SCHEDULER",
        reviewer_name: "Hourly Auto Publisher",
        review_note: (isUp ? "Hourly upcoming " : "Hourly full-time results (finished in last hour) ") + meta.competition_name + " post (" + (idx + 1) + "/" + slice.length + ")"
      };
      if (isUp) base.kickoff_at = item.fixture.kickoff_at;
      else {
        base.home_score = item.fixture.home_goals;
        base.away_score = item.fixture.away_goals;
        base.pens = (() => { const p = obj(item.fixture.raw_json).score?.penalty; return p && p.home != null ? p.home + "-" + p.away : ""; })();
        base.match_status = String(item.fixture.match_status || "FT").toUpperCase();
      }
      return base;
    });
    const rounds = [...new Set(groupSlots.map(s => s.round_name))];
    const postCaption = buildCaption(type, groupSlots[0].competition_name, rounds, groupSlots);
    for (const s of groupSlots) { s.group_caption = postCaption; selectedSlots.push(s); }
    const fallbackParts = groupSlots.length > SAFE_SLIDES
      ? evenChunks(groupSlots, SAFE_SLIDES).map(sub => ({ draft_keys: sub.map(x => String(x.draft_key)), slides: sub.length, caption: buildCaption(type, sub[0].competition_name, [...new Set(sub.map(x => x.round_name))], sub) }))
      : [];
    posts.push({ post_order: postOrder, slot_type: type, carousel_group: group, competition_id: g.competition_id, competition_name: groupSlots[0].competition_name, format: slice.length > 1 ? "CAROUSEL" : "SINGLE_IMAGE", slides: slice.length, fixture_ids: groupSlots.map(s => s.fixture_id), fallback_parts: fallbackParts });
    }
  }
}
// Upcoming posts first (time-sensitive), then results; each ordered by competition importance
emitGroups(upcomingGroups, "UPCOMING_NEXT_HOUR", deferredUpcoming);
emitGroups(resultsGroups, "RESULTS_LAST_HOUR", deferredResults);
const capWarning = (upcomingGroups.length + resultsGroups.length) > Math.max(0, IG_DAILY_CAP - used24h)
  ? `IG_DAILY_CAP: run wanted ${upcomingGroups.length + resultsGroups.length} posts but only ${Math.max(0, IG_DAILY_CAP - used24h)} of ${IG_DAILY_CAP} remain (used ~${used24h} in last 24h); deferred fixtures: ${deferredDueToCap.join(",")}`
  : "";

// Standings Stories are rendered by WF-27 (on table change, snapshot hash) and parked on tracker rows 1-8 of
// table 12 as details_json.pending_story. A story is due only while pending_story.standings_hash differs from
// the last published standings_hash; WF-23 rewrites details_json on publish, which clears the pending state.
const STANDINGS_TRACKERS = { 1: "Premier League", 2: "EFL Championship", 3: "La Liga", 4: "Serie A", 5: "Bundesliga", 6: "Ligue 1", 7: "Roshn Saudi League", 8: "UEFA Champions League" };
const pendingStandingsStories = [];
const storiesDeferredByCap = [];
let storyCapLeft = Math.max(0, IG_DAILY_CAP - used24h - posts.length);
for (const [idStr, name] of Object.entries(STANDINGS_TRACKERS)) {
  const id = Number(idStr);
  const qRow = rows("Read Existing Queue").find(q => Number(q.id) === id) || queueRows.find(q => Number(q.id) === id);
  const qDet = obj(qRow?.details_json);
  const ps = qDet.pending_story;
  if (!ps || typeof ps !== "object") continue;
  const h = String(ps.standings_hash ?? "");
  if (!/^[a-f0-9]{16}$/.test(h) || h === String(qDet.standings_hash ?? "")) continue;
  const cid = Number(qDet.competition_id);
  if (cid === 40) continue;
  if (String(ps.blob_key || "") !== `BLOB_STORY_STANDINGS_${cid}_${h}` || String(ps.media_id || "") !== `MEDIA_STORY_STANDINGS_${cid}_${h}`) continue;
  if (!String(ps.image_url || "").endsWith(`asset=${ps.blob_key}`)) continue;
  if (storyCapLeft <= 0) { storiesDeferredByCap.push(id); continue; }
  storyCapLeft--;
  pendingStandingsStories.push({ tracker_row_id: id, competition_id: cid, competition_name_en: name, standings_hash: h, media_id: ps.media_id, image_url: ps.image_url, tracker_status: String(qRow?.queue_status || "PUBLISHED") });
}

return [{
  json: {
    has_work: selectedSlots.length > 0,
    has_standings_stories: pendingStandingsStories.length > 0,
    language: "en",
    hour_bucket: hourBucket,
    executed_at: new Date(now).toISOString(),
    upcoming_window_matches: selectedSlots.filter(s => s.slot_type === "UPCOMING_NEXT_HOUR").length,
    results_window_matches: selectedSlots.filter(s => s.slot_type === "RESULTS_LAST_HOUR").length,
    selected_posts_count: posts.length,
    selected_count: selectedSlots.length,
    planned_posts: posts,
    selected_slots: selectedSlots,
    pending_standings_stories: pendingStandingsStories,
    standings_stories_deferred_by_cap: storiesDeferredByCap,
    deferred_upcoming: deferredUpcoming,
    deferred_results_next_run: [...deferredResults, ...resultsOverflow],
    deferred_due_to_ig_cap: deferredDueToCap,
    ig_cap: { daily_cap: IG_DAILY_CAP, used_last_24h_estimate: used24h, ig_quota_usage: igQuotaUsage, own_log_estimate: used24hEstimate, planned_this_run: posts.length + pendingStandingsStories.length, warning: capWarning || null },
    missing_prematch_drafts: missingPrematchDrafts,
    missing_fulltime_drafts: missingFulltimeDrafts,
    results_waiting_day_carousel: resultsWaitingDayCarousel,
    results_post_mode: Object.fromEntries(resultsModeByComp)
  }
}];
