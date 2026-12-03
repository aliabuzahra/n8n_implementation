// ===== V2-M1 "Validate Key": webhook path param -> bare asset key =====
// GET /webhook/leaguesroundup-v2-media/:asset_key arrives as params.asset_key including the ".jpg" suffix.
// Valid only for ^[0-9a-f]{32}\.jpg$; output {asset_key (bare 32 hex, '' when invalid), valid}.
const j = $input.first().json || {};
const raw = String((j.params && j.params.asset_key) ?? j.asset_key ?? '');
const m = /^([0-9a-f]{32})\.jpg$/.exec(raw);
return [{ json: { asset_key: m ? m[1] : '', valid: !!m } }];
