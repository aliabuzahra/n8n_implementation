// Scenarios modelled on production rows of 2026-11-28 (fixtures 1603081/82/85, Saudi Pro League 307).
const assert = require('assert');
const { runNode } = require('./harness');
const NOW = '2026-11-28T14:00:00Z'; // 3.5h before the 17:30Z kickoff (inside the 4h preview window)
const FID = 1603081;
const STABLE = `DRAFT_INSIGHT_CLASS_PRE_MATCH_${FID}_INSTAGRAM_en`;
const cap = (date, time, venue = 'Alinma Stadium') => `Al-Ahli Jeddah vs Al Taawon | Kickoff: ${date} ${time} (UTC+3) | Venue: ${venue}.\nPreview.`;
const fixture = (over = {}) => ({ id: 1, fixture_id: String(FID), competition_id: '307', season_year: 2026, match_status: 'NS', kickoff_at: '2026-11-28T17:30:00+00:00', venue_name: 'Alinma Stadium', home_team_name: 'Al-Ahli Jeddah', away_team_name: 'Al Taawon', home_team_id: '2929', away_team_id: '2936', raw_json: '{}', ...over });
const draft = (over = {}) => ({ id: 1987, draft_key: STABLE, insight_key: `INSIGHT_CLASS_PRE_MATCH_${FID}`, fixture_id: FID, competition_id: 307, content_type: 'PRE_MATCH_ANALYSIS', platform: 'INSTAGRAM', language: 'en', media_type: 'IMAGE', generation_status: 'COMPLETED', approval_status: 'APPROVED', content_version: 1, caption: cap('2026-11-07', '20:30'), updated_at: '2026-11-07T09:30:30.701Z', created_at: '2026-11-07T07:40:00Z', ...over });
const snapshot = c => JSON.stringify({ content_snapshot: JSON.stringify({ draft_key: STABLE, caption: c }), live_container: { container_id: 'C_OLD', is_carousel_item: true } });
// Old carousel child row exactly as in production (QUEUED, published via parent carousel).
const oldChild = { id: 348, queue_id: `QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_${FID}_20261107`, draft_key: STABLE, queue_status: 'QUEUED', provider_container_id: 'C_OLD', details_json: snapshot(cap('2026-11-07', '20:30')) };
const lead = { id: 346, queue_id: 'QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_1603083_20261107', draft_key: 'DRAFT_INSIGHT_CLASS_PRE_MATCH_1603083_INSTAGRAM_en', queue_status: 'PUBLISHED', provider_container_id: 'C_LEAD', details_json: JSON.stringify({ live_container: { is_carousel_item: true }, live_publish: { media_type: 'CAROUSEL_ALBUM' } }) };
const carouselPub = { id: 167, queue_id: lead.queue_id, draft_key: lead.draft_key, publication_status: 'PUBLISHED', published_at: '2026-11-07T09:34:35Z', raw_json: JSON.stringify({ fixture_ids: [1603083, 1603082, FID] }) };

