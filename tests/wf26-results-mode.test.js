// WF-26 results_post_mode (2026-12-02): SINGLE = one post per result; DAY_CAROUSEL = one carousel per competition
// per Riyadh day after its last match, holding for an unsettled fixture until its expected end + 60 min.
const assert = require('assert');
const { runNode } = require('./harness');
const SRC = 'src/wf26/select-slots.js';
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

let id = 1;
// kickoff in UTC; stored "+00:00" like most 04_fixtures rows
const fx = (fid, cid, kickoffUtc, status, hg = 1, ag = 0) => ({
  id: id++, fixture_id: String(fid), competition_id: String(cid), kickoff_at: kickoffUtc.replace('Z', '+00:00'),
  match_status: status, home_goals: status === 'NS' ? null : hg, away_goals: status === 'NS' ? null : ag,
  home_team_name: 'H' + fid, away_team_name: 'A' + fid, last_synced_at: kickoffUtc,
  raw_json: JSON.stringify({ fixture: { id: fid, venue: { name: 'V', city: 'C' }, periods: {} }, league: { id: cid, name: 'L' + cid, round: 'R1' }, teams: { home: { id: fid * 10 }, away: { id: fid * 10 + 1 } } }),
});
const draft = (fid, cid, createdUtc) => ({
  id: id++, draft_key: `DRAFT_INSIGHT_CLASS_FULLTIME_${fid}_INSTAGRAM_en`, fixture_id: fid, competition_id: cid,
  content_type: 'FULLTIME_ANALYSIS', platform: 'INSTAGRAM', language: 'en', media_type: 'IMAGE', generation_status: 'COMPLETED',
  headline: 'h', caption: `Full-Time: H${fid} 1-0 A${fid}. Recorded score: 1-0.`, hashtags: '', content_version: 1,
  created_at: createdUtc, updated_at: createdUtc,
});
const run = (now, fixtures, drafts, extra = {}) => runNode(SRC, {
  'Read Stored Fixtures': fixtures, 'Read AI Content Drafts': drafts,
  'Read Existing Queue': extra.queue || [], 'Read Existing Publications': extra.pubs || [],
  'Read IG Publishing Quota': [{ data: [{ quota_usage: 5 }] }],
  'Read Results Post Mode': (extra.modes || []).map(m => ({ id: id++, ...m })),
}, now);
const resultPosts = o => o.planned_posts.filter(p => p.slot_type === 'RESULTS_LAST_HOUR').map(p => p.fixture_ids.slice().sort((a, b) => a - b));

// --- Copa del Rey (143, DAY_CAROUSEL by default): 17:00 + 17:00 + 20:00 UTC on 1 Dec (all Riyadh day 1 Dec)
const copa = [fx(901, 143, '2026-12-01T17:00:00Z', 'FT'), fx(902, 143, '2026-12-01T17:00:00Z', 'FT'), fx(903, 143, '2026-12-01T20:00:00Z', '2H')];
const copaDrafts = [draft(901, 143, '2026-12-01T19:05:00Z'), draft(902, 143, '2026-12-01T19:06:00Z')];
// 19:30: two results ready, third match live -> wait, nothing posted
let o = run('2026-12-01T19:30:00Z', copa, copaDrafts);
eq(resultPosts(o), [], 'day carousel waits while the last match is still playing');
eq(o.results_waiting_day_carousel.length, 1, 'waiting group reported');
eq(o.results_waiting_day_carousel[0].ready_fixture_ids.sort(), [901, 902], 'ready results listed');
eq(o.results_waiting_day_carousel[0].waiting_on.map(w => w.fixture_id), [903], 'waits on the 20:00 match');
// 22:05: last match finished and its draft is ready -> one carousel with all three
const copaDone = [copa[0], copa[1], fx(903, 143, '2026-12-01T20:00:00Z', 'FT')];
o = run('2026-12-01T22:05:00Z', copaDone, [...copaDrafts, draft(903, 143, '2026-12-01T22:01:00Z')]);
eq(resultPosts(o), [[901, 902, 903]], 'one carousel after the last match');
eq(o.planned_posts[0].format, 'CAROUSEL', 'carousel format');
ok(/FULL-TIME RESULTS — 3 matches/.test(o.selected_slots[0].group_caption), 'carousel caption counts 3 matches');

