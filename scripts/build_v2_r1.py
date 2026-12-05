#!/usr/bin/env python3
"""Build the n8n JSON for LR V2-R1 Renderer and LR V2-M1 V2 Media Delivery from the tested Code-node files.

  python3 scripts/build_v2_r1.py [--out DIR]     (default DIR: workflows/)
Writes DIR/LR-V2-R1-Renderer-SHADOW-inactive__DDGrTdSchQN4miCL.json and DIR/LR-V2-M1-V2-Media-Delivery__VEH2KJA52Cs4BEI5.json
({name, nodes, connections, settings}; create them on the server inactive, then rename the files with the real ids).
Reads only repo files: src/v2r1, src/v2m1, src/render/night-pitch-core.js, the WF-27 export (story render chain, via
scripts/copy_wf27_story_nodes.py) and the Q1 export (logging nodes). Writes nothing to any server.
Node ids are derived from the workflow and node names, so rebuilding gives the same file.
Wiring is checked by tests/v2r1-build.test.js.
"""
import copy, json, os, pathlib, sys, uuid

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from copy_wf27_story_nodes import story_nodes  # noqa: E402

V2_MEDIA_BLOBS_TABLE_ID = 'swA8nS6vwvr1SxcG'  # V2_media_blobs, created 3 Dec
T = {
    'settings': ('bl0jvgb6SXRemPcx', 'V2_settings'),
    'queue': ('4uFYDFxF5nOptshQ', 'V2_publish_queue'),
    'fixtures': ('Aj3qo0erZYZh5cEF', '04_fixtures'),
    'standings': ('zOfDyM5LURQBGcfk', '08_standings'),
    'team_codes': ('SLKM8RXLiJfCkM7D', None),   # WF-17 "Read v4 Team Codes"
    'h2h': ('jeJvSdJrhfcIsTwA', None),          # WF-17 "Read v4 H2H Cache" (28_fixture_h2h_cache)
    'blobs': (V2_MEDIA_BLOBS_TABLE_ID, 'V2_media_blobs'),
}
Q1 = ROOT / 'workflows' / 'LR-V2-Q1-Queue-Step-Enqueue-SHADOW-inactive__mOviNZ6LRBhJbuIP.json'
R1_FILE, M1_FILE = 'LR-V2-R1-Renderer-SHADOW-inactive__DDGrTdSchQN4miCL.json', 'LR-V2-M1-V2-Media-Delivery__VEH2KJA52Cs4BEI5.json'
R1_NAME, M1_NAME = 'LR V2-R1 — Renderer (SHADOW, inactive)', 'LR V2-M1 — V2 Media Delivery'
MEDIA_PATH = 'leaguesroundup-v2-media'  # static path; the key is ?asset=<32 hex> (WF-C15 pattern)
ERROR_WORKFLOW = 'eCD4YLeC7sGIsiWt'  # WF-C02

# Node code = these files joined with '\n', in this order (top comment of src/v2r1/sha256.js).
CORE, SHA = 'src/render/night-pitch-core.js', 'src/v2r1/sha256.js'
CODE = {
    'Select Rows': ['src/v2r1/select-rows.js'],
    'Fixture Keys': ['src/v2r1/fixture-keys.js'],
    'Context Keys': ['src/v2r1/context-keys.js'],
    'Render Cards': [CORE, SHA, 'src/v2r1/glue-common.js', 'src/v2r1/render-cards.js'],
    'Render Upcoming Story': [CORE, SHA, 'src/v2r1/glue-common.js', 'src/v2r1/render-upcoming-story.js'],
    'Prepare Story Rows': ['src/v2r1/prepare-story-rows.js'],
    'Emit Story Slide': [SHA, 'src/v2r1/emit-story-slide.js'],
    'Render Story Errors': ['src/v2r1/story-error-slides.js'],
    'Encode Story Errors': ['src/v2r1/story-error-slides.js'],
    'Plan Writes': [SHA, 'src/v2r1/plan-writes.js'],
    'CAS Cleanup': ['src/v2r1/cas-cleanup.js'],
    'Build Logs': ['src/v2r1/build-logs.js'],
    'Validate Key': ['src/v2m1/validate-key.js'],
    'Authorize Delivery': [SHA, 'src/v2m1/authorize.js'],
    'Prepare JPEG': ['src/v2m1/prepare-jpeg.js'],
}
# Small pass-through Code nodes (no logic worth a file).
INLINE = {
    'Rows For Render': "// Context reads done: the selected rows again, one item each, for Route by Kind.\n"
                       "return $('Select Rows').all().map(i => ({ json: i.json }));\n",
    'Plan For Updates': "// Blobs inserted (or none): the CAS updates of Plan Writes, for Split Out Updates.\n"
                        "return [{ json: { updates: $('Plan Writes').first().json.updates } }];\n",
    'Selected Ids': "// Re-read Rows runs once per item: every selected row by id (CAS Cleanup fails the run if one is missing).\n"
                    "return $('Select Rows').all().map(i => ({ json: { id: i.json.queue_row_id } }));\n",
}