const select = (file, { fixtures, drafts, queue, pubs }) => runNode(file, {
  'Read Stored Fixtures': fixtures, 'Read AI Content Drafts': drafts, 'Read Existing Queue': queue,
  'Read Existing Publications': pubs, 'Read IG Publishing Quota': [{ data: [{ quota_usage: 10 }] }],
}, NOW);
const upcomingFor = out => out.selected_slots.filter(s => s.slot_type === 'UPCOMING_NEXT_HOUR').map(s => s.fixture_id);
const find = ({ fixtures, drafts, queue = [] }) => runNode('src/wf13/find-rescheduled-drafts.js', {
  'Read Stored Fixtures': fixtures, 'Read Unused Pre-Match Drafts': drafts, 'Read Reschedule Queue': queue, 'Read Reschedule Publications': [],
}, NOW);

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// ---------- WF-13 Find Rescheduled Drafts ----------
t('WF-13: rescheduled fixture with old APPROVED draft and old queue/publication evidence is reopened on the same key', () => {
  const out = find({ fixtures: [fixture()], drafts: [draft()], queue: [oldChild, lead] });
  assert.strictEqual(out.count, 1);
  assert.strictEqual(out.items[0].old_key, STABLE);
  assert.strictEqual(out.items[0].new_key, STABLE);
  assert.strictEqual(out.items[0].current_kickoff, '2026-11-28 20:30');
});
t('WF-13: equivalent timestamp with a different offset is not a reschedule', () => {
  const out = find({ fixtures: [fixture({ kickoff_at: '2026-11-28T20:30:00+03:00' })], drafts: [draft({ caption: cap('2026-11-28', '20:30') })] });
  assert.strictEqual(out.count, 0);
});
t('WF-13: venue-only change is detected', () => {
  const out = find({ fixtures: [fixture({ venue_name: 'King Abdullah Sports City' })], drafts: [draft({ caption: cap('2026-11-28', '20:30') })] });
  assert.strictEqual(out.count, 1);
  assert.strictEqual(out.items[0].venue_changed, true);
});
t('WF-13: started, finished, postponed fixtures are not regenerated', () => {
  for (const s of ['1H', 'FT', 'PST', 'CANC']) assert.strictEqual(find({ fixtures: [fixture({ match_status: s })], drafts: [draft()] }).count, 0, s);
});
t('WF-13: legacy pilot and _STALE keys are never reopened', () => {
  const drafts = [draft({ draft_key: `DRAFT_INSIGHT_CLASS_PRE_MATCH_${FID}_20261128T173000Z_INSTAGRAM_en`, approval_status: 'PENDING' }), draft({ draft_key: STABLE + '_STALE_20261104', approval_status: 'PENDING' })];
  assert.strictEqual(find({ fixtures: [fixture()], drafts }).count, 0);
});
t('WF-13: a draft being published right now is not changed', () => {
  const out = find({ fixtures: [fixture()], drafts: [draft()], queue: [{ ...oldChild, queue_status: 'PUBLISHING' }] });
  assert.strictEqual(out.count, 0);
});