// last match finished but no FULLTIME draft yet: hold until end + 60 min, then post the two alone
const endNoDraft = Date.parse('2026-12-01T20:00:00Z') + 112 * 60000;   // kickoff + 112 min
o = run(new Date(endNoDraft + 30 * 60000).toISOString(), copaDone, copaDrafts);
eq(resultPosts(o), [], 'waits up to 60 min for a missing FULLTIME draft');
ok(o.missing_fulltime_drafts.some(m => m.fixture_id === 903), 'missing draft reported');
o = run(new Date(endNoDraft + 61 * 60000).toISOString(), copaDone, copaDrafts);
eq(resultPosts(o), [[901, 902]], 'after 60 min the ready results go out without it');
// later the straggler's draft arrives; 901/902 already published -> 903 posts alone
const pubQueue = [901, 902].map(f => ({ id: id++, queue_id: `QUEUE_FINAL_FINAL_MATCH_RESULTS_EN_${f}_FT`, draft_key: `DRAFT_INSIGHT_CLASS_FULLTIME_${f}_INSTAGRAM_en`, queue_status: 'PUBLISHED', details_json: '{}' }));
o = run(new Date(endNoDraft + 90 * 60000).toISOString(), copaDone, [...copaDrafts, draft(903, 143, new Date(endNoDraft + 80 * 60000).toISOString())], { queue: pubQueue });
eq(resultPosts(o), [[903]], 'late result posts alone');

// stuck "live" match: never finishes in the data; hold until kickoff + 112 + 60 min, then post the rest
const stuckRelease = Date.parse('2026-12-01T20:00:00Z') + (112 + 60) * 60000;
o = run(new Date(stuckRelease - 60000).toISOString(), copa, copaDrafts);
eq(resultPosts(o), [], 'stuck match still holds until its expected end + 60 min');
o = run(new Date(stuckRelease + 60000).toISOString(), copa, copaDrafts);
eq(resultPosts(o), [[901, 902]], 'stuck match no longer blocks after the wait');

// a match later the same Riyadh day that has not kicked off yet holds the carousel (no early posting)
const split = [fx(911, 143, '2026-12-01T10:00:00Z', 'FT'), fx(912, 143, '2026-12-01T19:00:00Z', 'NS')];
o = run('2026-12-01T13:30:00Z', split, [draft(911, 143, '2026-12-01T12:00:00Z')]);
eq(resultPosts(o), [], 'evening match of the same day holds the afternoon result');

// postponed/cancelled matches never block
const withPst = [copaDone[0], copaDone[1], fx(904, 143, '2026-12-01T20:00:00Z', 'PST')];
o = run('2026-12-01T19:30:00Z', withPst, copaDrafts);
eq(resultPosts(o), [[901, 902]], 'postponed match does not hold the carousel');

// --- Premier League (39, SINGLE by default): each result right after its match
const pl = [fx(801, 39, '2026-12-01T17:00:00Z', 'FT'), fx(802, 39, '2026-12-01T20:00:00Z', 'NS')];
o = run('2026-12-01T19:05:00Z', pl, [draft(801, 39, '2026-12-01T19:00:00Z')]);
eq(resultPosts(o), [[801]], 'SINGLE posts right away without waiting for the evening match');

// --- table overrides: 39 -> DAY_CAROUSEL, 143 -> SINGLE
const modes = [{ competition_id: '39', season_year: 2026, results_post_mode: 'DAY_CAROUSEL' }, { competition_id: '143', season_year: 2026, results_post_mode: 'single' }];
o = run('2026-12-01T19:05:00Z', pl, [draft(801, 39, '2026-12-01T19:00:00Z')], { modes });
eq(resultPosts(o), [], 'PL set to DAY_CAROUSEL now waits for its evening match');
o = run('2026-12-01T19:10:00Z', copa, copaDrafts, { modes });
eq(resultPosts(o), [[901], [902]], 'Copa set to SINGLE posts each result');
eq(o.results_post_mode, { 39: 'DAY_CAROUSEL', 143: 'SINGLE' }, 'modes reported');

// --- a big day: 16 results -> two parts of 8; only one part per run (10-result cap), the other deferred
const big = []; const bigDrafts = [];
for (let k = 0; k < 16; k++) { big.push(fx(700 + k, 143, '2026-12-01T17:00:00Z', 'FT')); bigDrafts.push(draft(700 + k, 143, '2026-12-01T19:00:00Z')); }
o = run('2026-12-01T19:10:00Z', big, bigDrafts);
eq(resultPosts(o).map(p => p.length), [8], 'first 8-slide part this run');
eq(o.deferred_results_next_run.length, 8, 'second part deferred to the next run');

// --- Riyadh day across midnight UTC: 21:30 UTC kickoff = 00:30 Riyadh next day -> separate group
const cross = [fx(921, 143, '2026-12-01T17:00:00Z', 'FT'), fx(922, 143, '2026-12-01T21:30:00Z', 'NS')];
o = run('2026-12-01T19:10:00Z', cross, [draft(921, 143, '2026-12-01T19:00:00Z')]);
eq(resultPosts(o), [[921]], 'a kickoff on the next Riyadh day does not hold this day');

// --- too old: the day's last whistle more than 8h ago -> nothing
o = run('2026-12-02T07:00:00Z', copaDone, [...copaDrafts, draft(903, 143, '2026-12-01T22:01:00Z')]);
eq(resultPosts(o), [], 'beyond the 8h catch-up nothing is posted');

console.log(`WF-26 results mode: ${checks}/${checks} checks passed`);
