// ===== V2-R1 "Emit Story Slide": WF-27 "Encode Story JPEG" output -> Task 2's slide item (standings_story, 1080x1920) =====
// Encode Story JPEG keeps only WF-27's fields (no queue_row_id), so the queue row is found by blob_key
// (V2R1_STORY_<queue_row_id>, set by Prepare Story Rows). Bytes come from its data_base64.
// WF-27 renders at fixed JPEG quality 88 (no quality loop in the Edit Image node): > 500 KB fails the slide.
const crypto = require('crypto');
const W = 1080, H = 1920, MAX_BYTES = 500000;
const queueRow = new Map($('Prepare Story Rows').all().map(i => i.json).filter(j => j && j.action === 'RENDER').map(j => [j.blob_key, j.queue_row_id]));

// Width/height from the first SOF marker; null if the buffer is not a JPEG.
const jpegSize = b => {
  if (!(b.length > 4 && b[0] === 0xff && b[1] === 0xd8)) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const mk = b[i + 1];
    if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
};

return $input.all().map(it => {
  const j = it.json;
  if (!queueRow.has(j.blob_key)) throw new Error('UNKNOWN_BLOB_KEY: ' + j.blob_key);
  const base = { queue_row_id: queueRow.get(j.blob_key), slide_no: 1 };
  const buf = Buffer.from(String(j.data_base64 || ''), 'base64');
  const size = jpegSize(buf);
  if (!size) return { json: { ...base, ok: false, error: 'NOT_JPEG' } };
  if (size.w !== W || size.h !== H) return { json: { ...base, ok: false, error: `BAD_JPEG_SIZE: ${size.w}x${size.h}` } };
  if (buf.length > MAX_BYTES) return { json: { ...base, ok: false, error: 'JPEG_TOO_LARGE: ' + buf.length } };
  return { json: { ...base, ok: true, template: 'standings_story', width: W, height: H, bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'), jpg_base64: buf.toString('base64') } };
});
