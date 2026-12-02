#!/usr/bin/env python3
"""Read-only dry run of the 7-day pipeline retention (public API). Deletes nothing.

A fixture is OLD when its kickoff is more than KEEP_DAYS ago (04_fixtures). Every row reachable from an old fixture is
deleted together: changes -> classifications -> insights -> drafts -> content items / media assets / approvals /
final reviews / processing jobs / queue -> publications, and the media blobs of those media ids.
A chain is skipped when any of its queue rows is PUBLISHING or holds an unexpired lock.
Rows that cannot be tied to any fixture are only counted (left alone).

  python3 scripts/pipeline_retention_dryrun.py [--days 7] [--out plan.json]
  python3 scripts/pipeline_retention_dryrun.py --apply --yes [--pause 2]   delete (children first, 100 ids per request)
Used once on 2026-12-02 to clear the backlog; WF-C22 handles the daily band afterwards."""
import json, os, subprocess, sys, time, urllib.parse, datetime as dt, collections
sys.path.insert(0, os.path.dirname(__file__))
import n8n_export as ex

T = {'fixtures': 'Aj3qo0erZYZh5cEF', 'changes': 'fwKnszlOq7Z8VHlJ', 'classes': '3Y5TDhzXen7VC7fM', 'insights': '2lYRaLSXfIzZzAfE',
     'drafts': 'yhmyXTcpK2hvrAej', 'content': 'OQu4zDblqa7iU46w', 'media': 'IgytOGhcCMrzGabj', 'queue': 'uLmtugZdxiV2Dq1O',
     'pubs': 'O3O8yARWuWesw7PN', 'approvals': 'B0NtkaM1rsEMvFOP', 'reviews': 'rntbeUfxtIy2kFpH', 'jobs': 'HLGQz63GOnHMpFIm',
     'blobs': 'ULZPZLiQGDyMKlhs'}


def rows(table):
    out, cur = [], None
    while True:
        q = {'limit': '250', **({'cursor': cur} if cur else {})}
        url = f'{ex.BASE}/api/v1/data-tables/{T[table]}/rows?' + urllib.parse.urlencode(q)
        cmd = ['curl', '-sS', '-f', '-m', '180', url, '-H', 'accept: application/json'] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
        d = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
        for r in d['data']:
            for k in ('data_base64', 'raw_json'):
                r.pop(k, None)          # never keep heavy payloads in memory
        out += d['data']
        cur = d.get('nextCursor')
        if not cur:
            return out


def plan(db, now, keep_days):
    cutoff = now - dt.timedelta(days=keep_days)
    P = lambda s: dt.datetime.fromisoformat(str(s).replace('Z', '+00:00'))
    kick = {}
    for f in db['fixtures']:
        try: kick[str(f['fixture_id'])] = P(f['kickoff_at'])
        except Exception: pass
    old_fx = {fid for fid, k in kick.items() if k < cutoff}
    S = lambda v: '' if v is None else str(v)
    fx_of_draft = {S(d['draft_key']): S(d['fixture_id']) for d in db['drafts']}

    def fixture_of(table, r):
        if table in ('changes', 'classes', 'insights', 'drafts', 'content') and S(r.get('fixture_id')):
            return S(r['fixture_id'])
        return fx_of_draft.get(S(r.get('draft_key')), '')

    media_fx = {S(m['media_id']): fixture_of('media', m) for m in db['media']}
    by_fx = collections.defaultdict(lambda: collections.defaultdict(list))
    unlinked = collections.Counter()
    for table in ('changes', 'classes', 'insights', 'drafts', 'content', 'media', 'approvals', 'reviews', 'jobs', 'queue', 'pubs'):
        for r in db[table]:
            fid = fixture_of(table, r)
            if not fid and table in ('reviews', 'jobs', 'queue', 'pubs'):
                fid = media_fx.get(S(r.get('media_id')), '')
            if not fid and table in ('pubs',):
                q = next((q for q in db['queue'] if S(q.get('queue_id')) == S(r.get('queue_id'))), None)
                fid = fixture_of('queue', q) if q else ''
            if fid: by_fx[fid][table].append(r)
            else: unlinked[table] += 1
    for b in db['blobs']:
        fid = media_fx.get(S(b.get('media_id')), '')
        if fid: by_fx[fid]['blobs'].append(b)
        else: unlinked['blobs'] += 1

    delete, skipped = collections.defaultdict(list), []
    unknown_fixture = collections.Counter()
    for fid, tabs in by_fx.items():
        if fid not in kick:
            for t, rs in tabs.items(): unknown_fixture[t] += len(rs)
            continue
        if fid not in old_fx:
            continue
        busy = [q for q in tabs.get('queue', []) if q.get('queue_status') == 'PUBLISHING'
                or (q.get('lock_expires_at') and P(q['lock_expires_at']) > now)]
        if busy:
            skipped.append({'fixture_id': fid, 'reason': 'QUEUE_BUSY', 'queue_ids': [q['queue_id'] for q in busy]}); continue
        for t, rs in tabs.items():
            delete[t] += [{'id': r['id'], 'fixture_id': fid} for r in rs]
    return {'cutoff': cutoff.isoformat(), 'old_fixtures': len({d['fixture_id'] for rs in delete.values() for d in rs}),
            'delete': delete, 'skipped': skipped, 'unlinked': dict(unlinked), 'fixture_not_in_04': dict(unknown_fixture)}


