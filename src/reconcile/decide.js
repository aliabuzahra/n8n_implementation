// Decide each UNKNOWN row from provider evidence only. Never guesses: a post is PUBLISHED only on an exact
// match (media id returned by Instagram, or the exact caption that was sent) inside the container's lifetime window.
// "Not published" is concluded only when publication was impossible (no container) or Instagram reports the
// container unpublished (FINISHED / EXPIRED / ERROR) AND no post in the window matches.
const plan=$('Plan Reconciliation Batch').first().json;
const now=Date.now(),stamp=new Date(now).toISOString(),MIN_AGE=20*60000;
const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
const lc=s=>norm(s).toLowerCase();
// --- Instagram media pages (fail closed if any page errored or pagination did not finish) ---
let pages=[];try{pages=$('Read Instagram Media Window').all().map(i=>i.json);}catch(e){pages=[];}
const mediaErr=pages.find(p=>p.error)||(!pages.length?{message:'NO_MEDIA_RESPONSE'}:null);
const lastPage=pages[pages.length-1]||{};
const mediaComplete=!mediaErr&&!lastPage.paging?.next;
const media=[];const seen=new Set();
for(const p of pages)for(const m of (Array.isArray(p.data)?p.data:[])){if(m&&m.id&&!seen.has(String(m.id))){seen.add(String(m.id));media.push(m);}}
// --- media already linked to a publication / published queue row are never reused ---
const pubs=$('Read Publications').all().map(i=>i.json).filter(r=>r&&r.id!=null);
const linked=new Set(pubs.filter(p=>p.publication_status==='PUBLISHED').map(p=>String(p.platform_post_id||'')).filter(Boolean));
const pubIds=new Set(pubs.map(p=>String(p.publication_id||'')));
// --- container status reads (paired by order with Emit Container Checks) ---
let checks=[],statuses=[];
try{checks=$('Emit Container Checks').all().map(i=>i.json);statuses=$('Read Container Status (Live)').all().map(i=>i.json);}catch(e){}
const statusByRow=new Map();
checks.forEach((c,i)=>{if(c&&c.row_id!=null){const s=statuses[i]||{};const ok=!s.error&&String(s.id||'')===String(c.container_id);statusByRow.set(Number(c.row_id),{container_id:c.container_id,verified:ok,status_code:ok?String(s.status_code||''):'',raw:ok?{status_code:s.status_code,status:String(s.status||'').slice(0,200)}:{error:s.error||s}});}});
const teamsFrom=h=>{const t=String(h||'').replace(/^[^:]*:\s*/,'');let m=t.match(/^(.+?)\s+\d+\s*-\s*\d+\s+(.+)$/)||t.match(/^(.+?)\s+vs\.?\s+(.+)$/i);return m?[lc(m[1]),lc(m[2])].filter(x=>x.length>=3):[];};
const rowsById=new Map($('Read Unknown Queue').all().map(i=>i.json).filter(r=>r&&r.id!=null).map(r=>[Number(r.id),r]));
const obj=v=>{try{return typeof v==='string'?JSON.parse(v||'{}'):(v??{});}catch{return {};}};
const decisions=[];
for(const c of plan.candidates||[]){
  const row=rowsById.get(Number(c.row_id));if(!row)continue;
  const inWindow=m=>{const t=Date.parse(m.timestamp||'');return Number.isFinite(t)&&t>=c.window_lo&&t<=c.window_hi;};
  const wantType=c.is_carousel?'CAROUSEL_ALBUM':'IMAGE';
  const pool=media.filter(m=>inWindow(m)&&!linked.has(String(m.id)));
  const direct=c.direct_media_id?pool.filter(m=>String(m.id)===c.direct_media_id):[];
  const exact=c.expected_caption?pool.filter(m=>norm(m.caption)===norm(c.expected_caption)):[];
  const strong=[...new Map([...direct,...exact].filter(m=>String(m.media_type||'')===wantType).map(m=>[String(m.id),m])).values()];
  const teams=teamsFrom(c.headline);
  const weak=teams.length===2?pool.filter(m=>{const cap=lc(m.caption);return cap.includes(teams[0])&&cap.includes(teams[1]);}):[];
  const st=statusByRow.get(Number(c.row_id));
  const ev={checked_at:stamp,window:[new Date(c.window_lo).toISOString(),new Date(c.window_hi).toISOString()],media_scanned:media.length,media_complete:mediaComplete,strong_matches:strong.map(m=>m.id),weak_matches:weak.map(m=>({id:m.id,timestamp:m.timestamp,permalink:m.permalink})).slice(0,5),container:st||null,expected_caption_known:!!c.expected_caption,direct_media_id:c.direct_media_id||null};
  let decision,reason;
  if(!mediaComplete){decision='RECHECK';reason='MEDIA_LIST_INCOMPLETE';}
  else if(strong.length===1){
    const m=strong[0];decision='PUBLISHED';reason=direct.length?'PROVIDER_MEDIA_ID_IN_WINDOW':'EXACT_CAPTION_IN_WINDOW';
  }
  else if(strong.length>1){decision='MANUAL_REVIEW';reason='MULTIPLE_EXACT_MATCHES';}
  else if(now-c.last_activity_ms<MIN_AGE){decision='RECHECK';reason='ATTEMPT_TOO_RECENT';}
  else if(weak.length){decision='MANUAL_REVIEW';reason='TEAM_NAME_MATCH_ONLY';}
  else if(!c.is_carousel&&!c.any_container_evidence){decision='NOT_PUBLISHED';reason='NO_CONTAINER_EVER_CREATED';}
  else if(c.is_carousel&&!c.parent_known){decision='MANUAL_REVIEW';reason='CAROUSEL_PARENT_UNKNOWN';}
  else if(!st||!st.verified){decision='RECHECK';reason='CONTAINER_STATUS_UNAVAILABLE';}
  else if(st.status_code==='PUBLISHED'){decision='MANUAL_REVIEW';reason='CONTAINER_PUBLISHED_POST_NOT_MATCHED';}
  else if(['FINISHED','EXPIRED','ERROR'].includes(st.status_code)){decision='NOT_PUBLISHED';reason='CONTAINER_'+st.status_code+'_NO_MATCHING_POST';}
  else {decision='RECHECK';reason='CONTAINER_'+(st.status_code||'UNKNOWN');}
  decisions.push({row_id:row.id,queue_id:row.queue_id,decision,reason,evidence:ev,_c:c,_row:row,_strong:strong,_direct:direct,_st:st});
}
// A post can belong to one queue row only: if two rows claim the same media, neither is auto-resolved.
const use=new Map();for(const d of decisions)if(d.decision==='PUBLISHED'){const id=String(d._strong[0].id);use.set(id,(use.get(id)||0)+1);}
for(const d of decisions)if(d.decision==='PUBLISHED'&&use.get(String(d._strong[0].id))>1){d.decision='MANUAL_REVIEW';d.reason='MEDIA_MATCHED_BY_SEVERAL_ROWS';}
// 2026-12-03: a carousel that was never published is re-queued WITHOUT containers, lead and slides alike. Reusing
// the failed attempt's child containers made the retry carousel fail (Copa del Rey, 1 Dec 23:20Z: parent ERROR), and
// slides left holding old containers are skipped by WF-26 (it only builds containers for QUEUED rows without one).
let queuedRows=[];try{queuedRows=$('Read Queued Rows').all().map(i=>i.json).filter(r=>r&&r.id!=null&&r.queue_status==='QUEUED');}catch(e){}
// Slides that are already part of a published carousel (same queue-id family) are never touched.
const publishedQueueIds=new Set();
for(const p of pubs){if(p.publication_status!=='PUBLISHED')continue;publishedQueueIds.add(String(p.queue_id||''));const m=String(p.queue_id||'').match(/^(QUEUE_.+_)(\d+)(_[A-Z0-9]+)$/);if(!m)continue;for(const f of (obj(p.raw_json).fixture_ids||[]))publishedQueueIds.add(m[1]+f+m[3]);}
for(const d of decisions){
  const c=d._c,row=d._row,strong=d._strong,direct=d._direct,st=d._st,decision=d.decision,reason=d.reason,ev=d.evidence;let write=null;
  const dj=obj(row.details_json);
  const rec={at:stamp,decision,reason,evidence:ev,previous_last_error:row.last_error||''};
  if(decision==='PUBLISHED'){
    const m=strong[0];
    const live={published_at:String(m.timestamp),verified_at:stamp,container_id:c.published_container_id||c.row_container_id,platform_post_id:String(m.id),permalink:String(m.permalink||''),media_type:String(m.media_type||''),reconciled:true,...(c.is_carousel?{children:String(dj.publish_attempt?.children||'')}:{})};
    write={row_id:row.id,expected_status:'UNKNOWN',expected_updated_at:row.updated_at,queue_status:'PUBLISHED',provider_container_id:String(row.provider_container_id||''),provider_request_id:String(m.id),published_at:String(m.timestamp),last_error:'',details_json:JSON.stringify({...dj,reconciliation:{...rec,media_id:String(m.id)},live_publish:live}),updated_at:stamp,
      publication:pubIds.has('PUB_'+row.queue_id)?null:{publication_id:'PUB_'+row.queue_id,queue_id:row.queue_id,content_id:row.content_id,media_id:row.media_id,platform:'INSTAGRAM',account_id:row.account_id,platform_post_id:String(m.id),platform_post_url:String(m.permalink||''),publication_status:'PUBLISHED',published_at:String(m.timestamp),verified_at:stamp,error_message:'',created_at:stamp,raw_json:JSON.stringify({reconciled:true,reason,queue_row_id:row.id,media_type:m.media_type,timestamp:m.timestamp,container_id:live.container_id,children:live.children||null}),draft_key:row.draft_key,idempotency_key:row.idempotency_key,provider_request_id:String(m.id)}};
  } else if(decision==='NOT_PUBLISHED'){
    // Same container may be reused only while Instagram still reports it FINISHED and it is under 23h old (24h lifetime). A carousel lead keeps
    // its own child container; the abandoned parent stays only as evidence.
    const keep=!c.is_carousel&&st&&st.status_code==='FINISHED'&&c.container_created_ms&&now-c.container_created_ms<23*3600000?String(row.provider_container_id||''):'';
    write={row_id:row.id,expected_status:'UNKNOWN',expected_updated_at:row.updated_at,queue_status:'QUEUED',provider_container_id:keep,provider_request_id:'',published_at:null,last_error:'RECONCILED_NOT_PUBLISHED '+reason,details_json:JSON.stringify({...dj,reconciliation:rec}),updated_at:stamp,publication:null};
    if(c.is_carousel){
      const kids=String(dj.publish_attempt?.children||'').split(',').map(x=>x.trim()).filter(Boolean);
      d.sibling_writes=queuedRows.filter(q=>Number(q.id)!==Number(row.id)&&kids.includes(String(q.provider_container_id||'').trim())&&!publishedQueueIds.has(String(q.queue_id))).map(q=>{const qdj=obj(q.details_json);
        return {row_id:q.id,expected_status:'QUEUED',expected_updated_at:q.updated_at,queue_status:'QUEUED',provider_container_id:'',provider_request_id:'',published_at:null,last_error:'RECONCILED_SIBLING_CONTAINER_CLEARED',
          details_json:JSON.stringify({...qdj,reconciliation_sibling_reset:{at:stamp,lead_queue_id:row.queue_id,old_container_id:String(q.provider_container_id||''),reason}}),updated_at:stamp,publication:null};});
    }
  } else if(decision==='MANUAL_REVIEW'&&c.prior_decision!=='MANUAL_REVIEW'){
    write={row_id:row.id,expected_status:'UNKNOWN',expected_updated_at:row.updated_at,queue_status:'UNKNOWN',provider_container_id:String(row.provider_container_id||''),provider_request_id:String(row.provider_request_id||''),published_at:null,last_error:'RECONCILIATION_MANUAL_REVIEW '+reason,details_json:JSON.stringify({...dj,reconciliation:rec}),updated_at:stamp,publication:null};
  }
  d.write=write;d.write_planned=!!write;d.sibling_resets=(d.sibling_writes||[]).map(w=>w.row_id);delete d._c;delete d._row;delete d._strong;delete d._direct;delete d._st;
}
const summary={};for(const d of decisions)summary[d.decision+':'+d.reason]=(summary[d.decision+':'+d.reason]||0)+1;
return [{json:{mode:plan.mode,checked_at:stamp,unknown_total:plan.unknown_total,batch:decisions.length,media_scanned:media.length,media_complete:mediaComplete,media_error:mediaErr||null,summary,decisions:decisions.map(({write,sibling_writes,...d})=>d),writes:plan.mode==='LIVE'?decisions.flatMap(d=>[...(d.write?[d.write]:[]),...(d.sibling_writes||[])]):[],writes_suppressed_in_audit:plan.mode==='LIVE'?0:decisions.reduce((n,d)=>n+(d.write?1:0)+(d.sibling_writes||[]).length,0)}}];
