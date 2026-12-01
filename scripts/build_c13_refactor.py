#!/usr/bin/env python3
"""WF-C13 refactor (2026-12-01): scoped reads instead of 7 full tables, CAS on status for every withdrawal, queue guard.
Rebuilds workflows/WF-C13...json from the pre-refactor copy in backups/2026-12-01/c13-original.json (written on first
run), so it is idempotent. Planner = src/c13/plan-original.js wrapped by src/c13/scoped-sources.js + plan-wrapper.js."""
import json, glob, os, uuid
p = glob.glob('workflows/*__nBvagnzJMjpXBjLS.json')[0]
bk = 'backups/2026-12-01/c13-original.json'
if not os.path.exists(bk):
    os.makedirs(os.path.dirname(bk), exist_ok=True)
    json.dump(json.load(open(p)), open(bk, 'w'), indent=2, ensure_ascii=False)
w = json.load(open(bk)); cur = json.load(open(p))
for k in ('versionId', 'activeVersionId', 'updatedAt'):
    if k in cur: w[k] = cur[k]
T = {'events': 'AJiefeycRN7rKKNX', 'changes': 'fwKnszlOq7Z8VHlJ', 'classes': '3Y5TDhzXen7VC7fM', 'insights': '2lYRaLSXfIzZzAfE',
     'drafts': 'yhmyXTcpK2hvrAej', 'content': 'OQu4zDblqa7iU46w', 'queue': 'uLmtugZdxiV2Dq1O'}
OLD = ['Read Events', 'Read Changes', 'Read Classifications', 'Read Insights', 'Read Drafts', 'Read Content', 'Read Queue']
w['nodes'] = [n for n in w['nodes'] if n['name'] not in OLD]
for k in OLD: w['connections'].pop(k, None)
def nid(s): return str(uuid.uuid5(uuid.NAMESPACE_URL, 'c13-refactor/' + s))
def read(name, table, conds, once, pos, note=None):
    n = {'id': nid(name), 'name': name, 'type': 'n8n-nodes-base.dataTable', 'typeVersion': 1.1, 'position': pos, 'alwaysOutputData': True,
         'parameters': {'resource': 'row', 'operation': 'get', 'dataTableId': {'__rl': True, 'mode': 'list', 'value': T[table]},
                        'returnAll': True, 'matchType': 'allConditions', 'filters': {'conditions': conds}}}
    if once: n['executeOnce'] = True
    if note: n['notes'] = note
    return n
def eq(k, v, c='eq'): return {'keyName': k, 'condition': c, 'keyValue': v}
BYKEY = "={{ $json.key }}"
def emit(name, expr, pos, note):
    # one item per key; a sentinel when empty so the per-item lookup still runs (and finds nothing)
    code = (f"// {note}\nconst keys=[...new Set(({expr}).filter(k=>k!=null&&k!=='').map(String))];\n"
            "return (keys.length?keys:['__none__']).map(key=>({json:{key}}));")
    return {'id': nid(name), 'name': name, 'type': 'n8n-nodes-base.code', 'typeVersion': 2, 'position': pos,
            'parameters': {'mode': 'runOnceForAllItems', 'jsCode': code}}
rows = "n=>{try{return $(n).all().map(i=>i.json).filter(r=>r&&r.id!=null);}catch(e){return [];}}"
X, Y = 224, 400
chain = [
    read('Read Non-Current Events', 'events', [eq('is_current', '={{ false }}')], True, [X, Y], 'Only events marked not current (the planner ignores the rest).'),
    read('Read Withdrawn Changes', 'changes', [eq('processing_status', 'WITHDRAWN')], True, [X + 200, Y]),
    read('Read Open Final Changes', 'changes', [eq('change_type', 'FULLTIME'), eq('processing_status', 'WITHDRAWN', 'neq')], True, [X + 400, Y],
         'The only changes obsoleteFinal() can newly flag.'),
    emit('Emit Event Keys', f"({rows})('Read Non-Current Events').filter(e=>e.is_current===false).map(e=>e.event_key)", [X + 600, Y], 'Event keys of non-current events.'),
    read('Read Changes By Event', 'changes', [eq('event_key', BYKEY)], False, [X + 800, Y]),
]
plan_bad = {'id': nid('Plan Bad Changes'), 'name': 'Plan Bad Changes', 'type': 'n8n-nodes-base.code', 'typeVersion': 2, 'position': [X + 1000, Y],
            'parameters': {'mode': 'runOnceForAllItems', 'jsCode': ''}}
