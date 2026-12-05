const selected=$('Load Selected Competition Seasons').all().map(i=>i.json).filter(r=>r.competition_id&&Number.isInteger(r.season_year));
const now=Date.now();
const from=new Date(now-2*86400000).toISOString().slice(0,10);
const to=new Date(now+7*86400000).toISOString().slice(0,10);
// 2026-12-02: every 3 h fetch only seasons with a stored fixture in the window; all seasons once a day (03:00 KSA run)
// so newly scheduled fixtures still arrive within 24 h. Was 19 seasons x 8 runs = 152 calls/day.
const ksaHour=new Date(now+3*3600000).getUTCHours();
const fullPass=ksaHour===3;
const lo=now-2*86400000-6*3600000, hi=now+7*86400000+6*3600000;
const active=new Set();
for(const it of $('Read Existing Fixture IDs').all()){const f=it.json;if(!f)continue;const k=Date.parse(f.kickoff_at);if(Number.isFinite(k)&&k>=lo&&k<=hi)active.add(String(f.competition_id)+'_'+Number(f.season_year));}
const chosen=selected.filter(r=>fullPass||active.has(String(r.competition_id)+'_'+r.season_year));
// Fixtures only inside the rolling date window. Do not request the full-season /teams list
// (that caused an OOM upsert for Friendlies 10_2026). Team rows are derived from these fixtures.
return [{json:{
  jobs:chosen.map(r=>({
    endpoint:'fixtures',
    query:{league:r.competition_id,season:r.season_year,from,to,timezone:'Asia/Riyadh'},
    competition_id:r.competition_id,
    season_year:r.season_year
  })),
  selected_count:selected.length,
  eligible_count:chosen.length,
  batch_limit:selected.length,
  window_from:from,
  window_to:to,
  gate:{full_pass:fullPass,ksa_hour:ksaHour,seasons_fetched:chosen.length,seasons_skipped:selected.length-chosen.length}
}}];
