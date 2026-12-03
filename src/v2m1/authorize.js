// ===== V2-M1 "Authorize Delivery": serve the blob only if it is intact and its queue row is alive =====
// Node code = sha256.js + this file.
// Reads $('Validate Key') (the requested key), $('Read One Blob') (V2_media_blobs rows for the key) and
// $('Read Queue Row') (V2_publish_queue rows).
// Output {serve:true, jpg_base64, sha256} or {serve:false} (no reason, so a caller learns nothing).
// Serves only when: the requested key is 32 lowercase hex, exactly one blob row and its asset_key equals the requested
// key, exactly one queue row with id = blob.queue_row_id, that row has a non-blank status that is not
// SUPERSEDED/EXPIRED/CANCELLED/FAILED, and SHA256 of the decoded bytes equals the stored sha256.
const rows = (name, col) => { try { return $(name).all().map(i => i.json).filter(r => r && r[col] != null && r[col] !== ''); } catch (e) { return []; } };
const deny = () => [{ json: { serve: false } }];

const requested = (() => { try { return String($('Validate Key').first().json.asset_key || ''); } catch (e) { return ''; } })();
if (!/^[0-9a-f]{32}$/.test(requested)) return deny();
const blobs = rows('Read One Blob', 'asset_key');
if (blobs.length !== 1) return deny();
const blob = blobs[0];
if (blob.asset_key !== requested) return deny();
const b64 = blob.data_base64;
if (typeof b64 !== 'string' || !b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return deny();
const stored = String(blob.sha256 || '').toLowerCase();
if (!/^[0-9a-f]{64}$/.test(stored)) return deny();

const queue = rows('Read Queue Row', 'id').filter(r => String(r.id) === String(blob.queue_row_id));
if (queue.length !== 1) return deny();
const status = String(queue[0].status ?? '').trim().toUpperCase();
if (!status || ['SUPERSEDED', 'EXPIRED', 'CANCELLED', 'FAILED'].includes(status)) return deny();

const buf = Buffer.from(b64, 'base64');
if (!buf.length || buf.toString('base64') !== b64) return deny();
if (sha256Hex(buf) !== stored) return deny();
return [{ json: { serve: true, jpg_base64: b64, sha256: stored } }];
