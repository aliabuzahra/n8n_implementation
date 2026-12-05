// Change filter for V1 sync workflows (WF-01 / WF-03 / WF-09): write only rows that are new or differ from the stored row.
// stored: rows read from the data table; key: business key; fields: columns compared (null/undefined == '');
// rawIgnore: keys dropped from raw_json before comparing (provider timestamps that change on every refresh);
// heartbeatGroup(row): rows sharing a group always get >= 1 write so max(last_synced_at) per group stays fresh.
function keepChanged(records, stored, opt) {
  const { key, fields, rawIgnore = [], heartbeatGroup = null } = opt;
  const S = v => (v === null || v === undefined) ? '' : String(v);
  const raw = v => { if (!rawIgnore.length) return S(v); try { const o = JSON.parse(v || '{}'); for (const k of rawIgnore) delete o[k]; return JSON.stringify(o); } catch (e) { return S(v); } };
  const val = (row, f) => f === 'raw_json' ? raw(row[f]) : S(row[f]);
  const byKey = new Map();
  for (const s of stored) { if (!s || s[key] == null) continue; const k = S(s[key]); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(s); }
  const out = [], written = new Set(), groupsFirst = new Map();
  let inserted = 0, changed = 0;
  for (const r of records) {
    const k = S(r[key]), have = byKey.get(k);
    if (heartbeatGroup && !groupsFirst.has(heartbeatGroup(r))) groupsFirst.set(heartbeatGroup(r), r);
    if (!have) { out.push(r); inserted++; written.add(k); continue; }
    if (have.some(s => fields.some(f => val(s, f) !== val(r, f)))) { out.push(r); changed++; written.add(k); }
  }
  let heartbeats = 0;
  if (heartbeatGroup) {
    const covered = new Set(out.map(heartbeatGroup));
    for (const [g, r] of groupsFirst) if (!covered.has(g)) { out.push(r); heartbeats++; }
  }
  return { records: out, stats: { total: records.length, inserted, changed, heartbeats, unchanged: records.length - inserted - changed } };
}
