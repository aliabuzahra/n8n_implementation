#!/usr/bin/env python3
"""WF-26: replace the full reads of AI drafts (13.7 MB), queue and publications with reads scoped to the fixtures in
the selection window, plus time-based safety reads (2026-12-01; OOM crash 2026-11-30 23:00Z in Read Existing Queue).
The old node names become Code nodes that merge the scoped reads, so every consumer is unchanged.
Duplicate protection never depends on the per-fixture lookups alone: queue rows created and publications made in the
last 7 days are always loaded too. Idempotent: rebuilds from backups/2026-12-01/wf26-original.json."""
import json, glob, os, uuid
p = glob.glob('workflows/*__qDHcbLEBfMu7UFWA.json')[0]
bk = 'backups/2026-12-01/wf26-original.json'
if not os.path.exists(bk):
    os.makedirs(os.path.dirname(bk), exist_ok=True); json.dump(json.load(open(p)), open(bk, 'w'), indent=2, ensure_ascii=False)
w = json.load(open(bk)); cur = json.load(open(p))
for k in ('versionId', 'activeVersionId', 'updatedAt'):
    if k in cur: w[k] = cur[k]
D, Q, P = 'yhmyXTcpK2hvrAej', 'uLmtugZdxiV2Dq1O', 'O3O8yARWuWesw7PN'
old = {n['name']: n for n in w['nodes']}
drafts_filters = old['Read AI Content Drafts']['parameters']['filters']['conditions']
REPLACED = ['Read AI Content Drafts', 'Read Existing Queue', 'Read Existing Publications']
removed_ids = {old[n]['id'] for n in REPLACED}
w['nodes'] = [n for n in w['nodes'] if n['name'] not in REPLACED]
for n in REPLACED: w['connections'].pop(n, None)
def nid(s): return str(uuid.uuid5(uuid.NAMESPACE_URL, 'wf26-scoped/' + s))
def read(name, table, conds, once, pos, note=None):
    n = {'id': nid(name), 'name': name, 'type': 'n8n-nodes-base.dataTable', 'typeVersion': 1.1, 'position': pos, 'alwaysOutputData': True,
         'parameters': {'resource': 'row', 'operation': 'get', 'dataTableId': {'__rl': True, 'mode': 'list', 'value': table},
                        'returnAll': True, 'matchType': 'allConditions', 'filters': {'conditions': conds}}}
    if once: n['executeOnce'] = True
    if note: n['notes'] = note
    return n
def code(name, js, pos):
    return {'id': nid(name), 'name': name, 'type': 'n8n-nodes-base.code', 'typeVersion': 2, 'position': pos, 'parameters': {'mode': 'runOnceForAllItems', 'jsCode': js}}
c = lambda k, cond, v: {'keyName': k, 'condition': cond, 'keyValue': v}
EMIT = ("// 2026-12-01: one item per fixture in the selection window (sentinel when none) for the scoped lookups.\n"
        "let ids=[];try{ids=[...new Set($('Read Stored Fixtures').all().map(i=>i.json&&i.json.fixture_id).filter(v=>v!=null&&v!=='').map(v=>String(v)))];}catch(e){}\n"
        "return (ids.length?ids:['0']).map(fixture_id=>({json:{fixture_id}}));")
def merge(srcs, why):
    return ("// 2026-12-01: " + why + "\nconst seen=new Set(),out=[];\nfor(const n of " + json.dumps(srcs) + "){let items=[];try{items=$(n).all();}catch(e){}"
            "for(const it of items){const r=it.json;if(!r||r.id==null||seen.has(r.id))continue;seen.add(r.id);out.push({json:r});}}\nreturn out;")
X, Y = 1120, 420
week = "={{ new Date(Date.now() - 7*86400000).toISOString() }}"
like = "={{ '%_' + $json.fixture_id + '_%' }}"
chain = [
    code('Emit Window Fixtures (Drafts)', EMIT, [X + 220, Y]),
    read('Read Drafts By Fixture', D, drafts_filters + [c('fixture_id', 'eq', '={{ Number($json.fixture_id) }}')], False, [X + 440, Y]),
    code('Read AI Content Drafts', merge(['Read Drafts By Fixture'], 'drafts of the fixtures in the selection window only (was every completed draft, ~13.7 MB).'), [X + 660, Y]),
    code('Emit Window Fixtures (Queue)', EMIT, [X + 880, Y]),
    read('Read Queue By Fixture', Q, [c('draft_key', 'like', like)], False, [X + 1100, Y]),
    read('Read Queue Recent', Q, [c('created_at', 'gte', week)], True, [X + 1320, Y], 'Safety net: every queue row created in the last 7 days, whatever the lookups return.'),
    code('Read Existing Queue', merge(['Read Queue By Fixture', 'Read Queue Recent'],
         'queue rows of window fixtures + every row created in the last 7 days (was the whole table). The selector also looks for story '
         'trackers at row ids 1-8; this queue table has no such rows (story rows are 501-507), so nothing is lost.'), [X + 1540, Y]),
    code('Emit Window Fixtures (Publications)', EMIT, [X + 1980, Y]),
    read('Read Publications By Fixture', P, [c('draft_key', 'like', like)], False, [X + 2200, Y]),
    read('Read Publications Recent', P, [c('published_at', 'gte', week)], True, [X + 2420, Y], 'Safety net + 24 h cap estimate: every publication of the last 7 days.'),
    code('Read Existing Publications', merge(['Read Publications By Fixture', 'Read Publications Recent'],
         'publications of window fixtures + every publication of the last 7 days (was the whole table).'), [X + 2640, Y]),
]
w['nodes'] += chain
con = w['connections']
names = ['Read Stored Fixtures'] + [n['name'] for n in chain] + ['Read IG Publishing Quota']
for a, b in zip(names, names[1:]):
    con[a] = {'main': [[{'node': b, 'type': 'main', 'index': 0}]]}
for g in w.get('nodeGroups') or []:
    had = any(i in removed_ids for i in g['nodeIds'])
    g['nodeIds'] = [i for i in g['nodeIds'] if i in {n['id'] for n in w['nodes']}]
    if had: g['nodeIds'] += [n['id'] for n in chain]
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False); print('ok', len(w['nodes']))
