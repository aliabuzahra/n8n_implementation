// READ-ONLY replay of WF-26 eligibility: OLD (published) vs NEW (draft) "already published" block, same live reads,
// several simulated clock times. Everything except that block is copied verbatim from WF-26. Writes nothing.
const PRIORITY = {}; const compRank = cid => 99;
function evalAt(now, V) {
const rows = name => {
  try { return $(name).all().map(i => i.json).filter(r => r && r.id != null); } catch { return []; }
};
const obj = v => {
  try { return typeof v === "string" ? JSON.parse(v || "{}") : (v ?? {}); } catch { return {}; }
};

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

const pub = V === 'old' ? (() => {
// fixture-level "already published" per content type (covers REV_2 / re-generated drafts)
const publishedFixtureType = new Set();
const draftByKey = new Map(rows("Read AI Content Drafts").map(d => [String(d.draft_key), d]));
const kickoffToken = d => {
 const key=String(d?.draft_key||"");
 const v=key.match(/CLASS_PRE_MATCH_\d+_(\d{8}T\d{6}Z)/);
 const cap=String(d?.caption||"").match(/Kickoff:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/i);
 const t=cap?Date.parse(cap[1]+"T"+cap[2]+":00+03:00"):NaN;
 return v?v[1]:Number.isFinite(t)?new Date(t).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z"):null;
};
const keyToFixtureType = k => {
 const m=String(k||"").match(/CLASS_(PRE_MATCH|FULLTIME)_(\d+)/);
 if(!m)return null;
 if(m[1]==="FULLTIME")return Number(m[2])+"|FULLTIME_ANALYSIS";
 const token=kickoffToken(draftByKey.get(String(k))||{draft_key:k});
 return Number(m[2])+"|PRE_MATCH_ANALYSIS|"+(token||"UNKNOWN");
};
for(const k of alreadyPublishedDraftKeys){const ft=keyToFixtureType(k);if(ft)publishedFixtureType.add(ft);}
const isPublished=d=>alreadyPublishedDraftKeys.has(String(d.draft_key))||publishedFixtureType.has(keyToFixtureType(d.draft_key))||(d.content_type==="PRE_MATCH_ANALYSIS"&&publishedFixtureType.has(Number(d.fixture_id)+"|PRE_MATCH_ANALYSIS|UNKNOWN"));


return { isPublished, kickoffToken };
})() : (() => {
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


return { isPublished, kickoffToken };
})();
const isPublished = pub.isPublished, kickoffToken = pub.kickoffToken;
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

// Post 2: results — ONLY matches that FINISHED in the previous hour (+ small grace; per-match dedup prevents doubles)
const RESULTS_WINDOW_MIN = 60;
const RESULTS_GRACE_MIN = 20;        // overlap with previous run so nothing slips between runs
const RESULTS_EARLY_MIN = 20;        // estimate may be slightly after the real final whistle
const LATE_DRAFT_MAX_MIN = 180;      // a match whose FT draft only became ready after the last run
// 2026-11-08: catch-up. A result that missed its window (run crashed or timed out on a busy evening)
// is still posted up to 8h after full time; at most MAX_RESULTS_PER_RUN per run so runs never time out.
const RESULTS_CATCHUP_MAX_MIN = 480;
const MAX_RESULTS_PER_RUN = 10;
const resultsCandidates = [];
const missingFulltimeDrafts = [];
for (const f of fixtures) {
  const st = String(f.match_status ?? "").toUpperCase();
  if (!["FT", "AET", "PEN"].includes(st)) continue;
  const fid = Number(f.fixture_id);
  const raw = obj(f.raw_json);
  const kMs = Date.parse(f.kickoff_at);
  const secondHalfSec = Number(raw?.fixture?.periods?.second);
  const extra = st === "FT" ? 0 : (st === "AET" ? 35 : 50);
  let endMs = NaN, endSource = "";
  if (Number.isFinite(secondHalfSec) && secondHalfSec > 0) { endMs = secondHalfSec * 1000 + (52 + extra) * 60000; endSource = "second_half_start+52m"; }
  else if (Number.isFinite(kMs)) { endMs = kMs + (112 + extra) * 60000; endSource = "kickoff+112m"; }
  else { endMs = Date.parse(f.last_synced_at || f.updated_at); endSource = "last_synced"; }
  const finishedAgoMin = Number.isFinite(endMs) ? ((now - endMs) / 60000) : 9999;
  const ft = (draftsByFixture.get(fid) || []).filter(d => d.content_type === "FULLTIME_ANALYSIS").sort((a, b) => Number(b.id) - Number(a.id));
  const inWindow = finishedAgoMin >= -RESULTS_EARLY_MIN && finishedAgoMin <= (RESULTS_WINDOW_MIN + RESULTS_GRACE_MIN);
  const draftReadyMs = ft[0] ? Date.parse(ft[0].created_at || ft[0].createdAt || "") : NaN;
  const lateDraft = !inWindow && finishedAgoMin > 0 && finishedAgoMin <= LATE_DRAFT_MAX_MIN && Number.isFinite(draftReadyMs) && (now - draftReadyMs) <= 65 * 60000;
  const catchUp = !inWindow && !lateDraft && finishedAgoMin > 0 && finishedAgoMin <= RESULTS_CATCHUP_MAX_MIN;
  if (!inWindow && !lateDraft && !catchUp) continue;
  if (ft.some(isPublished)) continue;
  const chosen = ft[0];
  if (!chosen) { missingFulltimeDrafts.push({ fixture_id: fid, competition_id: Number(f.competition_id), home_team: f.home_team_name, away_team: f.away_team_name, status: st, finished_ago_min: Math.round(finishedAgoMin) }); continue; }
  resultsCandidates.push({ draft: chosen, fixture: f, rank: compRank(f.competition_id), kMs: Number.isFinite(kMs) ? kMs : 0, finishedAgoMin: Math.round(finishedAgoMin), endSource, lateDraft });
}
resultsCandidates.sort((a, b) => (a.rank - b.rank) || (b.kMs - a.kMs) || (Number(a.fixture.fixture_id) - Number(b.fixture.fixture_id)));
const resultsOverflow = resultsCandidates.splice(MAX_RESULTS_PER_RUN).map(c => Number(c.fixture.fixture_id));



return {
  upcoming: upcomingCandidates.map(c => c.fixture.fixture_id + ':' + c.draft.draft_key + ':v' + (c.draft.content_version || 1)),
  results: resultsCandidates.map(c => String(c.fixture.fixture_id)).concat(resultsOverflow.map(String)),
  missing_pre: missingPrematchDrafts.map(m => String(m.fixture_id)),
};
}
const minus = (a, b) => a.filter(x => !b.includes(x));
const times = [Date.now()];
for (let h = 0; h <= 16; h++) times.push(Date.parse('2026-11-29T05:00:00Z') + h * 3600000);
const report = []; let diffs = 0;
for (const t of times) {
  const o = evalAt(t, 'old'), n = evalAt(t, 'new'), d = {};
  for (const k of Object.keys(o)) { const a = minus(n[k], o[k]), r = minus(o[k], n[k]); if (a.length || r.length) d[k] = { only_new: a, only_old: r }; }
  if (Object.keys(d).length) diffs++;
  report.push({ at: new Date(t).toISOString(), old_upcoming: o.upcoming.length, new_upcoming: n.upcoming.length, old_results: o.results.length, new_results: n.results.length, diff: d });
}
return [{ json: { replay: 'WF-26 eligibility OLD vs NEW', times: times.length, times_with_differences: diffs, report } }];
