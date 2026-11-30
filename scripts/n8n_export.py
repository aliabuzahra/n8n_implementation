#!/usr/bin/env python3
"""Export every n8n workflow to workflows/ (one JSON file per workflow) through the n8n public API.

Usage:  N8N_URL=https://<host> python3 scripts/n8n_export.py
The API key is sent as the X-N8N-API-KEY header. In the Claude cloud environment the network proxy adds it;
elsewhere set N8N_API_KEY. Writes:
  workflows/<name>__<id>.json   draft (nodes/connections) + the published version when it differs
  workflows/INDEX.md            one row per workflow
Not exported: pinData (may hold production rows), staticData (trigger state), shared (owner details).
Secrets written into Code nodes (const SECRET/KEY/TOKEN/PASSWORD = '...') are replaced by REDACTED_PLACEHOLDER;
a publish from the repo must put the live value back (scripts/n8n_publish.py refuses while a placeholder is present).
"""
import json, os, re, subprocess, sys, urllib.parse

BASE = os.environ.get('N8N_URL', 'https://vmi3593541.contaboserver.net').rstrip('/')
KEY = os.environ.get('N8N_API_KEY', '')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'workflows')


def get(path, params=None):
    url = BASE + '/api/v1' + path + ('?' + urllib.parse.urlencode(params) if params else '')
    cmd = ['curl', '-sS', '-m', '120', '-f', url, '-H', 'accept: application/json']
    if KEY:
        cmd += ['-H', 'X-N8N-API-KEY: ' + KEY]
    return json.loads(subprocess.run(cmd, check=True, capture_output=True).stdout)


REDACTED_PLACEHOLDER = '__REDACTED_SECRET__'
SECRET_RE = re.compile(r"(const\s+[A-Z_]*(?:SECRET|KEY|TOKEN|PASSWORD)[A-Z_]*\s*=\s*)(['\"])([^'\"]{8,})(\2)")


def redact(obj):
    """Blank hard-coded secrets in node parameters (in place). Returns how many were replaced."""
    count = 0
    if isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(v, str):
                new, n = SECRET_RE.subn(lambda m: m.group(1) + m.group(2) + REDACTED_PLACEHOLDER + m.group(4), v)
                if n:
                    obj[k] = new
                    count += n
            else:
                count += redact(v)
    elif isinstance(obj, list):
        for v in obj:
            count += redact(v)
    return count


def slug(name):
    s = re.sub(r'[^A-Za-z0-9]+', '-', name.replace('—', '-')).strip('-')
    return s[:80] or 'workflow'


def version(v):
    return {k: v.get(k) for k in ('versionId', 'name', 'description', 'createdAt', 'nodes', 'connections', 'nodeGroups')}


def record(full):
    """The repo form of one workflow (see module docstring)."""
    rec = {k: full.get(k) for k in ('id', 'name', 'description', 'active', 'isArchived', 'versionId', 'activeVersionId',
                                     'createdAt', 'updatedAt', 'tags', 'settings', 'meta', 'nodes', 'connections', 'nodeGroups')}
    rec['tags'] = [t.get('name') for t in (full.get('tags') or [])]
    rec['folder'] = (full.get('parentFolder') or {}).get('name')
    av = full.get('activeVersion')
    rec['published_same_as_draft'] = bool(av) and full.get('activeVersionId') == full.get('versionId')
    if av and not rec['published_same_as_draft']:
        rec['activeVersion'] = version(av)
    redacted = redact(rec['nodes']) + (redact(rec['activeVersion']['nodes']) if rec.get('activeVersion') else 0)
    if redacted:
        rec['redacted_secrets'] = redacted
    return rec


def filename(full):
    return f"{slug(full['name'])}__{full['id']}.json"


def write(path, rec):
    with open(path, 'w') as f:
        json.dump(rec, f, indent=2, ensure_ascii=False)
        f.write('\n')


def main():
    os.makedirs(OUT, exist_ok=True)
    wfs, cursor = [], None
    while True:
        params = {'limit': 100}
        if cursor:
            params['cursor'] = cursor
        page = get('/workflows', params)
        wfs += page['data']
        cursor = page.get('nextCursor')
        if not cursor:
            break
    keep = set()
    rows = []
    for w in sorted(wfs, key=lambda w: w['name']):
        full = get('/workflows/' + w['id'])
        rec = record(full)
        fname = filename(full)
        keep.add(fname)
        write(os.path.join(OUT, fname), rec)
        state = 'active' if full.get('active') else ('archived' if full.get('isArchived') else 'inactive')
        draft = '' if rec['published_same_as_draft'] or not full.get('activeVersion') else 'unpublished draft'
        rows.append(f"| {w['name'].replace('|', '/')} | `{w['id']}` | {state} | {rec['folder'] or ''} | {len(full.get('nodes') or [])} | {draft} | [{fname}]({fname}) |")
    for old in os.listdir(OUT):
        if old.endswith('.json') and old not in keep:
            os.remove(os.path.join(OUT, old))
    with open(os.path.join(OUT, 'INDEX.md'), 'w') as f:
        f.write('# n8n workflows\n\nExported with `scripts/n8n_export.py`. One file per workflow: `nodes`/`connections` = the current\n'
                'draft; `activeVersion` = the published version, present only when it differs from the draft.\n\n'
                f'{len(rows)} workflows.\n\n| Workflow | ID | State | Folder | Nodes | Draft | File |\n| --- | --- | --- | --- | --- | --- | --- |\n')
        f.write('\n'.join(rows) + '\n')
    print(f'exported {len(rows)} workflows to {os.path.normpath(OUT)}')


if __name__ == '__main__':
    sys.exit(main())
