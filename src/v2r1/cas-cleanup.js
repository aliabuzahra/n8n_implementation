// ===== V2-R1 "CAS Cleanup": blobs written this run whose queue row did not take this run's render =====
// Runs after Insert Blobs and the CAS updates. Reads $('Plan Writes') (one item {blobs, updates}) and $('Re-read Rows')
// (V2_publish_queue rows re-read by id after the updates). A RENDERED row's blobs are kept only if its re-read shows
// status RENDERED, this run's render_key, and a rendered_media_json that names every one of those asset_keys (two runs
// rendering the same row give the same render_key; only the run whose URLs were written keeps its blobs). Otherwise
// (row superseded/changed between read and write, or another run won) its asset_keys are returned for deletion.
// Failed rows have no blobs, so nothing is deleted for them (Review Focus 4).
// Re-read Rows reads every selected row by id. If it returns no item for a row this run wrote (one update per selected
// row), the re-read is not trustworthy: throw REREAD_MISSING (run fails, nothing deleted; v2_media_cleanup.py removes
// blobs of rows that are really gone).
// Output: one item {asset_keys, lost:[{id, status, asset_keys}], summary}; asset_keys may be empty.
const plan = $('Plan Writes').first().json || {};
const reread = new Map($('Re-read Rows').all().map(i => i.json).filter(r => r && r.id != null).map(r => [String(r.id), r]));

const keysByRow = new Map();
for (const b of plan.blobs || []) {
  const k = String(b.queue_row_id);
  if (!keysByRow.has(k)) keysByRow.set(k, []);
  keysByRow.get(k).push(b.asset_key);
}
const mediaKeys = r => {
  try {
    const m = typeof r.rendered_media_json === 'string' ? JSON.parse(r.rendered_media_json || '[]') : (r.rendered_media_json || []);
    return new Set((Array.isArray(m) ? m : []).map(x => (String((x && x.url) || '').match(/\/webhook\/leaguesroundup-v2-media\?asset=([0-9a-f]{32})$/) || [])[1]).filter(Boolean));
  } catch (e) { return new Set(); }
};

const missing = (plan.updates || []).map(u => String(u.id)).filter(id => !reread.has(id));
if (missing.length) throw new Error('REREAD_MISSING: ' + missing.join(',') + ' - selected rows not returned by Re-read Rows; nothing deleted');

const asset_keys = [], lost = [];
let kept = 0;
for (const u of plan.updates || []) {
  const id = String(u.id), keys = keysByRow.get(id) || [];
  if (!keys.length) continue;
  const r = reread.get(id);
  const won = !!r && r.status === 'RENDERED' && r.render_key === u.data.render_key && (s => keys.every(k => s.has(k)))(mediaKeys(r));
  if (won) { kept++; continue; }
  asset_keys.push(...keys);
  lost.push({ id: u.id, status: r ? r.status : null, asset_keys: keys.length });
}
return [{ json: { asset_keys, lost, summary: { checked: kept + lost.length, kept, lost: lost.length, delete: asset_keys.length } } }];
