const workload=$('Build API Workload').first().json;
const requests=$input.all().map(i=>i.json).filter(r=>r.api_ok===true);
if(workload.jobs.length&&requests.length!==workload.jobs.length)throw new Error('API batch did not complete all jobs');
for(const r of requests){
  if(r.has_more_pages)throw new Error('Pagination required; refusing partial synchronization');
  if(!Array.isArray(r.api_response?.response))throw new Error('Invalid API response array');
}
const selected=$('Load Selected Competition Seasons').all().map(i=>i.json).filter(r=>r.competition_id);
const selectedKeys=new Set(selected.map(r=>String(r.competition_id)+'_'+Number(r.season_year)));
const records=new Map(),teams=new Map();
function fixtureRow(r){
  if(!r.fixture?.id||!r.league?.id||!r.teams?.home?.id||!r.teams?.away?.id||!Number.isInteger(Number(r.league.season))||!Number.isFinite(Date.parse(r.fixture.date)))throw new Error('Invalid fixture identity/date');
  const num=v=>v===null||v===undefined?null:Number(v);
  return {fixture_id:String(r.fixture.id),competition_id:String(r.league.id),season_year:Number(r.league.season),home_team_id:String(r.teams.home.id),home_team_name:String(r.teams.home.name??''),away_team_id:String(r.teams.away.id),away_team_name:String(r.teams.away.name??''),kickoff_at:r.fixture.date,timezone:String(r.fixture.timezone??'UTC'),match_status:String(r.fixture.status?.short??''),elapsed_minutes:num(r.fixture.status?.elapsed),home_goals:num(r.goals?.home),away_goals:num(r.goals?.away),venue_id:r.fixture.venue?.id==null?null:String(r.fixture.venue.id),venue_name:String(r.fixture.venue?.name??''),last_synced_at:new Date().toISOString(),raw_json:JSON.stringify(r)};
}
function teamFromFixture(t){
  if(!t?.id||!t.name)throw new Error('Invalid fixture team identity');
  return {team_id:String(t.id),team_name:String(t.name),logo_url:String(t.logo??''),source:'API-Football',last_synced_at:new Date().toISOString(),raw_json:JSON.stringify(t)};
}
for(const request of requests){
  if(request.endpoint==='teams')continue;
  for(const r of request.api_response.response){
    const key=String(r.league?.id)+'_'+Number(r.league?.season);
    if(!selectedKeys.has(key))throw new Error('Provider returned an unselected competition season');
    const row=fixtureRow(r);
    records.set(row.fixture_id,row);
    for(const side of [r.teams.home,r.teams.away]){
      const team=teamFromFixture(side);
      if(!teams.has(team.team_id))teams.set(team.team_id,team);
    }
  }
}
// T03 (2026-11-28): WF-05 is the only writer of existing 04_fixtures rows. WF-03 inserts NEW fixtures only (it is the
// only inserter, and its runs cannot overlap), and files a refresh request when a known fixture's provider kickoff,
// status or venue differs from the stored authoritative snapshot (raw_json). WF-05 processes requests first.
// T03 discovery planner (WF-03 / WF-04). Pure function: provider rows + stored rows -> what to insert / request.
// Never produces a write to an existing 04_fixtures row; WF-05 is the only writer of existing rows.
function planDiscovery(providerRows, storedRows, source, nowIso) {
  const stored = new Map();
  for (const s of storedRows) if (s && s.fixture_id != null) stored.set(String(s.fixture_id), s);
  const norm = v => String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  const inserts = [], requests = [];
  const seen = new Set();
  for (const p of providerRows) {
    const id = String(p.fixture_id);
    if (seen.has(id)) continue;
    seen.add(id);
    const s = stored.get(id);
    if (!s) { inserts.push(p); continue; }
    let raw = {};
    try { raw = JSON.parse(s.raw_json || '{}'); } catch {}
    const storedKick = Date.parse(raw.fixture?.date || s.kickoff_at);
    const provKick = Date.parse(p.kickoff_at);
    const reasons = [];
    if (Number.isFinite(provKick) && provKick !== storedKick) reasons.push('KICKOFF');
    const ps = String(p.match_status || '').toUpperCase(), ss = String(raw.fixture?.status?.short ?? s.match_status ?? '').toUpperCase();
    if (ps && ps !== ss) reasons.push('STATUS');
    const pv = norm(p.venue_name), sv = norm(raw.fixture?.venue?.name ?? s.venue_name);
    if (pv && pv !== sv) reasons.push('VENUE');
    if (!reasons.length) continue;
    requests.push({
      fixture_id: id, competition_id: String(p.competition_id), season_year: Number(p.season_year),
      reason: reasons.join(','), provider_kickoff_at: String(p.kickoff_at ?? ''), stored_kickoff_at: Number.isFinite(storedKick) ? new Date(storedKick).toISOString() : '',
      requested_by: source, requested_at: nowIso, request_status: 'PENDING',
    });
  }
  return { inserts, requests, discovered_count: seen.size };
}
const plan=planDiscovery([...records.values()],$('Read Existing Fixture IDs').all().map(i=>i.json),'WF-03',new Date().toISOString());
return [{json:{discovered_count:plan.discovered_count,records:plan.inserts,refresh_requests:plan.requests,teams:[...teams.values()],request_count:requests.length,record_count:plan.inserts.length,refresh_request_count:plan.requests.length,team_count:teams.size,selected_count:workload.selected_count,eligible_count:workload.eligible_count,batch_limit:workload.batch_limit,window_from:workload.window_from,window_to:workload.window_to,teams_source:'windowed_fixtures'}}];