def main():
    days = int(sys.argv[sys.argv.index('--days') + 1]) if '--days' in sys.argv else 7
    out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else None
    db = {t: rows(t) for t in T}
    now = dt.datetime.now(dt.timezone.utc)
    p = plan(db, now, days)
    print(f"cutoff (kickoff before): {p['cutoff']} | old fixtures with rows: {p['old_fixtures']}")
    print(f"{'table':10} {'total':>7} {'delete':>7} {'keep':>7}")
    for t in T:
        if t == 'fixtures': continue
        n, d = len(db[t]), len(p['delete'].get(t, []))
        print(f"{t:10} {n:7} {d:7} {n - d:7}")
    print('skipped (busy queue):', len(p['skipped']), '| unlinked (left alone):', p['unlinked'], '| fixture not in 04_fixtures (left alone):', p['fixture_not_in_04'])
    if out:
        json.dump(p, open(out, 'w'), indent=1); print('wrote', out)
    if '--apply' not in sys.argv:
        return
    if '--yes' not in sys.argv:
        print('add --yes to delete'); return
    pause = float(sys.argv[sys.argv.index('--pause') + 1]) if '--pause' in sys.argv else 2.0
    order = ['blobs', 'jobs', 'reviews', 'approvals', 'pubs', 'queue', 'media', 'content', 'drafts', 'insights', 'classes', 'changes']
    total = 0
    for t in order:
        ids = sorted({d['id'] for d in p['delete'].get(t, [])})
        done = 0
        for i in range(0, len(ids), 100):
            chunk = ids[i:i + 100]
            f = json.dumps({'type': 'or', 'filters': [{'columnName': 'id', 'condition': 'eq', 'value': x} for x in chunk]})
            url = f'{ex.BASE}/api/v1/data-tables/{T[t]}/rows/delete?' + urllib.parse.urlencode({'filter': f, 'returnData': 'true'})
            cmd = ['curl', '-sS', '-f', '-m', '300', '-X', 'DELETE', url] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
            r = subprocess.run(cmd, capture_output=True, text=True)
            if r.returncode != 0:
                print(f'  stopped at {t} chunk {i // 100}: {r.stderr.strip()[:200]}; deleted so far {total + done}. Re-run to continue.'); sys.exit(1)
            got = json.loads(r.stdout or '[]')
            done += len(got) if isinstance(got, list) else 0
            time.sleep(pause)
        total += done
        print(f'  {t:10} planned {len(ids):5} deleted {done:5}', flush=True)
    print('deleted total', total)


if __name__ == '__main__':
    main()
