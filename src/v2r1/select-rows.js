// ===== V2-R1 "Select Rows": V2_publish_queue drafts -> up to N = 3 rows to render this run =====
// Reads $('Read V2 Settings') (V2_settings rows) and $('Read Draft Rows') (V2_publish_queue rows).
// Fails closed (throws KILL_SWITCH) unless mode = SHADOW and publish_enabled = false: the check is Q4 "Dry-Run Validate"'s,
// with "this adapter" read as "this renderer".
// Eligible: status DRAFT/APPROVED, platform Instagram, dry_run === true, format not REEL_*, not expired by Q1's
// validUntil rule (copied verbatim from Q1 "Plan Queue Step" with the helpers it uses), and a renderer exists:
//   kind 'card'            UPCOMING / POSTPONED / CANCELLED / RESULTS, any non-STORY format -> render-cards.js (slides)
//   kind 'upcoming_story'  UPCOMING / STORY, only while V2_settings upcoming_story_enabled is the string 'true'
//                          -> render-upcoming-story.js (rows, competition_name)
//   kind 'standings_story' STANDINGS / STORY -> prepare-story-rows.js (rows, competition_id, season_year, round, group)
// Order: oldest scheduled_at first (missing scheduled_at last), then id. Output: one item per selected row:
// {queue_row_id, publish_key, content_type, format, updated_at, status, render_attempts, is_test, competition_name,
//  scheduled_at, payload_json, kind, slides | rows (+ story fields)}. A row whose payload_json does not parse is still
// selected (slides/rows undefined) so the renderer fails it and render_attempts counts it.
const N = 3;

const settings = {};
for (const it of $('Read V2 Settings').all()) { const r = it.json || {}; if (r.setting_key) settings[String(r.setting_key)] = String(r.setting_value); }
if (!('mode' in settings) || !('publish_enabled' in settings)) throw new Error('KILL_SWITCH: mode/publish_enabled missing in V2_settings - fail closed, nothing processed');
if (settings.mode !== 'SHADOW' || settings.publish_enabled !== 'false') throw new Error('KILL_SWITCH: this renderer is dry-run only; requires mode=SHADOW and publish_enabled=false (got mode=' + settings.mode + ', publish_enabled=' + settings.publish_enabled + ')');
const upcomingStoryEnabled = settings.upcoming_story_enabled === 'true';

// --- copied verbatim from Q1 "Plan Queue Step" (validUntil and the helpers it uses) ---
const ms = v => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : NaN; };
const ctype = r => String(r.content_type || '').toUpperCase();
const fmt = r => String(r.format || '').toUpperCase();
const isIG = r => String(r.platform || '').toLowerCase() === 'instagram';
const payloadOf = r => { try { return typeof r.payload_json === 'string' ? JSON.parse(r.payload_json || '{}') : (r.payload_json || {}); } catch (e) { return {}; } };
const ksaToMs = s => { const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/); return m ? Date.parse(m[1] + 'T' + m[2] + ':00+03:00') : NaN; };
const DAY = 864e5;

function validUntil(r) {
  const p = payloadOf(r);
  if (p.valid_until && Number.isFinite(ms(p.valid_until))) return ms(p.valid_until);
  const ct = ctype(r);
  if (ct === 'UPCOMING') { const ks = [].concat(p.slides || [], p.rows || []).map(x => ksaToMs(x && x.kickoff_ksa)).filter(Number.isFinite); if (ks.length) return Math.min(...ks); }
  if (ct === 'UPCOMING' || ct === 'POSTPONED' || ct === 'STANDINGS') { const s = ms(r.scheduled_at); if (Number.isFinite(s)) return s + DAY; }
  return Infinity;
}
// --- end of Q1 copy ---

const CARD_TYPES = ['UPCOMING', 'POSTPONED', 'CANCELLED', 'RESULTS'];
const kindOf = r => {
  const ct = String(r.content_type || ''), f = String(r.format || ''); // exact case: the renderers compare exact strings
  if (f === 'STORY') {
    if (ct === 'STANDINGS') return 'standings_story';
    if (ct === 'UPCOMING') return upcomingStoryEnabled ? 'upcoming_story' : null;
    return null;
  }
  return CARD_TYPES.includes(ct) ? 'card' : null;
};
const parsePayload = r => { try { return typeof r.payload_json === 'string' ? JSON.parse(r.payload_json) : (r.payload_json || {}); } catch (e) { return null; } };

const now = Date.now();
const eligible = $('Read Draft Rows').all().map(i => i.json).filter(r => r && r.id != null
  && ['DRAFT', 'APPROVED'].includes(String(r.status || ''))
  && isIG(r)
  && r.dry_run === true
  && !fmt(r).startsWith('REEL_')
  && kindOf(r)
  && validUntil(r) > now);

const sortKey = r => { const s = ms(r.scheduled_at); return Number.isFinite(s) ? s : Infinity; };
eligible.sort((a, b) => { const x = sortKey(a), y = sortKey(b); return x !== y ? (x < y ? -1 : 1) : Number(a.id) - Number(b.id); });

return eligible.slice(0, N).map(r => {
  const kind = kindOf(r);
  const p = parsePayload(r) || {};
  const item = {
    queue_row_id: r.id, publish_key: r.publish_key, content_type: r.content_type, format: r.format,
    updated_at: r.updated_at, status: r.status, render_attempts: Number(r.render_attempts) || 0, is_test: r.is_test === true,
    competition_name: r.competition_name, scheduled_at: r.scheduled_at, payload_json: r.payload_json, kind,
  };
  if (kind === 'card') item.slides = p.slides;
  else {
    item.rows = p.rows;
    if (kind === 'standings_story') Object.assign(item, { competition_id: p.competition_id, season_year: p.season_year, round: p.round, group: p.group });
  }
  return { json: item };
});
