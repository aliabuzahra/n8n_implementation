#!/usr/bin/env python3
"""Health check of the live football data workflows (read-only, public API).
For each workflow: runs in the last N hours (default 3), status counts, p50/max duration, and whether the latest run
used the PUBLISHED graph (execution workflowData vs activeVersion — catches the 'publish did not reload trigger' issue).
  python3 scripts/live_data_health.py [hours]"""
import json, os, subprocess, sys, urllib.parse, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
import n8n_export as ex
WF = [('WF-01', 'tzIyIWp2Bp9cT8J8'), ('WF-03', 'sqnauer7qMPaZ7Xt'), ('WF-04', 'BwjpcLDAqPokIYhC'), ('WF-05', 'rWkYmbvuBymdWscS'),
      ('WF-06', '1YrREa6kdbzKf0QT'), ('WF-07', None), ('WF-08', None), ('WF-09', 'y1n9NbcSrs011dcz'), ('WF-10', 'MXX0rMH3hE3xHJUD'),
      ('WF-C13', 'nBvagnzJMjpXBjLS'), ('WF-C21', None)]
def call(path, params=None):
    url = ex.BASE + '/api/v1' + path + ('?' + urllib.parse.urlencode(params) if params else '')
    cmd = ['curl', '-sS', '-m', '120', url, '-H', 'accept: application/json'] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
    return json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
def ids_by_prefix():
    out, cur = {}, None
    while True:
        d = call('/workflows', {'limit': '250', **({'cursor': cur} if cur else {})})
        for w in d['data']:
            if not w.get('isArchived'): out.setdefault(w['name'].split(' ')[0], w['id'])
        cur = d.get('nextCursor')
        if not cur: return out
sig = lambda nodes: sorted((n['name'], n.get('parameters', {}).get('jsCode', ''), n.get('disabled', False)) for n in nodes or [])
P = lambda s: dt.datetime.fromisoformat(s.replace('Z', '+00:00'))
def main():
    hours = float(sys.argv[1]) if len(sys.argv) > 1 else 3
    since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=hours)
    known = ids_by_prefix(); bad = 0
    print(f"{'wf':7} {'runs':>4} {'ok':>3} {'err':>3} {'other':>5} {'p50 s':>6} {'max s':>6}  latest run on published graph")
    for name, wid in WF:
        wid = wid or known.get(name)
        live = call('/workflows/' + wid)
        rows, cur = [], None
        while True:
            d = call('/executions', {'workflowId': wid, 'limit': '250', **({'cursor': cur} if cur else {})})
            rows += [e for e in d['data'] if P(e['startedAt']) >= since]
            cur = d.get('nextCursor')
            if not cur or (d['data'] and P(d['data'][-1]['startedAt']) < since): break
        done = [e for e in rows if e.get('stoppedAt')]
        durs = sorted((P(e['stoppedAt']) - P(e['startedAt'])).total_seconds() for e in done)
        ok = sum(e['status'] == 'success' for e in rows); err = sum(e['status'] in ('error', 'crashed') for e in rows)
        latest = 'no run in window'
        if done:
            e = call(f"/executions/{done[0]['id']}", {'includeData': 'true'})
            active = (live.get('activeVersion') or {}).get('nodes') or live.get('nodes')
            same = sig(e.get('workflowData', {}).get('nodes')) == sig(active)
            latest = f"{'yes' if same else 'NO (old graph)'} — {done[0]['id']} {done[0]['status']} {done[0]['startedAt'][11:19]}Z, version {str(live.get('activeVersionId'))[:8]}"
            bad += (not same)
        bad += err
        print(f"{name:7} {len(rows):>4} {ok:>3} {err:>3} {len(rows)-ok-err:>5} {durs[len(durs)//2] if durs else 0:>6.0f} {durs[-1] if durs else 0:>6.0f}  {latest}")
    return 1 if bad else 0
if __name__ == '__main__':
    sys.exit(main())