chain += [plan_bad,
    read('Read Classifications By Change', 'classes', [eq('change_key', BYKEY)], False, [X + 1200, Y]),
    emit('Emit Bad Change Keys (Insights)', "$('Plan Bad Changes').all().map(i=>i.json.key).filter(k=>k!=='__none__')", [X + 1400, Y], 'Insights linked directly to a bad change.'),
    read('Read Insights By Change', 'insights', [eq('change_key', BYKEY)], False, [X + 1600, Y]),
    emit('Emit Bad Classification Keys', f"({rows})('Read Classifications By Change').map(r=>r.classification_key)", [X + 1800, Y], 'Insights linked to a bad classification.'),
    read('Read Insights By Classification', 'insights', [eq('classification_key', BYKEY)], False, [X + 2000, Y]),
    emit('Emit Bad Insight Keys (Drafts)', f"[...({rows})('Read Insights By Change'),...({rows})('Read Insights By Classification')].map(r=>r.insight_key)", [X + 2200, Y], 'Drafts of bad insights.'),
    read('Read Drafts By Insight', 'drafts', [eq('insight_key', BYKEY)], False, [X + 2400, Y]),
    emit('Emit Bad Draft Keys (Content)', f"({rows})('Read Drafts By Insight').map(r=>r.draft_key)", [X + 2600, Y], 'Content of bad drafts.'),
    read('Read Content By Draft', 'content', [eq('draft_key', BYKEY)], False, [X + 2800, Y]),
    emit('Emit Bad Insight Keys (Content)', f"[...({rows})('Read Insights By Change'),...({rows})('Read Insights By Classification')].map(r=>r.insight_key)", [X + 3000, Y], 'Content of bad insights.'),
    read('Read Content By Insight', 'content', [eq('insight_key', BYKEY)], False, [X + 3200, Y]),
    emit('Emit Bad Draft Keys (Queue)', f"({rows})('Read Drafts By Insight').map(r=>r.draft_key)", [X + 3400, Y], 'Queue rows of bad drafts.'),
    read('Read Queue By Draft', 'queue', [eq('draft_key', BYKEY)], False, [X + 3600, Y]),
    emit('Emit Bad Content IDs (Queue)', f"[...({rows})('Read Content By Draft'),...({rows})('Read Content By Insight')].map(r=>r.content_id)", [X + 3800, Y], 'Queue rows of bad content.'),
    read('Read Queue By Content', 'queue', [eq('content_id', BYKEY)], False, [X + 4000, Y]),
]
orig = open('src/c13/plan-original.js').read()
shim = open('src/c13/scoped-sources.js').read()
wrap = open('src/c13/plan-wrapper.js').read()
scoped = orig.replace("const rows=n=>$(n).all()", "const rows=n=>__all(n)", 1)
assert scoped != orig
plan = next(n for n in w['nodes'] if n['name'] == 'Plan Source Withdrawals')
plan['parameters']['jsCode'] = shim + '\n' + wrap.replace('/*ORIGINAL*/', scoped)
# Plan Bad Changes = the same planner, used only for its Changes decision set (bad change keys, withdrawn or not)
plan_bad['parameters']['jsCode'] = (shim + "\n// Bad change keys = every change the planner treats as bad (including already WITHDRAWN ones).\n"
    + "const __p=(()=>{\n" + scoped.replace("return [{json:{actions,stamp,counts:", "return [{json:{badChanges:[...badChanges],actions,stamp,counts:", 1) + "\n})()[0].json;\n"
    + "return (__p.badChanges.length?__p.badChanges:['__none__']).map(key=>({json:{key}}));")
