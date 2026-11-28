// Runs the replay node locally on the regression scenario: OLD must miss the regenerated draft, NEW must select it.
const { runNode } = require('./harness');
const fs = require('fs');
const FID = 1603081, STABLE = `DRAFT_INSIGHT_CLASS_PRE_MATCH_${FID}_INSTAGRAM_en`;
const cap = (d, t) => `A vs B | Kickoff: ${d} ${t} (UTC+3) | Venue: Alinma Stadium.`;
const nodes = {
  'Read Stored Fixtures': [{ id: 1, fixture_id: String(FID), competition_id: '307', match_status: 'NS', kickoff_at: '2026-11-29T17:30:00+00:00', venue_name: 'Alinma Stadium', home_team_name: 'A', away_team_name: 'B', raw_json: '{}' }],
  'Read AI Content Drafts': [{ id: 1987, draft_key: STABLE, fixture_id: FID, competition_id: 307, content_type: 'PRE_MATCH_ANALYSIS', platform: 'INSTAGRAM', language: 'en', media_type: 'IMAGE', generation_status: 'COMPLETED', approval_status: 'PENDING', content_version: 2, caption: cap('2026-11-29', '20:30') }],
  'Read Existing Queue': [{ id: 348, queue_id: `QUEUE_FINAL_FINAL_DAILY_UPCOMING_EN_${FID}_20261107`, draft_key: STABLE, queue_status: 'PUBLISHED', provider_container_id: 'X', details_json: JSON.stringify({ content_snapshot: JSON.stringify({ caption: cap('2026-11-07', '20:30') }) }) }],
  'Read Existing Publications': [],
};
const out = runNode('tests/replay-compact.js', nodes, '2026-11-28T21:00:00Z');
const at = out.report.find(r => r.at === '2026-11-29T15:00:00.000Z');
if (at.old_upcoming !== 0 || at.new_upcoming !== 1 || at.same) { console.log(JSON.stringify(at)); process.exit(1); }
console.log('replay node OK:', out.times, 'times,', out.times_with_differences, 'with differences; at 15:00Z old=0 new=1');
