// WF-01 "Keep Changed Records": write only new/changed competitions (2026-12-01, live-data-sync review fix 1).
const x = $('Normalize API Batch').first().json;
const stored = $input.all().map(i => i.json);
const r = keepChanged(x.records, stored, { key: 'competition_id', fields: ['competition_name', 'competition_type', 'country_name', 'country_code', 'logo_url', 'source', 'raw_json'] });
return [{ json: { ...x, records: r.records, write_count: r.records.length, write_stats: r.stats } }];
