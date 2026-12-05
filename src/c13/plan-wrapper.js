// Queue guard (2026-12-01): never cancel a queue row that is being published or whose outcome is unknown — cancelling
// it would hide a post that may already be live. Such rows go to needs_review (counted, so the run is logged as WARN).
const __planned = (() => {
/*ORIGINAL*/
})()[0].json;
{
  const now = Date.now(), IN_FLIGHT = new Set(['PUBLISHING', 'CHECKING', 'UNKNOWN']);
  const busy = r => IN_FLIGHT.has(String(r.queue_status ?? '').toUpperCase()) || (!!r.claim_token && Date.parse(r.lock_expires_at) > now);
  const q = __planned.actions.Queue;
  __planned.needs_review = q.filter(busy).map(r => ({ id: r.id, queue_id: r.queue_id, queue_status: r.queue_status, draft_key: r.draft_key, content_id: r.content_id, reason: 'IN_FLIGHT_OR_UNKNOWN' }));
  __planned.actions.Queue = q.filter(r => !busy(r));
  __planned.counts = Object.fromEntries(Object.entries(__planned.actions).map(([k, a]) => [k, a.length]));
  __planned.counts.QueueNeedsReview = __planned.needs_review.length;
}
return [{ json: __planned }];
