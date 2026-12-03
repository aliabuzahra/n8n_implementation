#!/usr/bin/env python3
"""Extract the Night Pitch render core from WF-17 'Render v3 Card' into src/render/night-pitch-core.js.

The core is everything before the line '// ===== n8n glue'.
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
WF = ROOT / 'workflows' / 'WF-17-Original-Image-Production__gMx3XqV3cyqAjYE1.json'
OUT = ROOT / 'src' / 'render' / 'night-pitch-core.js'
MARKER = '// ===== n8n glue'


def main():
    wf = json.loads(WF.read_text(encoding='utf-8'))
    nodes = (wf.get('activeVersion') or {}).get('nodes') or wf['nodes']
    code = next(n for n in nodes if n['name'] == 'Render v3 Card')['parameters']['jsCode']
    idx = code.index(MARKER)
    assert idx == 0 or code[idx - 1] == '\n', 'marker must start a line'
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, 'w', encoding='utf-8', newline='') as f:
        f.write(code[:idx])
    print(f'wrote {OUT.relative_to(ROOT)} ({idx} chars)')


if __name__ == '__main__':
    main()
