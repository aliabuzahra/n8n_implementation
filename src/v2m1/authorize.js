// ===== V2-M1 "Authorize Delivery": serve the blob only if it is intact and its queue row is alive =====
// Reads $('Read One Blob') (V2_media_blobs rows for the key) and $('Read Queue Row') (V2_publish_queue rows).
// Output {serve:true, jpg_base64, sha256} or {serve:false} (no reason, so a caller learns nothing).
// Serves only when: exactly one blob row, exactly one queue row with id = blob.queue_row_id, that row is not
// SUPERSEDED/EXPIRED/CANCELLED/FAILED, and SHA256 of the decoded bytes equals the stored sha256.
const sha256Hex = buf => require('crypto').createHash('sha256').update(buf).digest('hex'); // swappable
const rows = (name, col) => { try { return $(name).all().map(i => i.json).filter(r => r && r[col] != null && r[col] !== ''); } catch (e) { return []; } };
const deny = () => [{ json: { serve: false } }];

const blobs = rows('Read One Blob', 'asset_key');
if (blobs.length !== 1) return deny();
const blob = blobs[0];
if (!/^[0-9a-f]{32}$/.test(String(blob.asset_key))) return deny();
const b64 = blob.data_base64;
if (typeof b64 !== 'string' || !b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return deny();
const stored = String(blob.sha256 || '').toLowerCase();
if (!/^[0-9a-f]{64}$/.test(stored)) return deny();

const queue = rows('Read Queue Row', 'id').filter(r => String(r.id) === String(blob.queue_row_id));
if (queue.length !== 1) return deny();
if (['SUPERSEDED', 'EXPIRED', 'CANCELLED', 'FAILED'].includes(String(queue[0].status).toUpperCase())) return deny();

const buf = Buffer.from(b64, 'base64');
if (!buf.length || buf.toString('base64') !== b64) return deny();
if (sha256Hex(buf) !== stored) return deny();
return [{ json: { serve: true, jpg_base64: b64, sha256: stored } }];
