#!/usr/bin/env python3
"""Live-data-sync review fixes 1+2 (2026-12-01): WF-01/WF-09/WF-03 write only new or changed rows; WF-09 moves to :30.
Edits the exported workflow JSON in workflows/ (then push with scripts/n8n_publish.py). Idempotent."""
import json, glob, uuid
LIB = open('src/sync/changed-rows.lib.js').read()
def load(i):
    p = glob.glob(f'workflows/*__{i}.json')[0]; return p, json.load(open(p))
def node(w, name): return next(n for n in w['nodes'] if n['name'] == name)
def has(w, name): return any(n['name'] == name for n in w['nodes'])
def read_node(name, table_id, pos):
    return {'id': str(uuid.uuid5(uuid.NAMESPACE_URL, 'sync-fix/' + name + table_id)), 'name': name, 'type': 'n8n-nodes-base.dataTable',
            'typeVersion': 1, 'position': pos, 'alwaysOutputData': True, 'executeOnce': True,
            'parameters': {'resource': 'row', 'operation': 'get', 'dataTableId': {'__rl': True, 'mode': 'list', 'value': table_id}, 'returnAll': True},
            'notes': 'Stored rows for change detection (write only new/changed rows).'}
def keep_changed(w, table_id, body_file, read_name):
    if has(w, 'Keep Changed Records'):
        node(w, 'Keep Changed Records')['parameters']['jsCode'] = LIB + '\n' + open(body_file).read(); return
    nx, ny = node(w, 'Normalize API Batch')['position']
    w['nodes'].append(read_node(read_name, table_id, [nx + 110, ny + 220]))
    w['nodes'].append({'id': str(uuid.uuid5(uuid.NAMESPACE_URL, 'sync-fix/keep/' + table_id)), 'name': 'Keep Changed Records', 'type': 'n8n-nodes-base.code',
                       'typeVersion': 2, 'position': [nx + 330, ny + 220],
                       'parameters': {'mode': 'runOnceForAllItems', 'jsCode': LIB + '\n' + open(body_file).read()}})
    c = w['connections']
    c['Normalize API Batch'] = {'main': [[{'node': read_name, 'type': 'main', 'index': 0}]]}
    c[read_name] = {'main': [[{'node': 'Keep Changed Records', 'type': 'main', 'index': 0}]]}
    c['Keep Changed Records'] = {'main': [[{'node': 'Has Records', 'type': 'main', 'index': 0}]]}
    for name in ('Has Records', 'Emit Records', 'Confirm Records Saved', 'Build Completion Log'):
        s = json.dumps(node(w, name)['parameters']).replace("$('Normalize API Batch')", "$('Keep Changed Records')")
        node(w, name)['parameters'] = json.loads(s)
    b = node(w, 'Build Completion Log')['parameters']
    if 'write_stats' not in b['jsCode']:
        b['jsCode'] = b['jsCode'].replace('details:{', 'details:{write_count:x.write_count,write_stats:x.write_stats,', 1)
def sticky(w, old, new):
    for n in w['nodes']:
        if n['type'].endswith('stickyNote'): n['parameters']['content'] = n['parameters']['content'].replace(old, new)

# WF-01
p, w = load('tzIyIWp2Bp9cT8J8')
keep_changed(w, 'J1S03YhiAdVFfuVp', 'src/sync/wf01-keep-changed.js', 'Read Existing Competitions')
sticky(w, '01_competitions (upsert)', '01_competitions (upsert of new/changed rows only, since 2026-12-01)')
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False)
# WF-09
p, w = load('y1n9NbcSrs011dcz')
keep_changed(w, 'zOfDyM5LURQBGcfk', 'src/sync/wf09-keep-changed.js', 'Read Existing Standings')
for n in w['nodes']:
    if 'scheduleTrigger' in n['type']: n['parameters']['rule']['interval'][0]['expression'] = '30 */3 * * *'
sticky(w, 'cron 0 */3 * * * (every 3 h', 'cron 30 */3 * * * (every 3 h at :30, after WF-03 at :00')
sticky(w, '08_standings (upsert)', '08_standings (upsert of new/changed rows + 1 heartbeat row per group, since 2026-12-01)')
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False)
# WF-03 (on top of the T03 draft): teams
p, w = load('sqnauer7qMPaZ7Xt')
if not has(w, 'Read Existing Teams'):
    x, y = node(w, 'Read Existing Fixture IDs')['position']
    w['nodes'].append(read_node('Read Existing Teams', 'SLKM8RXLiJfCkM7D', [x + 110, y + 200]))
    c = w['connections']
    c['Read Existing Teams'] = c['Read Existing Fixture IDs']
    c['Read Existing Fixture IDs'] = {'main': [[{'node': 'Read Existing Teams', 'type': 'main', 'index': 0}]]}
nc = node(w, 'Normalize API Batch')['parameters']
code = nc['jsCode']
if 'keepChanged' not in code:
    code = code.replace('const plan=planDiscovery(', "const teamPlan=keepChanged([...teams.values()],$('Read Existing Teams').all().map(i=>i.json),{key:'team_id',fields:['team_name','logo_url']});\nconst plan=planDiscovery(", 1)
    assert code.count('teams:[...teams.values()]') == 1
    code = code.replace('teams:[...teams.values()]', 'teams:teamPlan.records,team_write_stats:teamPlan.stats')
    code = LIB + '\n' + code
    nc['jsCode'] = code
sticky(w, '03_teams (upsert)', '03_teams (upsert of new/changed teams only, since 2026-12-01)')
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False)
print('ok')