def code_of(name):
    return '\n'.join((ROOT / f).read_text(encoding='utf-8') for f in CODE[name])


class Builder:
    def __init__(self, wf_name):
        self.wf_name, self.nodes, self.conn = wf_name, [], {}

    def id_for(self, name):
        return str(uuid.uuid5(uuid.NAMESPACE_URL, 'n8n-implementation/' + self.wf_name + '/' + name))

    def add(self, name, type_, params, pos, tv=1, **extra):
        n = {'id': self.id_for(name), 'name': name, 'type': type_, 'typeVersion': tv, 'position': pos, 'parameters': params}
        n.update(extra)
        self.nodes.append(n)
        return n

    def adopt(self, node, pos, name=None, **extra):
        """Add a node copied from another export, with a new id derived from its (new) name."""
        n = copy.deepcopy(node)
        if name:
            n['name'] = name
        n['id'], n['position'] = self.id_for(n['name']), pos
        n.update(extra)
        self.nodes.append(n)
        return n

    def code(self, name, pos, **extra):
        js = INLINE[name] if name in INLINE else code_of(name)
        return self.add(name, 'n8n-nodes-base.code', {'mode': 'runOnceForAllItems', 'jsCode': js}, pos, 2, **extra)

    def link(self, a, b, out=0, inp=0):
        outs = self.conn.setdefault(a, {'main': []})['main']
        while len(outs) <= out:
            outs.append([])
        outs[out].append({'node': b, 'type': 'main', 'index': inp})

    def chain(self, *names):
        for a, b in zip(names, names[1:]):
            self.link(a, b)


def DT(key):
    tid, cached = T[key]
    d = {'__rl': True, 'mode': 'id', 'value': tid}
    if cached:
        d['cachedResultName'] = cached
    return d


def cond(key, value, op='eq'):
    return {'keyName': key, 'condition': op, 'keyValue': value}


def read(b, name, table, pos, conds=None, match='allConditions', once=True, **extra):
    """dataTable get, the shape of build_v2_06.py read(): returnAll, alwaysOutputData; once=False runs per input item."""
    p = {'resource': 'row', 'operation': 'get', 'dataTableId': DT(table), 'returnAll': True}
    if conds:
        p.update({'matchType': match, 'filters': {'conditions': conds}})
    kw = {'alwaysOutputData': True}
    if once:
        kw['executeOnce'] = True
    kw.update(extra)
    return b.add(name, 'n8n-nodes-base.dataTable', p, pos, 1.1, **kw)


def update(b, name, pos, columns):
    """CAS update of V2_publish_queue: id + status + updated_at must still be what Select Rows read."""
    p = {'resource': 'row', 'operation': 'update', 'dataTableId': DT('queue'), 'matchType': 'allConditions',
         'filters': {'conditions': [cond('id', '={{ $json.id }}'), cond('status', '={{ $json.expected_status }}'),
                                    cond('updated_at', '={{ $json.expected_updated_at }}')]},
         'columns': {'mappingMode': 'defineBelow', 'value': {c: '={{ $json.data.%s }}' % c for c in columns}, 'schema': []}}
    return b.add(name, 'n8n-nodes-base.dataTable', p, pos, 1.1, alwaysOutputData=True, onError='continueRegularOutput')


