const selected=$('Load Selected Competition Seasons').all().map(i=>i.json).filter(r=>r.competition_id&&Number.isInteger(r.season_year)),enabled=new Set(selected.map(r=>String(r.competition_id)+'_'+r.season_year)),now=Date.now(),live=new Set(['1H','HT','2H','ET','BT','P','LIVE','INT','SUSP']);
const allEnabled=$('Read Stored Fixtures').all().map(i=>i.json).filter(r=>r.fixture_id&&enabled.has(String(r.competition_id)+'_'+Number(r.season_year)));
const rows=allEnabled.filter(r=>{const kick=Date.parse(r.kickoff_at),status=String(r.match_status??'').toUpperCase();let raw={};try{raw=JSON.parse(r.raw_json||'{}')}catch{}const rawKick=Date.parse(raw.fixture?.date);if(Number.isFinite(kick)&&Number.isFinite(rawKick)&&kick!==rawKick)return true;if(!Number.isFinite(rawKick))return true;if(['NS','TBD','TIMED',''].includes(status)&&kick>now+90*60000&&kick<=now+7*86400000)return !Number.isFinite(Date.parse(r.last_synced_at))||Date.parse(r.last_synced_at)<=now-6*3600000;if(status==='PST')return !Number.isFinite(Date.parse(r.last_synced_at))||Date.parse(r.last_synced_at)<=now-1*3600000;return Number.isFinite(kick)&&kick<=now+90*60000&&((!status&&kick>=now-48*3600000)||(live.has(status)&&kick>=now-86400000)||(kick>=now-6*3600000&&!['CANC','PST','ABD','AWD','WO'].includes(status)));}).sort((a,b)=>String(a.last_synced_at??'').localeCompare(String(b.last_synced_at??''))||String(a.fixture_id).localeCompare(String(b.fixture_id)));
// T03 (2026-11-28): refresh requests from WF-03/WF-04 come first (oldest first, max 20), whatever the stored kickoff
// date, so a fixture moved from far in the future to the next days is refreshed at once. Requests for fixtures that
// are not stored or not in an enabled season are marked SKIPPED by "Plan Request Completion".
const byId=new Map(allEnabled.map(r=>[String(r.fixture_id),r]));
const pending=$('Read Refresh Requests').all().map(i=>i.json).filter(q=>q&&q.id!=null&&q.request_status==='PENDING').sort((a,b)=>String(a.requested_at).localeCompare(String(b.requested_at)));
const requested=[],skippedRequests=[];
for(const q of pending){const row=byId.get(String(q.fixture_id));if(!row){skippedRequests.push(q.id);continue;}if(requested.length<20&&!requested.some(r=>String(r.fixture_id)===String(row.fixture_id)))requested.push(row);}
const requestedIds=new Set(requested.map(r=>String(r.fixture_id)));
const rest=rows.filter(r=>!requestedIds.has(String(r.fixture_id)));
const postponed=rest.filter(r=>String(r.match_status).toUpperCase()==='PST'),regular=rest.filter(r=>String(r.match_status).toUpperCase()!=='PST');
const batch=[...requested,...regular.slice(0,80-requested.length),...postponed.slice(0,20)].slice(0,100);
const chosen=new Set(batch.map(r=>r.fixture_id));batch.push(...rest.filter(r=>!chosen.has(r.fixture_id)).slice(0,100-batch.length));
const jobs=[];for(let i=0;i<batch.length;i+=20){const group=batch.slice(i,i+20);jobs.push({endpoint:'fixtures',query:{ids:group.map(r=>r.fixture_id).join('-')},expected_fixtures:group.map(r=>({fixture_id:String(r.fixture_id),row_id:r.id,competition_id:String(r.competition_id),season_year:Number(r.season_year),expected_snapshot_version:r.snapshot_version??null}))});}
const eligible=new Set([...rows.map(r=>String(r.fixture_id)),...requestedIds]).size;
return [{json:{jobs,selected_count:selected.length,eligible_count:eligible,batch_limit:100,deferred_count:Math.max(0,eligible-batch.length),requested_count:requested.length,requested_fixture_ids:[...requestedIds],skipped_request_ids:skippedRequests}}];
