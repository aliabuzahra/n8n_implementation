#!/usr/bin/env python3
"""Build the n8n JSON for LR V2-06 Yesterday Reels Planner from src/v2/*.js and V2-02's queue/logging nodes."""
import json, glob, uuid, copy, sys
src = json.load(open(glob.glob('workflows/*__umDHObrNW7C8f7vi.json')[0])); base = src.get('activeVersion') or src
by = {n['name']: n for n in base['nodes']}
def node(name, type_, params, pos, tv=1, **extra):
    n = {'id': str(uuid.uuid4()), 'name': name, 'type': type_, 'typeVersion': tv, 'position': pos, 'parameters': params}; n.update(extra); return n
DT = lambda tid: {'__rl': True, 'mode': 'id', 'value': tid}
W = "$('Prepare Window').first().json."
def read(name, tid, pos, conds=None):
    p = {'resource': 'row', 'operation': 'get', 'dataTableId': DT(tid), 'returnAll': True}
    if conds: p.update({'matchType': 'allConditions', 'filters': {'conditions': conds}})
    return node(name, 'n8n-nodes-base.dataTable', p, pos, 1.1, alwaysOutputData=True, executeOnce=True)
code = lambda f: open(f).read()
NOTE = ("## V2-06 Yesterday Reels Planner (SHADOW)\nINACTIVE. Replaces WF-36 (Yesterday Reels MVP) in V2.\n"
        "Daily 10:00 Riyadh: yesterday's finished matches in enabled competitions -> two 9:16 reels as DRAFT, dry_run rows in "
        "V2_publish_queue: TOP_RESULTS (up to 5) and BIGGEST_SHOCK (1).\nOnly matches whose goal events add up to the score. "
        "Upset = winner >= 8 table places below the loser. Shared V1 + V2 daily cap. No render, no platform calls.\n"
        "Optional V2_settings: reels_top_results, reels_min_matches, reels_upset_rank_gap.\nSource: n8n_implementation/src/v2/, tests/v2-06.test.js")
nodes = [
    node('Manual Dry Run', 'n8n-nodes-base.manualTrigger', {}, [0, 0]),
    node('Schedule 10:00 Riyadh (inactive until approved)', 'n8n-nodes-base.scheduleTrigger', {'rule': {'interval': [{'field': 'cronExpression', 'expression': '0 10 * * *'}]}}, [0, 200], 1.2),
    node('Prepare Window', 'n8n-nodes-base.code', {'jsCode': code('src/v2/v2-06-prepare-window.js')}, [220, 100], 2),
    read('Read V2 Settings', 'bl0jvgb6SXRemPcx', [440, 100]),
    read('Read Enabled Seasons', 'HGcZY5GdMzcu7cDS', [660, 100]),
    read('Read Fixtures Window', 'Aj3qo0erZYZh5cEF', [880, 100], [{'keyName': 'kickoff_at', 'condition': 'gte', 'keyValue': '={{ ' + W + 'fx_from }}'}, {'keyName': 'kickoff_at', 'condition': 'lt', 'keyValue': '={{ ' + W + 'fx_to }}'}]),
    read('Read Match Events', 'AJiefeycRN7rKKNX', [1100, 100], [{'keyName': 'last_synced_at', 'condition': 'gte', 'keyValue': '={{ ' + W + 'synced_from }}'}]),
    read('Read Match Statistics', 'DBeYlGzIjt2zVB1d', [1320, 100], [{'keyName': 'last_synced_at', 'condition': 'gte', 'keyValue': '={{ ' + W + 'synced_from }}'}]),
    read('Read Standings', 'zOfDyM5LURQBGcfk', [1540, 100]),
    read('Read V1 Publications 24h', 'O3O8yARWuWesw7PN', [1760, 100], [{'keyName': 'createdAt', 'condition': 'gte', 'keyValue': '={{ ' + W + 'pub_from }}'}]),
    read('Read Existing V2 Items', '4uFYDFxF5nOptshQ', [1980, 100], [{'keyName': 'slot_date_riyadh', 'condition': 'gte', 'keyValue': '={{ ' + W + 'q_from }}'}]),
    node('Plan Reels', 'n8n-nodes-base.code', {'jsCode': code('src/v2/v2-06-plan-reels.js')}, [2200, 100], 2),
]
for name, pos in [('Log Run (v2_runs)', [2420, 100]), ('Explode Planned Items', [2640, 100]), ('Upsert V2_publish_queue (DRAFT, dry_run)', [2860, 100]),
                  ('Build State Transitions', [3080, 100]), ('Insert v2_state_transitions', [3300, 100])]:
    n = copy.deepcopy(by[name]); n['id'] = str(uuid.uuid4()); n['position'] = pos
    n['parameters'] = json.loads(json.dumps(n['parameters']).replace("$('Plan Results')", "$('Plan Reels')"))
    nodes.append(n)
nodes.append(node('About V2-06', 'n8n-nodes-base.stickyNote', {'width': 520, 'height': 320, 'content': NOTE}, [-400, -340]))
order = ['Prepare Window', 'Read V2 Settings', 'Read Enabled Seasons', 'Read Fixtures Window', 'Read Match Events', 'Read Match Statistics', 'Read Standings',
         'Read V1 Publications 24h', 'Read Existing V2 Items', 'Plan Reels', 'Log Run (v2_runs)', 'Explode Planned Items',
         'Upsert V2_publish_queue (DRAFT, dry_run)', 'Build State Transitions', 'Insert v2_state_transitions']
conn = {a: {'main': [[{'node': b, 'type': 'main', 'index': 0}]]} for a, b in zip(order, order[1:])}
for t in ('Manual Dry Run', 'Schedule 10:00 Riyadh (inactive until approved)'):
    conn[t] = {'main': [[{'node': 'Prepare Window', 'type': 'main', 'index': 0}]]}
settings = {k: v for k, v in (src.get('settings') or {}).items() if k in ('executionOrder', 'timezone', 'saveManualExecutions', 'executionTimeout', 'availableInMCP')}
settings['errorWorkflow'] = 'eCD4YLeC7sGIsiWt'
json.dump({'name': 'LR V2-06 — Yesterday Reels Planner (SHADOW, inactive)', 'nodes': nodes, 'connections': conn, 'settings': settings}, sys.stdout)
