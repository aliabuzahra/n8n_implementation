// Tests the content_version expression used in WF-13 "Insert Draft Records" (same logic as the tested BPB change).
const assert = require('assert');
const expr = ($, $json) => (() => { const o = $('Read Existing Drafts').all().map(i => i.json).find(r => r.draft_key === $json.draft_key); return o ? Number(o.content_version || 1) + 1 : Number($json.content_version || 1); })();
const $ = rows => () => ({ all: () => rows.map(json => ({ json })) });
assert.strictEqual(expr($([]), { draft_key: 'A', content_version: 1 }), 1, 'new draft starts at 1');
assert.strictEqual(expr($([{ draft_key: 'A', content_version: 1 }]), { draft_key: 'A', content_version: 1 }), 2, 'regenerated draft goes to 2');
assert.strictEqual(expr($([{ draft_key: 'A', content_version: 2 }]), { draft_key: 'A', content_version: 1 }), 3, 'second reschedule goes to 3');
assert.strictEqual(expr($([{ draft_key: 'B', content_version: 4 }]), { draft_key: 'A', content_version: 1 }), 1, 'other keys ignored');
console.log('4/4 passed');
