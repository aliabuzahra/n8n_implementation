// ===== V2-R1 "Render Story Errors" / "Encode Story Errors": error output of a copied WF-27 node -> failed slide items =====
// Render Standings Story (Edit Image) and Encode Story JPEG (Code) run with onError continueErrorOutput, so one bad story
// does not stop the run. Each error item becomes {queue_row_id, slide_no: 1, ok: false, error} for Collect Slides.
// The row comes from the item's queue_row_id, else its blob_key (V2R1_STORY_<queue_row_id>, from Prepare Story Rows).
// An item with neither (n8n may pass only {error}, e.g. when a Code node throws) cannot be tied to one story, so every
// RENDER row of Prepare Story Rows fails (Plan Writes fails a row that has any failed slide).
const renderRows = $('Prepare Story Rows').all().map(i => i.json).filter(j => j && j.action === 'RENDER');
const byBlob = new Map(renderRows.map(j => [j.blob_key, j.queue_row_id]));
const out = [];
for (const it of $input.all()) {
  const j = (it && it.json) || {};
  const e = j.error;
  const error = 'STORY_RENDER_FAILED: ' + String((e && typeof e === 'object' ? e.message : e) || 'unknown').slice(0, 300);
  const id = j.queue_row_id != null ? j.queue_row_id : byBlob.get(j.blob_key);
  for (const q of id != null ? [id] : renderRows.map(r => r.queue_row_id)) out.push({ json: { queue_row_id: q, slide_no: 1, ok: false, error } });
}
return out;
