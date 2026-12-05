// WF-C13 refactor (2026-12-01): the planner sees only rows that can matter instead of 7 full tables (~50 MB per call).
// Roots: non-current events, WITHDRAWN changes, changes linked to non-current events, open FULLTIME changes (the only
// ones obsoleteFinal() can flag). Descendants are fetched by key from the bad set, following the same links the planner
// uses (change -> classification -> insight -> draft -> content -> queue). The planner below is the original code, so
// for every bad row the decision is identical; rows that are not bad are simply not loaded.
const __uniq = items => { const s = new Set(), out = []; for (const it of items) { const r = it && it.json; if (!r || r.id == null || s.has(r.id)) continue; s.add(r.id); out.push({ json: r }); } return out; };
const __get = n => { try { return $(n).all(); } catch (e) { return []; } };
const __SOURCES = {
  'Read Events': ['Read Non-Current Events'],
  'Read Changes': ['Read Withdrawn Changes', 'Read Changes By Event', 'Read Open Final Changes'],
  'Read Classifications': ['Read Classifications By Change'],
  'Read Insights': ['Read Insights By Change', 'Read Insights By Classification'],
  'Read Drafts': ['Read Drafts By Insight'],
  'Read Content': ['Read Content By Draft', 'Read Content By Insight'],
  'Read Queue': ['Read Queue By Draft', 'Read Queue By Content'],
};
const __all = n => __uniq((__SOURCES[n] || [n]).flatMap(__get));
