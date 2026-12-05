#!/usr/bin/env python3
"""One-off football storage reduction (public API). Dry run by default.

  fixtures      04_fixtures: kickoff > SLIM_DAYS (5) ago -> raw_json keeps only fixture, league, teams, goals, score
                (events / lineups / statistics / players are already in 05/06/07; WF-05 refreshes only the last 4 days,
                WF-06/07/08/10 read only the last 48 h). Row updated only if last_synced_at is unchanged (CAS).
  lineups       07_lineups: rows of fixtures that kicked off > 7 days ago -> delete
  events        05_match_events + 06_match_statistics: fixtures that kicked off > 14 days ago -> delete
  competitions  01_competitions: raw_json -> {league, country} (WF-01 now writes only that and no longer compares it)

  python3 scripts/football_storage.py [--only fixtures,lineups,events,competitions]            dry run
  python3 scripts/football_storage.py --apply --yes [--pause 1] [--only ...]                     apply
WF-C23 does the same daily for the new band; this clears what is already there.
Run it outside match hours: on 2026-12-02 20:01-20:06Z fast updates of 04_fixtures coincided with WF-05/06/07/C21 timeouts."""
import json, os, subprocess, sys, time, urllib.parse, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
import n8n_export as ex

T = {'fixtures': 'Aj3qo0erZYZh5cEF', 'lineups': 'leIaTsvGiT2L3nxK', 'events': 'AJiefeycRN7rKKNX', 'stats': 'CCFLzChEcAtRuK5e',
     'competitions': 'J1S03YhiAdVFfuVp'}
SLIM_DAYS, LINEUP_DAYS, EVENT_DAYS = 5, 7, 14
KEEP_RAW = ('fixture', 'league', 'teams', 'goals', 'score')
HEAVY = ('events', 'lineups', 'statistics', 'players')


def api(method, path, params=None, body=None):
    url = f'{ex.BASE}/api/v1/data-tables/{path}' + ('?' + urllib.parse.urlencode(params) if params else '')
    cmd = ['curl', '-sS', '-f', '-m', '300', '-X', method, url, '-H', 'content-type: application/json'] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
    if body is not None: cmd += ['-d', json.dumps(body)]
    for attempt in range(5):   # 502/504 from the proxy when n8n is busy: back off and retry (the writes are idempotent)
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode == 0: return json.loads(r.stdout or 'null')
        if attempt == 4: raise RuntimeError(r.stderr.strip()[:200])
        time.sleep(15 * (attempt + 1))


def rows(t, keep=None):
    out, cur = [], None
    while True:
        d = api('GET', T[t] + '/rows', {'limit': '250', **({'cursor': cur} if cur else {})})
        out += [{k: r.get(k) for k in keep} if keep else r for r in d['data']]
        cur = d.get('nextCursor')
        if not cur: return out


def kickoffs():
    out = {}
    for f in rows('fixtures', ['id', 'fixture_id', 'kickoff_at']):
        try: out[str(f['fixture_id'])] = dt.datetime.fromisoformat(str(f['kickoff_at']).replace('Z', '+00:00'))
        except Exception: pass
    return out


def main():
    apply = '--apply' in sys.argv and '--yes' in sys.argv
    pause = float(sys.argv[sys.argv.index('--pause') + 1]) if '--pause' in sys.argv else 1.0
    only = set(sys.argv[sys.argv.index('--only') + 1].split(',')) if '--only' in sys.argv else {'fixtures', 'lineups', 'events', 'competitions'}
    now = dt.datetime.now(dt.timezone.utc)
    kick = kickoffs()
    old = lambda fid, days: fid in kick and kick[fid] < now - dt.timedelta(days=days)

    if 'fixtures' in only:
        todo, saved = [], 0
        for f in rows('fixtures', ['id', 'fixture_id', 'kickoff_at', 'last_synced_at', 'raw_json']):
            if not old(str(f['fixture_id']), SLIM_DAYS): continue
            try: r = json.loads(f['raw_json'] or '{}')
            except Exception: continue
            if not any(k in r for k in HEAVY): continue
            slim = json.dumps({k: r[k] for k in KEEP_RAW if k in r}, separators=(',', ':'), ensure_ascii=False)
            saved += len(f['raw_json']) - len(slim)
            todo.append((f, slim))
        print(f'fixtures: {len(todo)} rows to slim, ~{saved / 1e6:.1f} MB less')
        if apply:
            done = 0
            for f, slim in todo:
                res = api('PATCH', T['fixtures'] + '/rows/update', body={'filter': {'type': 'and', 'filters': [
                    {'columnName': 'id', 'condition': 'eq', 'value': f['id']},
                    {'columnName': 'last_synced_at', 'condition': 'eq', 'value': f['last_synced_at']}]},
                    'data': {'raw_json': slim}, 'returnData': True})
                done += len(res or [])
                time.sleep(max(pause, 3))   # 04_fixtures is the hottest table: go slow
            print(f'  fixtures slimmed {done} of {len(todo)} (others changed since read and were left alone)')

    def delete(t, days, label):
        ids = [r['id'] for r in rows(t, ['id', 'fixture_id']) if old(str(r['fixture_id']), days)]
        print(f'{label}: {len(ids)} rows to delete')
        if not apply: return
        n = 0
        for i in range(0, len(ids), 100):
            f = {'type': 'or', 'filters': [{'columnName': 'id', 'condition': 'eq', 'value': x} for x in ids[i:i + 100]]}
            n += len(api('DELETE', T[t] + '/rows/delete', {'filter': json.dumps(f), 'returnData': 'true'}) or [])
            time.sleep(pause)
        print(f'  {label} deleted {n}')

    if 'lineups' in only: delete('lineups', LINEUP_DAYS, 'lineups (>7 d)')
    if 'events' in only:
        delete('events', EVENT_DAYS, 'events (>14 d)')
        delete('stats', EVENT_DAYS, 'statistics (>14 d)')

    if 'competitions' in only:
        todo, saved = [], 0
        for c in rows('competitions', ['id', 'raw_json']):
            try: r = json.loads(c['raw_json'] or '{}')
            except Exception: continue
            if 'seasons' not in r: continue
            slim = json.dumps({'league': r.get('league'), 'country': r.get('country')}, separators=(',', ':'), ensure_ascii=False)
            saved += len(c['raw_json']) - len(slim); todo.append((c, slim))
        print(f'competitions: {len(todo)} rows to slim, ~{saved / 1e6:.1f} MB less')
        if apply:
            for c, slim in todo:
                api('PATCH', T['competitions'] + '/rows/update', body={'filter': {'type': 'and', 'filters': [{'columnName': 'id', 'condition': 'eq', 'value': c['id']}]}, 'data': {'raw_json': slim}})
                time.sleep(pause / 4)
            print(f'  competitions slimmed {len(todo)}')


if __name__ == '__main__':
    main()
