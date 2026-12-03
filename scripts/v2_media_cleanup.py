#!/usr/bin/env python3
"""Manual cleanup of V2_media_blobs (V2-R1 JPEGs) for the shadow phase, through the n8n public API.

A blob row is deleted when its V2_publish_queue row (blob.queue_row_id) is
  - gone (no row with that id),
  - dead: status blank or SUPERSEDED / EXPIRED / CANCELLED / FAILED (the rows V2-M1 refuses to serve), or
  - older than DAYS (default 7): the queue row's created_at (else its createdAt); when the row has no date, the blob's.
Dry run by default: prints what would go and deletes nothing.

  python3 scripts/v2_media_cleanup.py [--days 7] [--out plan.json]
  python3 scripts/v2_media_cleanup.py --apply --yes [--days 7] [--pause 2]   delete, 100 ids per request, pause between
"""
import collections, datetime as dt, json, os, subprocess, sys, time, urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import n8n_export as ex  # noqa: E402

V2_MEDIA_BLOBS_TABLE_ID = 'TBD_V2_MEDIA_BLOBS'  # replaced by the controller once V2_media_blobs exists
BLOBS, QUEUE = V2_MEDIA_BLOBS_TABLE_ID, '4uFYDFxF5nOptshQ'
DEAD = {'SUPERSEDED', 'EXPIRED', 'CANCELLED', 'FAILED'}
HEAVY = ('data_base64', 'payload_json', 'rendered_media_json', 'raw_json')
CHUNK = 100


def rows(table, limit):
    """All rows of a data table, heavy columns dropped as each page arrives."""
    out, cur = [], None
    while True:
        qs = {'limit': str(limit), **({'cursor': cur} if cur else {})}
        url = f'{ex.BASE}/api/v1/data-tables/{table}/rows?' + urllib.parse.urlencode(qs)
        cmd = ['curl', '-sS', '-f', '-m', '180', url, '-H', 'accept: application/json'] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
        d = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
        for r in d['data']:
            for k in HEAVY:
                r.pop(k, None)
        out += d['data']
        cur = d.get('nextCursor')
        if not cur:
            return out


def _when(v):
    try:
        t = dt.datetime.fromisoformat(str(v).strip().replace('Z', '+00:00'))
        return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)
    except (TypeError, ValueError):
        return None


def plan(blobs, queue, now, days=7):
    """-> {delete: [{id, asset_key, queue_row_id, reason}], keep, unknown_age, by_reason}. Pure: no I/O."""
    cutoff = now - dt.timedelta(days=days)
    by_id = {str(r.get('id')): r for r in queue}
    delete, keep, unknown = [], 0, 0
    for b in blobs:
        r = by_id.get(str(b.get('queue_row_id')))
        reason = None
        if r is None:
            reason = 'QUEUE_ROW_GONE'
        else:
            status = str(r.get('status') or '').strip().upper()
            if not status or status in DEAD:
                reason = 'DEAD:' + (status or 'BLANK')
            else:
                born = _when(r.get('created_at')) or _when(r.get('createdAt')) or _when(b.get('created_at')) or _when(b.get('createdAt'))
                if born is None:
                    unknown += 1
                elif born < cutoff:
                    reason = 'OLDER_THAN_%d_DAYS' % days
        if reason:
            delete.append({'id': b.get('id'), 'asset_key': b.get('asset_key'), 'queue_row_id': b.get('queue_row_id'), 'reason': reason})
        else:
            keep += 1
    return {'cutoff': cutoff.isoformat(), 'delete': delete, 'keep': keep, 'unknown_age': unknown,
            'by_reason': dict(collections.Counter(d['reason'] for d in delete))}


def apply(table, ids, pause=2.0):
    """Delete rows by id, CHUNK ids per request, pause seconds after each. Stops at the first failed request."""
    done = 0
    for i in range(0, len(ids), CHUNK):
        chunk = ids[i:i + CHUNK]
        f = json.dumps({'type': 'or', 'filters': [{'columnName': 'id', 'condition': 'eq', 'value': x} for x in chunk]})
        url = f'{ex.BASE}/api/v1/data-tables/{table}/rows/delete?' + urllib.parse.urlencode({'filter': f, 'returnData': 'true'})
        cmd = ['curl', '-sS', '-f', '-m', '300', '-X', 'DELETE', url] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print(f'stopped at chunk {i // CHUNK}: {r.stderr.strip()[:200]}; deleted so far {done}. Re-run to continue.')
            sys.exit(1)
        got = json.loads(r.stdout or '[]')
        done += len(got) if isinstance(got, list) else 0
        time.sleep(pause)
    return done


def main(argv):
    if BLOBS.startswith('TBD'):
        print('V2_MEDIA_BLOBS_TABLE_ID is still the placeholder; set the real table id first.')
        sys.exit(2)
    arg = lambda k, d: type(d)(argv[argv.index(k) + 1]) if k in argv else d
    days, pause, out = arg('--days', 7), arg('--pause', 2.0), arg('--out', '')
    now = dt.datetime.now(dt.timezone.utc)
    p = plan(rows(BLOBS, 50), rows(QUEUE, 250), now, days)
    print(f"cutoff: {p['cutoff']} | delete {len(p['delete'])} | keep {p['keep']} (no date: {p['unknown_age']}) | by reason {p['by_reason']}")
    if out:
        json.dump(p, open(out, 'w'), indent=1)
        print('wrote', out)
    if '--apply' not in argv:
        return
    if '--yes' not in argv:
        print('add --yes to delete')
        return
    n = apply(BLOBS, sorted(d['id'] for d in p['delete']), pause)
    print(f'deleted {n} of {len(p["delete"])} planned')


if __name__ == '__main__':
    main(sys.argv[1:])
