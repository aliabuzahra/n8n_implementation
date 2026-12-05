#!/usr/bin/env python3
"""WF-C13: read only fixtures synced in the last 7 days (was the whole 04_fixtures table, ~26 MB, per call). Idempotent.
'Read Fixture Snapshots' is used only by obsoleteFinal(), which can turn true only right after a fixture snapshot
changes (last_synced_at moves); older fixtures were already evaluated by earlier calls. Test: tests/c13-fixture-window.test.js"""
import json, glob
p = glob.glob('workflows/*__nBvagnzJMjpXBjLS.json')[0]; w = json.load(open(p))
n = next(x for x in w['nodes'] if x['name'] == 'Read Fixture Snapshots')
n['parameters'].update({'matchType': 'allConditions', 'filters': {'conditions': [
    {'keyName': 'last_synced_at', 'condition': 'gte', 'keyValue': "={{ new Date(Date.now() - 7*86400000).toISOString() }}"}]}})
n['notes'] = 'Only fixtures synced in the last 7 days (2026-12-01): only a fresh snapshot can make a final result obsolete.'
for s in w['nodes']:
    if s['type'].endswith('stickyNote'):
        s['parameters']['content'] = s['parameters']['content'].replace('04 (get)', '04 (get, synced in the last 7 days)')
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False); print('ok')
