// WF-09 "Keep Changed Records": write only new/changed standings rows (2026-12-01, live-data-sync review fix 1).
// raw_json 'update' (provider refresh time) is ignored. One heartbeat row per competition/season/group is always written
// so max(last_synced_at) per group still means "provider table fetched at" (V2-03 Standings Planner relies on it).
const x = $('Normalize API Batch').first().json;
const stored = $input.all().map(i => i.json);
const r = keepChanged(x.records, stored, { key: 'standing_key',
  fields: ['competition_id', 'season_year', 'group_name', 'rank_position', 'team_id', 'team_name', 'played', 'wins', 'draws', 'losses', 'goals_for', 'goals_against', 'goal_difference', 'points', 'form', 'description', 'raw_json'],
  rawIgnore: ['update'], heartbeatGroup: s => [s.competition_id, s.season_year, s.group_name].join('|') });
return [{ json: { ...x, records: r.records, write_count: r.records.length, write_stats: r.stats } }];
