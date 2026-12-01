// V2-06: yesterday's Riyadh day and the read windows.
const OFF = 3 * 3600000, now = Date.now();
const today = new Date(now + OFF).toISOString().slice(0, 10);
const day = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
return [{ json: {
  day,
  // kickoff_at is stored with mixed offsets (+00:00 / +03:00), so the table filter takes a wide text window and
  // Plan Reels keeps exactly the Riyadh day.
  fx_from: new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10), fx_to: new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10),
  synced_from: new Date(Date.parse(day + 'T00:00:00+03:00') - 6 * 3600000).toISOString(),
  pub_from: new Date(now - 86400000).toISOString(),
  q_from: new Date(now + OFF - 2 * 86400000).toISOString().slice(0, 10),
  safety: 'SHADOW: plans only, no platform or render calls',
} }];