// ---------- WF-26 publishing eligibility ----------
const regenerated = draft({ caption: cap('2026-11-28', '20:30'), approval_status: 'PENDING', content_version: 2 });
t('WF-26 BEFORE (bug): regenerated draft is blocked by the old carousel publication of the same key', () => {
  const out = select('tests/wf26-select.before.js', { fixtures: [fixture()], drafts: [regenerated], queue: [oldChild, lead], pubs: [carouselPub] });
  assert.deepStrictEqual(upcomingFor(out), []);
});
t('WF-26 AFTER: previous schedule published -> current revision is eligible', () => {
  const out = select('src/wf26/select-slots.js', { fixtures: [fixture()], drafts: [regenerated], queue: [oldChild, lead], pubs: [carouselPub] });
  assert.deepStrictEqual(upcomingFor(out), [FID]);
});
t('WF-26 AFTER: draft not yet regenerated (old kickoff in caption) is not published', () => {
  const out = select('src/wf26/select-slots.js', { fixtures: [fixture()], drafts: [draft()], queue: [oldChild, lead], pubs: [carouselPub] });
  assert.deepStrictEqual(upcomingFor(out), []);
  assert.strictEqual(out.missing_prematch_drafts.length, 1);
});
t('WF-26 AFTER: current revision already published -> skip', () => {
  const cur = { ...oldChild, id: 900, queue_id: `QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_${FID}_20261128`, queue_status: 'PUBLISHED', provider_container_id: 'C_NEW', details_json: snapshot(cap('2026-11-28', '20:30')) };
  const out = select('src/wf26/select-slots.js', { fixtures: [fixture()], drafts: [regenerated], queue: [oldChild, lead, cur], pubs: [carouselPub] });
  assert.deepStrictEqual(upcomingFor(out), []);
});
t('WF-26 AFTER: current revision PUBLISHING -> no duplicate', () => {
  const cur = { ...oldChild, id: 901, queue_id: `QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_${FID}_20261128`, queue_status: 'PUBLISHING', provider_container_id: '', details_json: snapshot(cap('2026-11-28', '20:30')) };
  const out = select('src/wf26/select-slots.js', { fixtures: [fixture()], drafts: [regenerated], queue: [cur], pubs: [] });
  assert.deepStrictEqual(upcomingFor(out), []);
});
t('WF-26 AFTER: mutable draft caption is not used as evidence when a snapshot exists', () => {
  // Old post (snapshot 7 Nov) is published; draft now says 28 Nov. Must NOT be treated as published.
  const pubOwn = { id: 1, queue_id: oldChild.queue_id, draft_key: STABLE, publication_status: 'PUBLISHED', published_at: '2026-11-07T09:34:35Z', raw_json: '{}' };
  const out = select('src/wf26/select-slots.js', { fixtures: [fixture()], drafts: [regenerated], queue: [{ ...oldChild, queue_status: 'PUBLISHED' }], pubs: [pubOwn] });
  assert.deepStrictEqual(upcomingFor(out), [FID]);
});
t('WF-26 AFTER: upcoming content after kickoff is blocked', () => {
  const out = select('src/wf26/select-slots.js', { fixtures: [fixture({ kickoff_at: '2026-11-28T12:30:00+00:00' })], drafts: [draft({ caption: cap('2026-11-28', '15:30') })], queue: [], pubs: [] });
  assert.deepStrictEqual(upcomingFor(out), []);
});
t('WF-26 AFTER: postponed fixture gets no upcoming post', () => {
  const out = select('src/wf26/select-slots.js', { fixtures: [fixture({ match_status: 'PST' })], drafts: [regenerated], queue: [], pubs: [] });
  assert.deepStrictEqual(upcomingFor(out), []);
});
t('WF-26 AFTER: results path unchanged (published FT blocks, unpublished FT selected)', () => {
  const ftFix = fixture({ match_status: 'FT', kickoff_at: '2026-11-28T11:00:00+00:00', home_goals: 3, away_goals: 1 });
  const ftDraft = draft({ id: 4871, draft_key: `DRAFT_INSIGHT_CLASS_FULLTIME_${FID}_INSTAGRAM_en`, content_type: 'FULLTIME_ANALYSIS', caption: 'Full-Time', created_at: '2026-11-28T12:55:00Z' });
  const before = select('tests/wf26-select.before.js', { fixtures: [ftFix], drafts: [ftDraft], queue: [], pubs: [] });
  const after = select('src/wf26/select-slots.js', { fixtures: [ftFix], drafts: [ftDraft], queue: [], pubs: [] });
  assert.deepStrictEqual(after.selected_slots.map(s => s.fixture_id), before.selected_slots.map(s => s.fixture_id));
  assert.strictEqual(after.selected_slots.length, 1);
  const pub = { id: 2, queue_id: 'Q', draft_key: ftDraft.draft_key, publication_status: 'PUBLISHED', published_at: '2026-11-28T12:59:00Z', raw_json: '{}' };
  assert.strictEqual(select('src/wf26/select-slots.js', { fixtures: [ftFix], drafts: [ftDraft], queue: [], pubs: [pub] }).selected_slots.length, 0);
});
t('WF-26 AFTER: carousel of 5 fixtures counts every fixture as published', () => {
  const ids = [1, 2, 3, 4, 5].map(n => 1700000 + n);
  const fx = ids.map(id => fixture({ fixture_id: String(id) }));
  const dr = ids.map((id, i) => draft({ id: 5000 + i, fixture_id: id, draft_key: `DRAFT_INSIGHT_CLASS_PRE_MATCH_${id}_INSTAGRAM_en`, caption: cap('2026-11-28', '20:30') }));
  const qLead = { id: 10, queue_id: `QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_${ids[0]}_20261128`, draft_key: dr[0].draft_key, queue_status: 'PUBLISHED', provider_container_id: 'L', details_json: JSON.stringify({ content_snapshot: JSON.stringify({ caption: cap('2026-11-28', '20:30') }), live_container: { is_carousel_item: true }, live_publish: { media_type: 'CAROUSEL_ALBUM' } }) };
  const children = ids.slice(1).map((id, i) => ({ id: 11 + i, queue_id: `QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_${id}_20261128`, draft_key: dr[i + 1].draft_key, queue_status: 'QUEUED', provider_container_id: 'K' + i, details_json: JSON.stringify({ content_snapshot: JSON.stringify({ caption: cap('2026-11-28', '20:30') }) }) }));
  const pub = { id: 3, queue_id: qLead.queue_id, draft_key: dr[0].draft_key, publication_status: 'PUBLISHED', published_at: '2026-11-28T12:00:00Z', raw_json: JSON.stringify({ fixture_ids: ids }) };
  const out = select('src/wf26/select-slots.js', { fixtures: fx, drafts: dr, queue: [qLead, ...children], pubs: [pub] });
  assert.deepStrictEqual(upcomingFor(out), []);
});

let failed = 0;
for (const [name, fn] of tests) { try { fn(); console.log('PASS', name); } catch (e) { failed++; console.log('FAIL', name, '\n   ', e.message.split('\n')[0]); } }
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
