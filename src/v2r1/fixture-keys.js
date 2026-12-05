// ===== V2-R1 "Fixture Keys": one item per fixture_id the selected rows need from 04_fixtures =====
// Read Fixtures runs once per item of this node (filter fixture_id = item), so it reads only these fixtures.
// card: payload slides[].fixture_id (render-cards); upcoming_story: payload rows[].fixture_id (render-upcoming-story).
// Standings stories need no fixture. No fixture at all -> one item {fixture_id: '-1'}, which matches nothing, so the
// nodes after Read Fixtures still run. Keys are strings: 04_fixtures.fixture_id is a string column.
const list = v => {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return []; } }
  return Array.isArray(v) ? v : [];
};
const ids = [];
for (const q of $('Select Rows').all().map(i => i.json)) {
  const src = q.kind === 'card' ? list(q.slides) : q.kind === 'upcoming_story' ? list(q.rows) : [];
  for (const s of src) {
    const f = String((s && s.fixture_id) ?? '').trim();
    if (/^\d+$/.test(f) && !ids.includes(f)) ids.push(f);
  }
}
return (ids.length ? ids : ['-1']).map(f => ({ json: { fixture_id: f } }));
