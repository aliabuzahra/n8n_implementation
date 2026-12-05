// T03: after every fixture update of this run is confirmed, close the refresh requests it served.
// CAS on (id, requested_at, PENDING): a request re-submitted meanwhile has a newer requested_at and stays PENDING.
const w=$('Build API Workload').first().json;
const saved=new Set($('Normalize API Batch').first().json.records.map(r=>String(r.fixture_id)));
const skipped=new Set((w.skipped_request_ids||[]).map(String));
const stamp=new Date().toISOString();
return $('Read Refresh Requests').all().map(i=>i.json).filter(q=>q&&q.id!=null&&q.request_status==='PENDING').flatMap(q=>{
  const status=saved.has(String(q.fixture_id))?'DONE':skipped.has(String(q.id))?'SKIPPED':null;
  return status?[{json:{row_id:q.id,expected_requested_at:q.requested_at,request_status:status,completed_at:stamp,completed_by_execution:String($execution.id)}}]:[];
});
