// ===== V2-M1 "Validate Key": query string -> bare asset key =====
// GET /webhook/leaguesroundup-v2-media?asset=<asset_key> (static path, key in the query string, as WF-C15 reads it).
// Query only: path params and other fields are ignored. Valid only for ^[0-9a-f]{32}$ (a repeated ?asset= arrives as an
// array and is invalid). Output {asset_key ('' when invalid), valid}.
const q = ($input.first().json || {}).query || {};
const raw = typeof q.asset === 'string' ? q.asset : '';
const valid = /^[0-9a-f]{32}$/.test(raw);
return [{ json: { asset_key: valid ? raw : '', valid } }];
