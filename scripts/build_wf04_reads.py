#!/usr/bin/env python3
"""WF-04 (T03 draft): read only the recent window + PST rows of 04_fixtures instead of the whole table (idempotent).
A live fixture is at most a day past its kickoff, so the window (now-4d onward) holds it unless it was stored with a much
older kickoff; postponed (PST) rows are read whatever their date. Anything else is planned as new and goes through the
fixture_id-keyed upsert, so it can never create a duplicate row."""
import json, glob, uuid
p = glob.glob('workflows/*__BwjpcLDAqPokIYhC.json')[0]; w = json.load(open(p))
names = {n['name'] for n in w['nodes']}
if 'Read Existing Fixtures Window' not in names:
    old = next(n for n in w['nodes'] if n['name'] == 'Read Existing Fixture IDs'); x, y = old['position']
    old['name'] = 'Read Existing Fixtures Window'; old['typeVersion'] = 1.1
    old['parameters'].update({'matchType': 'allConditions', 'filters': {'conditions': [
        {'keyName': 'kickoff_at', 'condition': 'gte', 'keyValue': "={{ new Date(Date.now() - 4*86400000).toISOString().slice(0,16) }}"}]}})
    pst = json.loads(json.dumps(old)); pst.update({'id': str(uuid.uuid5(uuid.NAMESPACE_URL, 'wf04/pst')), 'name': 'Read Existing Postponed', 'position': [x, y + 220]})
    pst['parameters']['filters'] = {'conditions': [{'keyName': 'match_status', 'condition': 'eq', 'keyValue': 'PST'}]}
    merge = {'id': str(uuid.uuid5(uuid.NAMESPACE_URL, 'wf04/merge')), 'name': 'Read Existing Fixture IDs', 'type': 'n8n-nodes-base.code', 'typeVersion': 2,
             'position': [x + 230, y + 220], 'parameters': {'mode': 'runOnceForAllItems', 'jsCode':
             "// 2026-12-01: window + PST reads merged under the old node name (was a full 26 MB read every 5 min).\n"
             "const seen=new Set(),out=[];for(const n of ['Read Existing Fixtures Window','Read Existing Postponed'])for(const it of $(n).all()){const r=it.json;if(!r||r.id==null||seen.has(r.id))continue;seen.add(r.id);out.push({json:r});}\nreturn out;"}}
    w['nodes'] += [pst, merge]
    c = w['connections']; nxt = c.pop('Read Existing Fixture IDs')
    c['Load Selected Competition Seasons'] = {'main': [[{'node': 'Read Existing Fixtures Window', 'type': 'main', 'index': 0}]]}
    c['Read Existing Fixtures Window'] = {'main': [[{'node': 'Read Existing Postponed', 'type': 'main', 'index': 0}]]}
    c['Read Existing Postponed'] = {'main': [[{'node': 'Read Existing Fixture IDs', 'type': 'main', 'index': 0}]]}
    c['Read Existing Fixture IDs'] = nxt
json.dump(w, open(p, 'w'), indent=2, ensure_ascii=False); print('ok')
