#!/usr/bin/env python3
"""WF-05: replace the full 04_fixtures read with four small reads + a merge node named like the old read (idempotent)."""
import json, glob, uuid
p = glob.glob('workflows/*__rWkYmbvuBymdWscS.json')[0]; w = json.load(open(p))
names = {n['name'] for n in w['nodes']}
T = 'Aj3qo0erZYZh5cEF'
def nid(s): return str(uuid.uuid5(uuid.NAMESPACE_URL, 'wf05-reads/' + s))
def read(name, conds, pos, once=True):
    n = {'id': nid(name), 'name': name, 'type': 'n8n-nodes-base.dataTable', 'typeVersion': 1.1, 'position': pos, 'alwaysOutputData': True,
         'parameters': {'resource': 'row', 'operation': 'get', 'dataTableId': {'__rl': True, 'mode': 'list', 'value': T}, 'returnAll': True,
                        'matchType': 'allConditions', 'filters': {'conditions': conds}}}
    if once: n['executeOnce'] = True
    return n
if 'Read Stored Fixtures Window' not in names:
    old = next(n for n in w['nodes'] if n['name'] == 'Read Stored Fixtures')
    x, y = old['position']
    old['name'] = 'Read Stored Fixtures Window'
    old['parameters'].update({'matchType': 'allConditions', 'filters': {'conditions': [
        {'keyName': 'kickoff_at', 'condition': 'gte', 'keyValue': "={{ new Date(Date.now() - 4*86400000).toISOString().slice(0,16) }}"}]}})
    old['notes'] = 'kickoff_at is text with mixed offsets (+03:00/+00:00): the UTC cut-off is up to 3 h generous, never short.'
    w['nodes'] += [
        read('Read Postponed Fixtures', [{'keyName': 'match_status', 'condition': 'eq', 'keyValue': 'PST'}], [x, y + 220]),
        read('Read Fixtures Without Snapshot', [{'keyName': 'raw_json', 'condition': 'isEmpty'}], [x, y + 440]),
        read('Read Requested Fixtures', [{'keyName': 'fixture_id', 'condition': 'eq', 'keyValue': '={{ String($json.fixture_id ?? "__none__") }}'}], [x + 230, y + 440], once=False),
        {'id': nid('merge'), 'name': 'Read Stored Fixtures', 'type': 'n8n-nodes-base.code', 'typeVersion': 2, 'position': [x + 460, y + 440],
         'parameters': {'mode': 'runOnceForAllItems', 'jsCode': ''}},
    ]
    c = w['connections']
    nxt = c.pop('Read Stored Fixtures')  # -> Read Refresh Requests
    assert nxt['main'][0][0]['node'] == 'Read Refresh Requests'
    link = lambda a, b: c.__setitem__(a, {'main': [[{'node': b, 'type': 'main', 'index': 0}]]})
    link('Load Selected Competition Seasons', 'Read Stored Fixtures Window')
    link('Read Stored Fixtures Window', 'Read Postponed Fixtures')
    link('Read Postponed Fixtures', 'Read Fixtures Without Snapshot')
    link('Read Fixtures Without Snapshot', 'Read Refresh Requests')
    link('Read Refresh Requests', 'Read Requested Fixtures')
    link('Read Requested Fixtures', 'Read Stored Fixtures')
    link('Read Stored Fixtures', 'Build API Workload')
next(n for n in w['nodes'] if n['name'] == 'Read Stored Fixtures')['parameters']['jsCode'] = open('src/sync/wf05-merge-stored.js').read()
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False)
print('ok')
