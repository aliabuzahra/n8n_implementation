// WF-C22 Pipeline Retention — plan. Decides which rows to delete. Mode: newest enabled 16_settings row
// PIPELINE_RETENTION_MODE (LIVE = the delete steps run; anything else / no row = DRY_RUN, report only). No archive (Ali, 2026-12-02).
// A fixture is old when it kicked off more than KEEP_DAYS ago. All rows reachable from an old fixture go together:
// changes, classifications, insights, drafts, content items (by fixture), then by draft key: media assets, queue,
// publications, approvals, final reviews, processing jobs, and media blobs (by media id).
// A chain is skipped when any queue row is PUBLISHING or holds an unexpired lock.
const all = n => { try { return $(n).all().map(i => i.json).filter(r => r && r.id != null); } catch (e) { return []; } };
const S = v => v == null ? '' : String(v);
const win = $('Compute Retention Window').first().json;
const now = Date.now();
const modeRow = all('Read Retention Mode').filter(r => r.setting_key === 'PIPELINE_RETENTION_MODE' && r.is_enabled !== false).sort((a, b) => Number(b.id) - Number(a.id))[0];
const mode = modeRow && String(modeRow.setting_value || '').trim().toUpperCase() === 'LIVE' ? 'LIVE' : 'DRY_RUN';
const fixtures = all('Read Fixtures In Band').filter(f => { const k = Date.parse(f.kickoff_at); return Number.isFinite(k) && k >= Date.parse(win.from_iso) && k < Date.parse(win.cutoff_iso); });
const oldFx = new Set(fixtures.map(f => S(f.fixture_id)));
const drafts = all('Read Drafts By Fixture').filter(d => oldFx.has(S(d.fixture_id)));
const fxOfDraft = new Map(drafts.map(d => [S(d.draft_key), S(d.fixture_id)]));
const media = all('Read Media By Draft').filter(m => fxOfDraft.has(S(m.draft_key)));
const fxOfMedia = new Map(media.map(m => [S(m.media_id), fxOfDraft.get(S(m.draft_key))]));
const byDraft = r => fxOfDraft.get(S(r.draft_key)) || fxOfMedia.get(S(r.media_id)) || '';
const tables = {
  '17_match_changes': all('Read Changes By Fixture').filter(r => oldFx.has(S(r.fixture_id))).map(r => [r, S(r.fixture_id)]),
  '18_match_classifications': all('Read Classifications By Fixture').filter(r => oldFx.has(S(r.fixture_id))).map(r => [r, S(r.fixture_id)]),
  '19_match_insights': all('Read Insights By Fixture').filter(r => oldFx.has(S(r.fixture_id))).map(r => [r, S(r.fixture_id)]),
  '20_ai_content_drafts': drafts.map(r => [r, S(r.fixture_id)]),
  '10_content_items': all('Read Content By Fixture').filter(r => oldFx.has(S(r.fixture_id))).map(r => [r, S(r.fixture_id)]),
  '11_media_assets': media.map(r => [r, byDraft(r)]),
  '12_publishing_queue': all('Read Queue By Draft').map(r => [r, byDraft(r)]).filter(x => x[1]),
  '13_publications': all('Read Publications By Draft').map(r => [r, byDraft(r)]).filter(x => x[1]),
  '23_approval_history': all('Read Approvals By Draft').map(r => [r, byDraft(r)]).filter(x => x[1]),
  '26_final_publication_reviews': all('Read Final Reviews By Draft').map(r => [r, byDraft(r)]).filter(x => x[1]),
  '22_processing_jobs': all('Read Jobs By Draft').map(r => [r, byDraft(r)]).filter(x => x[1]),
  '27_media_blob_cache': all('Read Blobs By Media').map(r => [r, fxOfMedia.get(S(r.media_id)) || '']).filter(x => x[1]),
};
const busy = new Map();
for (const [q, fid] of tables['12_publishing_queue']) {
  const lock = Date.parse(q.lock_expires_at || '');
  if (q.queue_status === 'PUBLISHING' || (Number.isFinite(lock) && lock > now)) busy.set(fid, [...(busy.get(fid) || []), S(q.queue_id)]);
}
const plan = {}, counts = {};
for (const [t, list] of Object.entries(tables)) {
  const seen = new Set();
  plan[t] = list.filter(([r, fid]) => !busy.has(fid) && !seen.has(r.id) && seen.add(r.id)).map(([r]) => Number(r.id));
  counts[t] = plan[t].length;
}
return [{ json: {
  mode, mode_setting_row: modeRow ? Number(modeRow.id) : null, keep_days: win.keep_days, cutoff_iso: win.cutoff_iso, from_iso: win.from_iso,
  old_fixtures: oldFx.size, skipped_busy: [...busy].map(([fixture_id, queue_ids]) => ({ fixture_id, queue_ids })),
  would_delete: counts, total_rows: Object.values(counts).reduce((a, b) => a + b, 0),
  row_ids: plan, deleted: 0,
} }];
