#!/usr/bin/env python3
"""Push workflow files from workflows/ back to n8n, publish, roll back and archive — through the n8n public API.

  python3 scripts/n8n_publish.py diff     <file>                 what the file changes against n8n's current draft
  python3 scripts/n8n_publish.py push     <file> [--publish] [--note TEXT] [--yes]
  python3 scripts/n8n_publish.py rollback <workflow id> <version id> [--yes]   publish an earlier version again
  python3 scripts/n8n_publish.py archive  <workflow id>... [--yes]             archive inactive workflows

Without --yes every command only prints what it would do.
Safety rules:
  - push refuses when n8n's draft changed since the file was exported (versionId differs): re-export, merge, retry.
    This protects edits someone made in the n8n editor or another session.
  - push saves a DRAFT (publishIfActive=false); it goes live only with --publish. The previous published version id
    is printed so `rollback` can restore it.
  - secrets replaced by the export's placeholder are restored from the live node of the same name; push refuses if
    a placeholder has no live value to restore.
  - archive refuses published (active) workflows.
After every write the workflow's file is re-exported, so the repo matches n8n.
"""
import argparse, json, os, re, subprocess, sys, urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import n8n_export as ex  # noqa: E402

SETTINGS_KEYS = {'saveExecutionProgress', 'saveManualExecutions', 'saveDataErrorExecution', 'saveDataSuccessExecution',
                 'executionTimeout', 'errorWorkflow', 'timezone', 'executionOrder', 'callerPolicy', 'callerIds',
                 'timeSavedMode', 'timeSavedPerExecution', 'redactionPolicy', 'redactCallerExecutions', 'availableInMCP',
                 'customTelemetryTags', 'credentialResolverId'}  # binaryMode/engineType are derived by n8n


class Refused(Exception):
    pass


def call(method, path, params=None, body=None):
    url = ex.BASE + '/api/v1' + path + ('?' + urllib.parse.urlencode(params) if params else '')
    cmd = ['curl', '-sS', '-m', '120', '-X', method, url, '-H', 'accept: application/json', '-w', '\n%{http_code}']
    if ex.KEY:
        cmd += ['-H', 'X-N8N-API-KEY: ' + ex.KEY]
    if body is not None:
        cmd += ['-H', 'content-type: application/json', '--data-binary', '@-']
    r = subprocess.run(cmd, input=json.dumps(body) if body is not None else None, capture_output=True, text=True, check=True)
    text, _, code = r.stdout.rpartition('\n')
    data = json.loads(text) if text.strip() else {}
    if not code.startswith('2'):
        raise Refused(f'{method} {path} -> HTTP {code}: {json.dumps(data)[:400]}')
    return data


def restore_secrets(nodes, live_nodes):
    """Put live values back where the export wrote the placeholder. Returns the number restored."""
    live = {n['name']: n for n in live_nodes or []}
    restored = 0

    def walk(obj, live_obj, where):
        nonlocal restored
        if isinstance(obj, dict):
            for k, v in obj.items():
                lv = live_obj.get(k) if isinstance(live_obj, dict) else None
                if isinstance(v, str) and ex.REDACTED_PLACEHOLDER in v:
                    live_vals = {m.group(1): m.group(3) for m in ex.SECRET_RE.finditer(lv or '')}
                    def put(m):
                        nonlocal restored
                        if m.group(1) not in live_vals:
                            raise Refused(f'{where}: no live value for placeholder at "{m.group(1).strip()}"')
                        restored += 1
                        return m.group(1) + m.group(2) + live_vals[m.group(1)] + m.group(4)
                    obj[k] = ex.SECRET_RE.sub(lambda m: put(m) if m.group(3) == ex.REDACTED_PLACEHOLDER else m.group(0), v)
                else:
                    walk(v, lv, where)
        elif isinstance(obj, list):
            for i, v in enumerate(obj):
                walk(v, live_obj[i] if isinstance(live_obj, list) and i < len(live_obj) else None, where)

    for n in nodes:
        walk(n.get('parameters', {}), (live.get(n['name']) or {}).get('parameters', {}), f"node '{n['name']}'")
    return restored


def build_body(rec, live):
    if rec['id'] != live['id']:
        raise Refused(f"file is for workflow {rec['id']}, n8n returned {live['id']}")
    if rec.get('versionId') != live.get('versionId'):
        raise Refused(f"n8n's draft changed since this file was exported (file {rec.get('versionId')}, n8n "
                      f"{live.get('versionId')}, updated {live.get('updatedAt')}). Re-export, merge your change, retry.")
    nodes = json.loads(json.dumps(rec['nodes']))
    restored = restore_secrets(nodes, live.get('nodes'))
    body = {'name': rec['name'], 'nodes': nodes, 'connections': rec['connections'],
            'settings': {k: v for k, v in (rec.get('settings') or {}).items() if k in SETTINGS_KEYS}}
    if rec.get('nodeGroups') is not None:
        body['nodeGroups'] = rec['nodeGroups']
    if rec.get('description') is not None:
        body['description'] = rec['description']
    return body, restored