assert 'badChanges:[...badChanges]' in plan_bad['parameters']['jsCode']
w['nodes'] += [n for n in chain if n is not plan_bad] + [plan_bad]
# Plan Bad Changes reads descendants that are not loaded yet -> they resolve to [] there (only Changes matter)
c = w['connections']
names = ['Read Fixture Snapshots'] + [n['name'] for n in chain] + ['Plan Source Withdrawals']
for a, b in zip(names, names[1:]):
    c[a] = {'main': [[{'node': b, 'type': 'main', 'index': 0}]]}
# CAS: a withdrawal applies only if the row still has the status the planner saw (duplicate key condition replaced)
CAS = {'Withdraw Changes': ['processing_status'], 'Withdraw Classifications': ['classification_status', 'record_status'],
       'Withdraw Insights': ['insight_status'], 'Withdraw Drafts': ['generation_status', 'approval_status'],
       'Withdraw Content': ['validation_status'], 'Withdraw Queue': ['queue_status']}
for n in w['nodes']:
    if n['name'] in CAS:
        conds = n['parameters']['filters']['conditions']
        base = [conds[0], conds[1]]
        n['parameters']['filters']['conditions'] = base + [eq(f, '={{ $json.' + f + ' }}') for f in CAS[n['name']]]
res = next(n for n in w['nodes'] if n['name'] == 'Build Reconciliation Result')
res['parameters']['jsCode'] = ("const p=$('Plan Source Withdrawals').first().json;\n"
    "const applied={};for(const k of ['Changes','Classifications','Insights','Drafts','Content','Queue']){try{const c=$('Confirm '+k+' Withdrawals').first().json;applied[k]=c.count;}catch(e){applied[k]=0;}}\n"
    "const missed=Object.keys(applied).filter(k=>applied[k]<(p.counts[k]||0));\n"
    "return [{json:{execution_id:String($execution.id),workflow_name:$workflow.name,event_type:Object.values(p.counts).some(n=>n>0)?'WARN':'SUCCESS',"
    "message:'Source correction reconciliation completed'+(missed.length?' (status changed before withdrawal: '+missed.join(', ')+'; retried next run)':''),"
    "records_processed:Object.values(p.counts).reduce((a,b)=>a+b,0),details:{...p.counts,applied,needs_review:p.needs_review||[]}}}];")
for s in w['nodes']:
    if s['type'].endswith('stickyNote') and s['name'] == 'Workflow Description':
        s['parameters']['content'] = s['parameters']['content'].replace(
            '**Data tables:** 05 (get); 17, 18, 19, 20, 10, 12 (get/update); 04 (get)',
            '**Data tables (refactor 2026-12-01):** scoped reads only — 05 non-current events; 17 withdrawn, event-linked and open FULLTIME changes; '
            '18/19/20/10/12 rows linked to a bad change, by key (get/update with status CAS); 04 fixtures synced in the last 7 days. '
            'Queue rows PUBLISHING/CHECKING/UNKNOWN or under an active claim are never cancelled (needs_review).')
        s['parameters']['height'] = 470
# keep the node group consistent: drop removed nodes, add the new read chain
live_ids = {n['id'] for n in w['nodes']}
for g in w.get('nodeGroups') or []:
    if g.get('name') == 'Validated Source Analysis':
        g['nodeIds'] = [i for i in g['nodeIds'] if i in live_ids] + [n['id'] for n in chain if n['id'] not in g['nodeIds']]
    else:
        g['nodeIds'] = [i for i in g['nodeIds'] if i in live_ids]
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False); print('ok', len(w['nodes']), 'nodes')
