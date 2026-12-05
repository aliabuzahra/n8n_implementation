// V2-R1: the extracted Night Pitch render core must be an exact prefix of the WF-17 "Render v3 Card" code.
const assert = require('assert');
const fs = require('fs');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const corePath = 'src/render/night-pitch-core.js';
ok(fs.existsSync(corePath), 'core file exists');
const core = fs.readFileSync(corePath, 'utf8');
const wf = JSON.parse(fs.readFileSync('workflows/WF-17-Original-Image-Production__gMx3XqV3cyqAjYE1.json', 'utf8'));
const nodes = (wf.activeVersion && wf.activeVersion.nodes) || wf.nodes;
const wf17Code = nodes.find(n => n.name === 'Render v3 Card').parameters.jsCode;
ok(wf17Code.startsWith(core), 'WF-17 code starts with the core');
ok(wf17Code.slice(core.length).startsWith('// ===== n8n glue'), 'core ends right before the n8n glue marker');
ok(new Function(core + '\nreturn typeof renderCardV4')() === 'function', 'core defines renderCardV4');
console.log(`Render core identity: ${checks}/4 checks passed`);