def node_diff(a_nodes, b_nodes):
    a = {n['name']: n for n in a_nodes or []}
    b = {n['name']: n for n in b_nodes or []}
    return (sorted(set(b) - set(a)), sorted(set(a) - set(b)),
            sorted(k for k in set(a) & set(b) if json.dumps(a[k], sort_keys=True) != json.dumps(b[k], sort_keys=True)))


def refresh_file(wid):
    full = ex.get('/workflows/' + wid)
    rec = ex.record(full)
    path = os.path.join(ex.OUT, ex.filename(full))
    ex.write(path, rec)
    return path


def cmd_diff(path):
    rec = json.load(open(path))
    live = call('GET', '/workflows/' + rec['id'])
    added, removed, changed = node_diff(live.get('nodes'), rec['nodes'])
    stale = rec.get('versionId') != live.get('versionId')
    print(f"{rec['name']} ({rec['id']})")
    print(f"  n8n draft {live.get('versionId')}{' (CHANGED since export: push will refuse)' if stale else ''}; "
          f"published {live.get('activeVersionId')}")
    print(f"  nodes added {added or '-'} removed {removed or '-'} changed {changed or '-'}")
    print(f"  connections {'changed' if json.dumps(live.get('connections'), sort_keys=True) != json.dumps(rec['connections'], sort_keys=True) else 'same'}")


def cmd_push(path, publish, note, yes):
    rec = json.load(open(path))
    live = call('GET', '/workflows/' + rec['id'])
    body, restored = build_body(rec, live)
    added, removed, changed = node_diff(live.get('nodes'), body['nodes'])
    print(f"push {rec['name']} ({rec['id']}): +{added} -{removed} ~{changed}; secrets restored {restored}; "
          f"{'save draft then PUBLISH' if publish else 'save draft only'}")
    if not yes:
        print('  dry run (add --yes)')
        return
    prev = live.get('activeVersionId')
    saved = call('PUT', '/workflows/' + rec['id'], {'publishIfActive': 'false'}, body)
    print(f"  saved draft {saved.get('versionId')}")
    if publish:
        pub = call('POST', f"/workflows/{rec['id']}/publish", None,
                   {'versionId': saved.get('versionId'), 'name': (note or 'Published from repo')[:128],
                    'description': (note or '') + (f' Rollback: {prev}' if prev else '')})
        print(f"  published {pub.get('activeVersionId')}; rollback: n8n_publish.py rollback {rec['id']} {prev}")
    print('  repo file refreshed:', os.path.relpath(refresh_file(rec['id'])))


def cmd_rollback(wid, version_id, yes):
    live = call('GET', '/workflows/' + wid)
    print(f"rollback {live['name']} ({wid}): published {live.get('activeVersionId')} -> {version_id}")
    if not yes:
        print('  dry run (add --yes)')
        return
    call('POST', f'/workflows/{wid}/publish', None, {'versionId': version_id, 'name': 'Rollback from repo'})
    print('  done; repo file refreshed:', os.path.relpath(refresh_file(wid)))


def cmd_archive(ids, yes):
    for wid in ids:
        live = call('GET', '/workflows/' + wid)
        if live.get('isArchived'):
            print(f"skip {live['name']} ({wid}): already archived")
            continue
        if live.get('activeVersionId') or live.get('active'):
            print(f"REFUSED {live['name']} ({wid}): published/active — unpublish it deliberately first")
            continue
        print(f"archive {live['name']} ({wid})")
        if yes:
            call('POST', f'/workflows/{wid}/archive')
            print('  archived; repo file refreshed:', os.path.relpath(refresh_file(wid)))
    if not yes:
        print('dry run (add --yes)')


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='cmd', required=True)
    d = sub.add_parser('diff'); d.add_argument('file')
    u = sub.add_parser('push'); u.add_argument('file'); u.add_argument('--publish', action='store_true')
    u.add_argument('--note', default=''); u.add_argument('--yes', action='store_true')
    r = sub.add_parser('rollback'); r.add_argument('id'); r.add_argument('version'); r.add_argument('--yes', action='store_true')
    a = sub.add_parser('archive'); a.add_argument('ids', nargs='+'); a.add_argument('--yes', action='store_true')
    args = p.parse_args(argv)
    try:
        if args.cmd == 'diff':
            cmd_diff(args.file)
        elif args.cmd == 'push':
            cmd_push(args.file, args.publish, args.note, args.yes)
        elif args.cmd == 'rollback':
            cmd_rollback(args.id, args.version, args.yes)
        else:
            cmd_archive(args.ids, args.yes)
    except Refused as e:
        print('REFUSED:', e, file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
