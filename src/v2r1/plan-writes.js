// ===== V2-R1 "Plan Writes": slide items -> V2_media_blobs rows to insert + CAS updates of V2_publish_queue =====
// Input: $input.all() = every slide item of this run. Task 7 merges the outputs of all render branches (Render Cards,
// Render Upcoming Story, Emit Story Slide, and the failure output of Story Rows Ready?) into this node's one input.
// Slide item: {queue_row_id, slide_no, ok:true, template, width, height, bytes, sha256, jpg_base64}
//          or {queue_row_id, slide_no, ok:false, error}. Extra fields (model, action) are never persisted.
// Node code = sha256.js + this file.
// Rows: $('Select Rows') items. Asset keys: $('Generate Key Pool') items (n8n Crypto node, one per Select Rows item:
// the Select Rows item + key_pool = 640 random hex); slide n's asset_key = key_pool.slice(32*(n-1), 32*n), so at most
// 20 slides per row. Output: one item {blobs, updates, summary}.
// Per row:
//   all slides ok, numbered 1..n (n = payload slides for a card, 1 for a story), each with the right size, <= 500 KB,
//   bytes and sha256 matching the decoded JPEG, a key pool of >= 32*n lowercase hex -> one blob per slide and one update
//   status RENDERED / RENDERED_V2R1, rendered_media_json [{url, sha256, width, height, slide_no}] by slide_no,
//   media_sha256 = slide 1, render_key = v2r1:<publish_key>:<first 16 hex of sha256(slide hashes joined by ',')>.
//   otherwise (incl. > 20 slides: TOO_MANY_SLIDES; missing, short or non-hex pool: KEY_POOL_MISSING) -> no blobs;
//   update last_error (<= 500 chars) and render_attempts + 1; at 3 or more also status FAILED / RENDER_FAILED.
//   One row failing never stops the other rows.
// Every update is a CAS: {id, expected_status, expected_updated_at, data}; the write must match id + status + updated_at.
// A slide item for a row that is not in Select Rows throws (wiring bug, not a row failure).
const MEDIA_BASE = 'https://vmi3593541.contaboserver.net/webhook/leaguesroundup-v2-media?asset='; // V2-M1: + <asset_key>
const MAX_BYTES = 500000, MAX_RENDER_ATTEMPTS = 3, MAX_ERROR = 500, MAX_SLIDES = 20, KEY_HEX = 32;
const SIZE = { card: [1080, 1350], upcoming_story: [1080, 1920], standings_story: [1080, 1920] };
const sha256 = buf => sha256Hex(buf);
const nowIso = new Date().toISOString();

const rows = $('Select Rows').all().map(i => i.json).filter(r => r && r.queue_row_id != null);
const byRow = new Map(rows.map(r => [String(r.queue_row_id), []]));
const pools = new Map();
for (const p of $('Generate Key Pool').all().map(i => i.json)) {
  if (!p || p.queue_row_id == null) continue;
  const k = String(p.queue_row_id);
  pools.set(k, pools.has(k) ? null : p.key_pool); // two pools for one row: ambiguous -> treated as missing
}
for (const s of $input.all().map(i => i.json)) {
  if (!s || s.queue_row_id == null) continue;
  const k = String(s.queue_row_id);
  if (!byRow.has(k)) throw new Error('UNKNOWN_QUEUE_ROW: ' + k);
  byRow.get(k).push(s);
}

