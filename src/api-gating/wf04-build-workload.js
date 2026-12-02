// WF-04 Build API Workload (2026-12-02: call fixtures?live=all only when it can find something).
// Calls when a selected fixture is live, or kicked off between 3 h ago and 15 min from now; plus one safety call
// per hour (the :00 run) so a fixture missing from 04_fixtures is still discovered. Was 288 calls/day.
const selected=$('Load Selected Competition Seasons').all().map(i=>i.json).filter(r=>r.competition_id&&Number.isInteger(r.season_year));
const enabled=new Set(selected.map(r=>String(r.competition_id)+'_'+r.season_year));
const LIVE=['1H','HT','2H','ET','BT','P','LIVE','INT','SUSP'];
const now=Date.now();
const fixtures=$('Read Existing Fixture IDs').all().map(i=>i.json).filter(f=>f&&enabled.has(String(f.competition_id)+'_'+Number(f.season_year)));
const near=fixtures.filter(f=>{const st=String(f.match_status||'').toUpperCase();const k=Date.parse(f.kickoff_at);return LIVE.includes(st)||(Number.isFinite(k)&&k>=now-180*60000&&k<=now+15*60000);});
const hourly=new Date(now).getUTCMinutes()<5;
const call=selected.length>0&&(near.length>0||hourly);
return [{json:{jobs:call?[{endpoint:'fixtures',query:{live:'all'}}]:[],selected_count:selected.length,eligible_count:call?1:0,batch_limit:1,
  gate:{call,reason:!selected.length?'NO_SELECTION':near.length?'FIXTURES_LIVE_OR_NEAR':hourly?'HOURLY_SAFETY':'NOTHING_LIVE',near_fixtures:near.length}}}];
