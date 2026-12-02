// 2026-12-02: standings only for competitions with a fixture that kicked off in the last 10 h and has finished
// (WF-09 runs every 3 h, so every finished match is seen by >= 3 runs); all seasons once a day (03:30 KSA run).
// Was 13 seasons x 8 runs = 104 calls/day.
const selected=$('Load Selected Competition Seasons').all().map(i=>i.json).filter(r=>r.competition_id&&Number.isInteger(r.season_year));
const now=Date.now();
const fullPass=new Date(now+3*3600000).getUTCHours()===3;
const finished=new Set();
for(const it of $('Read Recently Kicked Off Fixtures').all()){const f=it.json;if(!f||f.fixture_id==null)continue;const k=Date.parse(f.kickoff_at);
  if(['FT','AET','PEN','AWD','WO'].includes(String(f.match_status||'').toUpperCase())&&Number.isFinite(k)&&k>=now-10*3600000&&k<=now)finished.add(String(f.competition_id)+'_'+Number(f.season_year));}
const eligible=selected.filter(r=>r.coverage?.standings===true);
const chosen=eligible.filter(r=>fullPass||finished.has(String(r.competition_id)+'_'+r.season_year));
return [{json:{jobs:chosen.map(r=>({endpoint:'standings',query:{league:r.competition_id,season:r.season_year},competition_id:r.competition_id,season_year:r.season_year})),selected_count:selected.length,eligible_count:selected.length,batch_limit:selected.length,
  gate:{full_pass:fullPass,seasons_fetched:chosen.length,seasons_with_standings:eligible.length}}}];
