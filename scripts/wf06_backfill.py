#!/usr/bin/env python3
"""Find 05_match_events rows WF-06 should have retired but never did (read-only, public API).

WF-06's retire step never matched a row (business_key vs event_key, see docs/v2-status-2026-12-01.md), so every
provider correction left the old event is_current=true. For each fixture whose 04_fixtures.raw_json snapshot has an
events array, a current event is stale when its key is not in that snapshot and it was synced no later than the
snapshot (the same rule as WF-06 Normalize API Batch). Writes nothing to n8n.

  python3 scripts/wf06_backfill.py [--out stale.json]                 count only
  python3 scripts/wf06_backfill.py --apply [--fixture ID] [--pause S] --yes      set is_current=false

--apply sends one update per fixture whose filter is the rule itself, evaluated by n8n at update time:
fixture_id = X AND is_current = true AND last_synced_at <= snapshot AND event_key <> each snapshot key.
Rows synced after the snapshot or already retired are never touched; nothing is deleted."""
import json, os, subprocess, sys, time, urllib.parse, datetime as dt
sys.path.insert(0, os.path.dirname(__file__))
import n8n_export as ex

EVENTS, FIXTURES = 'AJiefeycRN7rKKNX', 'Aj3qo0erZYZh5cEF'


def rows(table):
    cur = None
    while True:
        q = {'limit': '250', **({'cursor': cur} if cur else {})}
        url = f'{ex.BASE}/api/v1/data-tables/{table}/rows?' + urllib.parse.urlencode(q)
        cmd = ['curl', '-sS', '-f', '-m', '120', url, '-H', 'accept: application/json'] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
        d = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
        yield from d['data']
        cur = d.get('nextCursor')
        if not cur:
            return


def event_key(fid, e):
    # Same key as WF-06 Normalize API Batch: JS join turns null/undefined into '' only for missing values; the node
    # uses `?? 0` / `?? ''`, so nulls become 0 / ''.
    t, team, p, a = e.get('time') or {}, e.get('team') or {}, e.get('player') or {}, e.get('assist') or {}
    parts = [fid, t.get('elapsed') if t.get('elapsed') is not None else 0, t.get('extra') if t.get('extra') is not None else 0,
             team.get('id'), p.get('id') if p.get('id') is not None else 0, a.get('id') if a.get('id') is not None else 0,
             e.get('type'), e.get('detail') if e.get('detail') is not None else '']
    return '_'.join(str(x) for x in parts)


def update(table, filters, data):
    body = json.dumps({'filter': {'type': 'and', 'filters': filters}, 'data': data, 'returnData': True})
    url = f'{ex.BASE}/api/v1/data-tables/{table}/rows/update'
    cmd = ['curl', '-sS', '-f', '-m', '300', '-X', 'PATCH', url, '-H', 'content-type: application/json', '-d', body] + (['-H', 'X-N8N-API-KEY: ' + ex.KEY] if ex.KEY else [])
    return json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)


def ts(s):
    try:
        return dt.datetime.fromisoformat(str(s).replace('Z', '+00:00'))
    except ValueError:
        return None


def main():
    out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else None
    snaps, no_snapshot = {}, 0
    for f in rows(FIXTURES):
        try:
            r = json.loads(f.get('raw_json') or 'null')
        except json.JSONDecodeError:
            r = None
        if not isinstance(r, dict) or not isinstance(r.get('events'), list) or str((r.get('fixture') or {}).get('id')) != str(f['fixture_id']):
            no_snapshot += 1
            continue
        keys = {event_key(str(f['fixture_id']), e) for e in r['events'] if e.get('type') and (e.get('team') or {}).get('id')}
        snaps[str(f['fixture_id'])] = (keys, ts(f.get('last_synced_at')), f)

    total = current = unchecked = 0
    stale = []
    for e in rows(EVENTS):
        total += 1
        if e.get('is_current') is False:
            continue
        current += 1
        s = snaps.get(str(e['fixture_id']))
        if not s:
            unchecked += 1
            continue
        keys, snap_at, _ = s
        synced = ts(e.get('last_synced_at'))
        if e['event_key'] not in keys and synced and snap_at and synced <= snap_at:
            stale.append({'row_id': e['id'], 'event_key': e['event_key'], 'expected_synced_at': e['last_synced_at'],
                          'fixture_id': e['fixture_id'], 'event_type': e['event_type'], 'event_detail': e['event_detail']})

    by_fixture, by_type = {}, {}
    for x in stale:
        by_fixture[x['fixture_id']] = by_fixture.get(x['fixture_id'], 0) + 1
        by_type[x['event_type']] = by_type.get(x['event_type'], 0) + 1
    goal_fx = sorted({x['fixture_id'] for x in stale if x['event_type'] == 'Goal'})
    print(f'05_match_events rows: {total}, current: {current}, current without a fixture snapshot: {unchecked}')
    print(f'fixtures with snapshot: {len(snaps)}, without: {no_snapshot}')
    print(f'stale current events: {len(stale)} in {len(by_fixture)} fixtures; by type: {by_type}')
    print(f'fixtures with a stale Goal event: {len(goal_fx)}')
    for fid in goal_fx[:30]:
        f = snaps[fid][2]
        print(f"  {fid} {f.get('home_team_name')} {f.get('home_goals')}-{f.get('away_goals')} {f.get('away_team_name')} ({f.get('kickoff_at')})")
    if out:
        json.dump(stale, open(out, 'w'), indent=1)
        print('wrote', out)
    if '--apply' not in sys.argv:
        return
    only = sys.argv[sys.argv.index('--fixture') + 1] if '--fixture' in sys.argv else None
    pause = float(sys.argv[sys.argv.index('--pause') + 1]) if '--pause' in sys.argv else 2.0
    todo = sorted(fid for fid in by_fixture if not only or fid == only)
    if '--yes' not in sys.argv:
        print(f'would update {sum(by_fixture[f] for f in todo)} rows in {len(todo)} fixtures; add --yes')
        return
    done = mismatched = 0
    for i, fid in enumerate(todo, 1):
        keys, _, f = snaps[fid]
        filters = [{'columnName': 'fixture_id', 'condition': 'eq', 'value': fid},
                   {'columnName': 'is_current', 'condition': 'eq', 'value': True},
                   {'columnName': 'last_synced_at', 'condition': 'lte', 'value': f['last_synced_at']}]
        filters += [{'columnName': 'event_key', 'condition': 'neq', 'value': k} for k in sorted(keys)]
        try:
            res = update(EVENTS, filters, {'is_current': False})
        except subprocess.CalledProcessError as e:
            print(f'  stopped at fixture {fid} ({i}/{len(todo)}): request failed ({e.stderr.strip()[:200]}); '
                  f'{done} rows retired so far. Re-run to continue: it recounts and skips retired rows.')
            sys.exit(1)
        time.sleep(pause)
        got = {r['event_key'] for r in res} if isinstance(res, list) else set()
        want = {x['event_key'] for x in stale if x['fixture_id'] == fid}
        done += len(got)
        if got != want:
            mismatched += 1
            print(f'  {fid}: expected {len(want)} retired {len(got)}; extra {sorted(got - want)} missing {sorted(want - got)}')
        if i % 25 == 0 or i == len(todo):
            print(f'  {i}/{len(todo)} fixtures, {done} rows retired', flush=True)
    print(f'retired {done} rows; fixtures differing from the count: {mismatched}')


if __name__ == '__main__':
    main()