// Returns {errors:[...]} or {slides:[{slide, buf, asset_key}]} for one row.
const check = (q, items) => {
  if (!items.length) return { errors: ['NO_RENDER_OUTPUT'] };
  items = items.slice().sort((a, b) => Number(a.slide_no) - Number(b.slide_no));
  const failed = items.filter(s => s.ok !== true).map(s => `slide ${s.slide_no}: ${s.error || 'failed'}`);
  if (failed.length) return { errors: failed };
  const n = q.kind === 'card' ? (Array.isArray(q.slides) ? q.slides.length : items.length) : 1;
  const nos = items.map(s => Number(s.slide_no));
  if (nos.length !== n || nos.some((no, i) => no !== i + 1)) return { errors: [`MISSING_SLIDES: got [${nos.join(',')}], expected 1-${n}`] };
  if (n > MAX_SLIDES) return { errors: [`TOO_MANY_SLIDES: ${n} > ${MAX_SLIDES}`] };
  const [w, h] = SIZE[q.kind] || [];
  const errors = [], slides = [];
  for (const s of items) {
    const buf = Buffer.from(String(s.jpg_base64 || ''), 'base64');
    const bad = m => errors.push(`slide ${s.slide_no}: BAD_SLIDE: ${m}`);
    if (Number(s.width) !== w || Number(s.height) !== h) bad(`size ${s.width}x${s.height}, expected ${w}x${h}`);
    else if (buf.length > MAX_BYTES) bad(`${buf.length} bytes > ${MAX_BYTES}`);
    else if (Number(s.bytes) !== buf.length) bad(`bytes ${s.bytes} != ${buf.length}`);
    else if (String(s.sha256) !== sha256(buf)) bad('sha256 mismatch');
    else slides.push({ slide: s, buf });
  }
  if (errors.length) return { errors };
  const pool = pools.get(String(q.queue_row_id));
  if (typeof pool !== 'string' || pool.length < KEY_HEX * n || !/^[0-9a-f]+$/.test(pool)) return { errors: ['KEY_POOL_MISSING'] };
  return { slides: slides.map(x => { const no = Number(x.slide.slide_no); return { ...x, asset_key: pool.slice(KEY_HEX * (no - 1), KEY_HEX * no) }; }) };
};

const blobs = [], updates = [], outcomes = [];
for (const q of rows) {
  const r = check(q, byRow.get(String(q.queue_row_id)));
  const cas = { id: q.queue_row_id, expected_status: q.status, expected_updated_at: q.updated_at };
  if (r.errors) {
    const attempts = (Number(q.render_attempts) || 0) + 1;
    const data = { last_error: r.errors.join('; ').slice(0, MAX_ERROR), render_attempts: attempts };
    if (attempts >= MAX_RENDER_ATTEMPTS) Object.assign(data, { status: 'FAILED', status_reason: 'RENDER_FAILED' });
    data.updated_at = nowIso;
    updates.push({ ...cas, data });
    outcomes.push({ id: q.queue_row_id, outcome: data.status === 'FAILED' ? 'FAILED' : 'RENDER_ERROR', render_attempts: attempts, error: data.last_error });
    continue;
  }
  const media = [];
  for (const { slide: s, buf, asset_key } of r.slides) {
    blobs.push({
      asset_key, queue_row_id: q.queue_row_id, publish_key: q.publish_key, slide_no: Number(s.slide_no), sha256: s.sha256,
      width: Number(s.width), height: Number(s.height), bytes: buf.length, data_base64: s.jpg_base64, template: s.template,
      created_at: nowIso, is_test: q.is_test === true,
    });
    media.push({ url: MEDIA_BASE + asset_key, sha256: s.sha256, width: Number(s.width), height: Number(s.height), slide_no: Number(s.slide_no) });
  }
  const renderKey = 'v2r1:' + q.publish_key + ':' + sha256(media.map(m => m.sha256).join(',')).slice(0, 16);
  updates.push({ ...cas, data: {
    status: 'RENDERED', status_reason: 'RENDERED_V2R1', rendered_media_json: JSON.stringify(media), media_sha256: media[0].sha256,
    render_key: renderKey, last_error: '', updated_at: nowIso,
  } });
  outcomes.push({ id: q.queue_row_id, outcome: 'RENDERED', slides: media.length, render_key: renderKey });
}

const summary = {
  at: nowIso, selected: rows.length,
  rendered: outcomes.filter(o => o.outcome === 'RENDERED').length,
  failed: outcomes.filter(o => o.outcome !== 'RENDERED').length,
  failed_final: outcomes.filter(o => o.outcome === 'FAILED').length,
  blobs: blobs.length, rows: outcomes,
};
return [{ json: { blobs, updates, summary } }];