def if_true(b, name, expr, pos):
    """IF node, WF-C15 style: a boolean expression must be true."""
    p = {'conditions': {'options': {'caseSensitive': True, 'typeValidation': 'strict', 'version': 2}, 'combinator': 'and',
                        'conditions': [{'leftValue': '={{ %s }}' % expr, 'rightValue': True,
                                        'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}]},
         'options': {}}
    return b.add(name, 'n8n-nodes-base.if', p, pos, 2.3)


def switch(b, name, rules, pos):
    """Switch v3.2 (shape of the Dashboard "Route" node): one output per (outputKey, boolean expression), in order."""
    values = [{'outputKey': key, 'conditions': {
        'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'strict'}, 'combinator': 'and',
        'conditions': [{'leftValue': '={{ %s }}' % expr, 'rightValue': True,
                        'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}]}}
              for key, expr in rules]
    return b.add(name, 'n8n-nodes-base.switch', {'rules': {'values': values}, 'options': {}}, pos, 3.2)


def merge(b, name, n_inputs, pos):
    return b.add(name, 'n8n-nodes-base.merge', {'mode': 'append', 'numberInputs': n_inputs}, pos, 3.2)


def split_out(b, name, field, pos, dest=None):
    opts = {'destinationFieldName': dest} if dest else {}
    return b.add(name, 'n8n-nodes-base.splitOut', {'fieldToSplitOut': field, 'include': 'noOtherFields', 'options': opts},
                 pos, 1, alwaysOutputData=True)


R1_NOTE = """## LR V2-R1 — Renderer (SHADOW, inactive)
INACTIVE; the 10-min schedule stays off until G3 / cutover. Run manually at a quiet hour.
Fails closed unless V2_settings mode = SHADOW and publish_enabled = false. No API-Football calls; no publishing.
Per run: up to 3 DRAFT/APPROVED Instagram dry_run rows of V2_publish_queue (not REEL_*) -> JPEGs (cards 1080x1350,
stories 1080x1920) -> V2_media_blobs rows -> CAS update (id + status + updated_at) to RENDERED / RENDERED_V2R1 with
rendered_media_json URLs served by LR V2-M1; a failed render adds render_attempts (3 -> FAILED / RENDER_FAILED).
Blobs of a row whose CAS lost are deleted. Logs v2_runs + v2_state_transitions like Q1.
Source: n8n_implementation/src/v2r1/ (+ src/render/night-pitch-core.js, WF-27 story chain), built by
scripts/build_v2_r1.py; tests/v2r1-*.test.js. Spec: docs/superpowers/specs/2026-12-03-v2-r1-renderer-design.md"""

M1_NOTE = """## LR V2-M1 — V2 Media Delivery
Public, read-only: GET /webhook/leaguesroundup-v2-media?asset=<asset_key> serves one V2_media_blobs JPEG.
Serves only a 32-lowercase-hex key with exactly one blob, whose V2_publish_queue row is alive (not SUPERSEDED / EXPIRED /
CANCELLED / FAILED) and whose bytes match the stored SHA256. Anything else: 404, empty body. Always Cache-Control: no-store.
No listing. Writes nothing. Same stance as WF-C15.
Source: n8n_implementation/src/v2m1/, built by scripts/build_v2_r1.py; tests/v2m1-delivery.test.js, tests/v2r1-build.test.js"""


def build_r1():
    b = Builder(R1_NAME)
    X = lambda i: 224 * i
    b.add('Manual Run', 'n8n-nodes-base.manualTrigger', {}, [X(0), 0])
    b.add('Every 10 min (inactive)', 'n8n-nodes-base.scheduleTrigger',
          {'rule': {'interval': [{'field': 'minutes', 'minutesInterval': 10}]}}, [X(0), 200], 1.4)
    read(b, 'Read V2 Settings', 'settings', [X(1), 100])
    read(b, 'Read Draft Rows', 'queue', [X(2), 100], [cond('status', 'DRAFT'), cond('status', 'APPROVED')], match='anyCondition')
    b.code('Select Rows', [X(3), 100])
    b.add('Generate Key Pool', 'n8n-nodes-base.crypto',
          {'action': 'generate', 'dataPropertyName': 'key_pool', 'encodingType': 'hex', 'stringLength': 640}, [X(4), 100], 2)
    b.code('Fixture Keys', [X(5), 100])
    read(b, 'Read Fixtures', 'fixtures', [X(6), 100], [cond('fixture_id', '={{ String($json.fixture_id) }}')], once=False)
    b.code('Context Keys', [X(7), 100])
    read(b, 'Read Standings', 'standings', [X(8), -100], [cond('team_id', '={{ String($json.home_team_id) }}'),
         cond('team_id', '={{ String($json.away_team_id) }}'), cond('competition_id', '={{ String($json.competition_id) }}')],
         match='anyCondition', once=False)
    read(b, 'Read Team Codes', 'team_codes', [X(8), 100], [cond('team_id', '={{ String($json.home_team_id) }}'),
         cond('team_id', '={{ String($json.away_team_id) }}')], match='anyCondition', once=False)
    read(b, 'Read H2H Cache', 'h2h', [X(8), 300], [cond('fixture_id', '={{ String($json.fixture_id) }}')], once=False)
    merge(b, 'Context Read', 3, [X(9), 100])
    b.code('Rows For Render', [X(10), 100])
    switch(b, 'Route by Kind', [('card', "$json.kind === 'card'"), ('upcoming_story', "$json.kind === 'upcoming_story'"),
                                ('standings_story', "$json.kind === 'standings_story'")], [X(11), 100])
    b.code('Render Cards', [X(12), -300])
    b.code('Render Upcoming Story', [X(12), -100])
    b.code('Prepare Story Rows', [X(12), 200])

    story = story_nodes()
    b.adopt(story['gate'], [X(13), 200])
    names = []
    for i, n in enumerate(story['nodes']):
        extra = {'onError': 'continueErrorOutput'} if n['name'] in ('Render Standings Story', 'Encode Story JPEG') else {}
        b.adopt(n, [X(14 + i), 100], **extra)
        names.append(n['name'])
    b.code('Emit Story Slide', [X(19), 100])
    b.code('Render Story Errors', [X(18), 400])
    b.code('Encode Story Errors', [X(19), 400])
    merge(b, 'Collect Slides', 6, [X(20), 0])
    b.code('Plan Writes', [X(21), 0])

    split_out(b, 'Split Out Blobs', 'blobs', [X(22), 0])
    if_true(b, 'Has Blob?', "typeof $json.asset_key === 'string' && $json.asset_key.length === 32", [X(23), 0])
    blob_cols = ['asset_key', 'queue_row_id', 'publish_key', 'slide_no', 'sha256', 'width', 'height', 'bytes', 'data_base64',
                 'template', 'created_at', 'is_test']
    b.add('Insert Blobs', 'n8n-nodes-base.dataTable', {
        'resource': 'row', 'operation': 'insert', 'dataTableId': DT('blobs'),
        'columns': {'mappingMode': 'defineBelow', 'value': {c: '={{ $json.%s }}' % c for c in blob_cols}, 'schema': []},
        'options': {}}, [X(24), -100], 1.1)
    b.code('Plan For Updates', [X(25), 0], executeOnce=True)
    split_out(b, 'Split Out Updates', 'updates', [X(26), 0])
    switch(b, 'Route Update', [('rendered', "$json.data.status === 'RENDERED'"), ('failed', "$json.data.status === 'FAILED'"),
                               ('retry', '!$json.data.status')], [X(27), 0])
    update(b, 'CAS Rendered', [X(28), -200],
           ['status', 'status_reason', 'rendered_media_json', 'media_sha256', 'render_key', 'last_error', 'updated_at'])
    update(b, 'CAS Failed', [X(28), 0], ['status', 'status_reason', 'last_error', 'render_attempts', 'updated_at'])
    update(b, 'CAS Retry', [X(28), 200], ['last_error', 'render_attempts', 'updated_at'])
    merge(b, 'Updates Done', 3, [X(29), 0])
    b.code('Selected Ids', [X(30), 0])
    read(b, 'Re-read Rows', 'queue', [X(31), 0], [cond('id', '={{ $json.id }}')], once=False)
    b.code('CAS Cleanup', [X(32), 0])
    split_out(b, 'Split Out Asset Keys', 'asset_keys', [X(33), 0], dest='asset_key')
    if_true(b, 'Has Key?', "typeof $json.asset_key === 'string' && $json.asset_key.length === 32", [X(34), 0])
    b.add('Delete Blobs', 'n8n-nodes-base.dataTable', {
        'resource': 'row', 'operation': 'deleteRows', 'dataTableId': DT('blobs'), 'matchType': 'allConditions',
        'filters': {'conditions': [cond('asset_key', '={{ $json.asset_key }}')]}}, [X(35), -100], 1.1, alwaysOutputData=True)
    b.code('Build Logs', [X(36), 0], executeOnce=True)

    # Logging: Q1's nodes after its "Build Logs", unchanged except the v2_runs inserts' names.
    q1 = json.loads(Q1.read_text(encoding='utf-8'))
    q1n = {n['name']: n for n in ((q1.get('activeVersion') or {}).get('nodes') or q1['nodes'])}
    b.adopt(q1n['Has Transitions?'], [X(37), 0])
    b.adopt(q1n['Insert State Transitions'], [X(38), -100])
    b.adopt(q1n['Build Run Row'], [X(39), -100])
    b.adopt(q1n['Insert v2_runs'], [X(40), -100], name='Log Run (v2_runs)')
    b.adopt(q1n['Has Run To Log?'], [X(38), 100])
    b.adopt(q1n['Build Run Row (no trans)'], [X(39), 100])
    b.adopt(q1n['Insert v2_runs (no trans)'], [X(40), 100], name='Log Run (v2_runs, no transitions)')
    b.add('About V2-R1', 'n8n-nodes-base.stickyNote', {'width': 560, 'height': 380, 'content': R1_NOTE}, [-640, -420])

    for t in ('Manual Run', 'Every 10 min (inactive)'):
        b.link(t, 'Read V2 Settings')
    b.chain('Read V2 Settings', 'Read Draft Rows', 'Select Rows', 'Generate Key Pool', 'Fixture Keys', 'Read Fixtures', 'Context Keys')
    for i, r in enumerate(('Read Standings', 'Read Team Codes', 'Read H2H Cache')):
        b.link('Context Keys', r)
        b.link(r, 'Context Read', inp=i)
    b.chain('Context Read', 'Rows For Render', 'Route by Kind')
    b.link('Route by Kind', 'Render Cards', out=0)
    b.link('Route by Kind', 'Render Upcoming Story', out=1)
    b.link('Route by Kind', 'Prepare Story Rows', out=2)
    b.link('Prepare Story Rows', 'Story Rows Ready?')
    b.link('Story Rows Ready?', names[0], out=0)
    b.chain(*names, 'Emit Story Slide')
    b.link('Render Standings Story', 'Render Story Errors', out=1)
    b.link('Encode Story JPEG', 'Encode Story Errors', out=1)
    for i, src in enumerate(('Render Cards', 'Render Upcoming Story', 'Emit Story Slide')):
        b.link(src, 'Collect Slides', inp=i)
    b.link('Story Rows Ready?', 'Collect Slides', out=1, inp=3)
    b.link('Render Story Errors', 'Collect Slides', inp=4)
    b.link('Encode Story Errors', 'Collect Slides', inp=5)
    b.chain('Collect Slides', 'Plan Writes', 'Split Out Blobs', 'Has Blob?', 'Insert Blobs', 'Plan For Updates')
    b.link('Has Blob?', 'Plan For Updates', out=1)
    b.chain('Plan For Updates', 'Split Out Updates', 'Route Update')
    for i, u in enumerate(('CAS Rendered', 'CAS Failed', 'CAS Retry')):
        b.link('Route Update', u, out=i)
        b.link(u, 'Updates Done', inp=i)
    b.chain('Updates Done', 'Selected Ids', 'Re-read Rows', 'CAS Cleanup', 'Split Out Asset Keys', 'Has Key?', 'Delete Blobs', 'Build Logs')
    b.link('Has Key?', 'Build Logs', out=1)
    b.chain('Build Logs', 'Has Transitions?', 'Insert State Transitions', 'Build Run Row', 'Log Run (v2_runs)')
    b.link('Has Transitions?', 'Has Run To Log?', out=1)
    b.chain('Has Run To Log?', 'Build Run Row (no trans)', 'Log Run (v2_runs, no transitions)')

    settings = {'executionOrder': 'v1', 'timezone': 'Asia/Riyadh', 'errorWorkflow': ERROR_WORKFLOW, 'saveManualExecutions': True,
                'saveDataErrorExecution': 'all', 'saveDataSuccessExecution': 'none', 'executionTimeout': 600,
                'availableInMCP': True}
    return {'name': R1_NAME, 'nodes': b.nodes, 'connections': b.conn, 'settings': settings}


def build_m1():
    b = Builder(M1_NAME)
    X = lambda i: 224 * i
    no_store = {'name': 'Cache-Control', 'value': 'no-store'}
    b.add('Serve V2 Media', 'n8n-nodes-base.webhook',
          {'httpMethod': 'GET', 'path': MEDIA_PATH, 'authentication': 'none', 'responseMode': 'responseNode', 'options': {}},
          [X(0), 100], 2.2, webhookId=str(uuid.uuid5(uuid.NAMESPACE_URL, 'n8n-implementation/' + M1_NAME + '/webhook')))
    b.code('Validate Key', [X(1), 100])
    if_true(b, 'Key Valid?', '$json.valid === true', [X(2), 100])
    b.add('Read One Blob', 'n8n-nodes-base.dataTable', {
        'resource': 'row', 'operation': 'get', 'dataTableId': DT('blobs'), 'returnAll': False, 'limit': 2,
        'matchType': 'allConditions', 'filters': {'conditions': [cond('asset_key', "={{ $('Validate Key').first().json.asset_key }}")]}},
        [X(3), 0], 1.1, executeOnce=True, alwaysOutputData=True)
    b.add('Read Queue Row', 'n8n-nodes-base.dataTable', {
        'resource': 'row', 'operation': 'get', 'dataTableId': DT('queue'), 'returnAll': True,
        'matchType': 'allConditions', 'filters': {'conditions': [cond('id', "={{ $('Read One Blob').first().json.queue_row_id ?? -1 }}")]}},
        [X(4), 0], 1.1, executeOnce=True, alwaysOutputData=True)
    b.code('Authorize Delivery', [X(5), 0])
    if_true(b, 'Serve?', '$json.serve === true', [X(6), 0])
    b.code('Prepare JPEG', [X(7), -100])
    b.add('Return JPEG', 'n8n-nodes-base.respondToWebhook', {
        'respondWith': 'binary', 'responseDataSource': 'set', 'inputFieldName': 'data',
        'options': {'responseCode': 200, 'responseHeaders': {'entries': [{'name': 'Content-Type', 'value': 'image/jpeg'}, no_store]}}},
        [X(8), -100], 1.5)
    b.add('Return 404', 'n8n-nodes-base.respondToWebhook', {
        'respondWith': 'noData', 'options': {'responseCode': 404, 'responseHeaders': {'entries': [no_store]}}}, [X(8), 200], 1.5)
    b.add('About V2-M1', 'n8n-nodes-base.stickyNote', {'width': 520, 'height': 300, 'content': M1_NOTE}, [-600, -380])
    b.chain('Serve V2 Media', 'Validate Key', 'Key Valid?', 'Read One Blob', 'Read Queue Row', 'Authorize Delivery', 'Serve?',
            'Prepare JPEG', 'Return JPEG')
    b.link('Key Valid?', 'Return 404', out=1)
    b.link('Serve?', 'Return 404', out=1)
    settings = {'executionOrder': 'v1', 'timezone': 'Asia/Riyadh', 'errorWorkflow': ERROR_WORKFLOW, 'saveManualExecutions': True,
                'saveDataErrorExecution': 'all', 'saveDataSuccessExecution': 'none', 'executionTimeout': 110,
                'callerPolicy': 'workflowsFromSameOwner', 'availableInMCP': True}
    return {'name': M1_NAME, 'nodes': b.nodes, 'connections': b.conn, 'settings': settings}


def main(argv):
    out = pathlib.Path(argv[argv.index('--out') + 1]) if '--out' in argv else ROOT / 'workflows'
    out.mkdir(parents=True, exist_ok=True)
    for fname, wf in ((R1_FILE, build_r1()), (M1_FILE, build_m1())):
        (out / fname).write_text(json.dumps(wf, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print('wrote', os.path.relpath(out / fname, ROOT) if str(out).startswith(str(ROOT)) else out / fname,
              len(wf['nodes']), 'nodes')


if __name__ == '__main__':
    main(sys.argv[1:])
