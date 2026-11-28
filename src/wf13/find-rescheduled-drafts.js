// Find Rescheduled Drafts (WF-13). Revision-aware regeneration on the SAME draft_key (no renaming).
// A pre-match draft states kickoff and venue in its caption. When the fixture's authoritative kickoff or venue
// differs from what the draft says, the existing draft is reopened and rebuilt with a higher content_version.
// Publishing eligibility (already published / old revision published) is decided by WF-26 from immutable queue
// snapshots, so old queue or publication rows never block regeneration here. Only a publish in flight blocks.
const now = Date.now();
const ksa = ms => new Date(ms + 3 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
const norm = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const fixtures = new Map($('Read Stored Fixtures').all().map(i => i.json).filter(f => f && f.fixture_id != null).map(f => [String(f.fixture_id), f]));
const drafts = $('Read Unused Pre-Match Drafts').all().map(i => i.json).filter(d => d && d.id != null && d.content_type === 'PRE_MATCH_ANALYSIS' && d.generation_status === 'COMPLETED' && ['PENDING', 'APPROVED'].includes(d.approval_status));
const queue = $('Read Reschedule Queue').all().map(i => i.json);
const inFlight = new Set(queue.filter(q => String(q.queue_status) === 'PUBLISHING').map(q => String(q.draft_key)));
const items = [];
const seen = new Set();
for (const d of drafts) {
  const key = String(d.draft_key || '');
  // Legacy pilot/STALE keys are history only; the canonical key is DRAFT_INSIGHT_CLASS_PRE_MATCH_<id>_<PLATFORM>_<lang>.
  if (!/^DRAFT_INSIGHT_CLASS_PRE_MATCH_\d+_[A-Z]+_[a-z]{2}$/.test(key) || seen.has(key)) continue;
  const f = fixtures.get(String(d.fixture_id));
  if (!f) continue;
  const st = String(f.match_status ?? '').toUpperCase();
  if (!['', 'NS', 'TBD', 'TIMED'].includes(st)) continue; // started/finished/postponed: no upcoming content
  const k = Date.parse(f.kickoff_at);
  if (!Number.isFinite(k) || k <= now || k > now + 14 * 86400000) continue;
  const cap = String(d.caption || '');
  const m = cap.match(/Kickoff:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/);
  if (!m) continue;
  const drafted = m[1], current = ksa(k);
  const venueMatch = cap.match(/Venue:\s*([^.|\n]+)/);
  const draftedVenue = venueMatch ? norm(venueMatch[1]) : '';
  const currentVenue = norm(f.venue_name);
  const venueChanged = !!draftedVenue && !!currentVenue && !draftedVenue.startsWith(currentVenue) && !currentVenue.startsWith(draftedVenue);
  if (drafted === current && !venueChanged) continue;
  const insight_key = String(d.insight_key || '');
  if (!insight_key) continue;
  if (inFlight.has(key)) continue; // never change content that is being published right now; next run retries
  seen.add(key);
  items.push({ draft_row_id: d.id, fixture_id: Number(d.fixture_id), insight_key, approval_status: d.approval_status, old_key: key, new_key: key, content_version: Number(d.content_version || 1), drafted_kickoff: drafted, current_kickoff: current, venue_changed: venueChanged, stamp: new Date().toISOString() });
}
return [{ json: { has: items.length > 0, count: items.length, items } }];
