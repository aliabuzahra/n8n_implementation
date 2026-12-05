// ===== V2-M1 "Prepare JPEG": Authorize Delivery's base64 -> binary property 'data' for Respond to Webhook (WF-C15 style) =====
// Runs only on the serve branch; Authorize Delivery has already checked the bytes against the stored SHA256.
const buf = Buffer.from(String($input.first().json.jpg_base64 || ''), 'base64');
const key = String($('Validate Key').first().json.asset_key);
return [{ json: { bytes: buf.length }, binary: { data: await this.helpers.prepareBinaryData(buf, key + '.jpg', 'image/jpeg') } }];
