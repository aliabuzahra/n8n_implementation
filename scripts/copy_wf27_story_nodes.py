#!/usr/bin/env python3
"""Copy WF-27's standings-story render nodes for V2-R1 (read-only on the WF-27 export).

Returns deep copies with new ids:
- nodes: Fetch Story Crests -> Resize Crests -> Group Crests Per League -> Render Standings Story -> Encode Story JPEG.
  Parameters are WF-27's unchanged, except one string in Group Crests Per League: it reads its per-league items
  from $('Verify Fresh Table') in WF-27, and from V2-R1's $('Prepare Story Rows') here.
- gate: WF-27's "Fresh Table Ready?" IF (action == RENDER) renamed "Story Rows Ready?": true -> Fetch Story Crests,
  false -> Prepare Story Rows' failure slide items (they bypass the render chain).

Usage from a build script: `from copy_wf27_story_nodes import story_nodes`; or run it to print the JSON.
"""
import copy
import json
import pathlib
import uuid

ROOT = pathlib.Path(__file__).resolve().parent.parent
WF27 = ROOT / 'workflows' / 'WF-27-Standings-Story-Builder-auto-on-table-change__2W1w5D7WBfVlAwac.json'
CHAIN = ['Fetch Story Crests', 'Resize Crests', 'Group Crests Per League', 'Render Standings Story', 'Encode Story JPEG']
GATE, GATE_NAME = 'Fresh Table Ready?', 'Story Rows Ready?'
PREP_NODE = 'Prepare Story Rows'
OLD_REF, NEW_REF = "$('Verify Fresh Table')", "$('%s')" % PREP_NODE


def _copy(node, name=None):
    n = copy.deepcopy(node)
    n['id'] = str(uuid.uuid4())
    if name:
        n['name'] = name
    return n


def story_nodes():
    wf = json.loads(WF27.read_text(encoding='utf-8'))
    by_name = {n['name']: n for n in ((wf.get('activeVersion') or {}).get('nodes') or wf['nodes'])}
    nodes = [_copy(by_name[name]) for name in CHAIN]
    group = nodes[CHAIN.index('Group Crests Per League')]
    code = group['parameters']['jsCode']
    assert code.count(OLD_REF) == 1, 'Group Crests Per League must read Verify Fresh Table exactly once'
    group['parameters']['jsCode'] = code.replace(OLD_REF, NEW_REF)
    return {'nodes': nodes, 'gate': _copy(by_name[GATE], GATE_NAME)}


if __name__ == '__main__':
    print(json.dumps(story_nodes(), ensure_ascii=False))
