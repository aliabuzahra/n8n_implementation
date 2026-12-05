// Runs an n8n Code node body with mocked $() node outputs and a fixed clock. No require is passed: node code must not need it.
// file: a path, or an array of paths concatenated in order (e.g. [sha256.js, authorize.js]).
const fs = require('fs');
function runNode(file, nodes, nowIso, inputItems = []) {
  const code = [].concat(file).map(f => fs.readFileSync(f, 'utf8')).join('\n');
  const RealDate = Date;
  const fixed = RealDate.parse(nowIso);
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } }
  FakeDate.parse = RealDate.parse; FakeDate.UTC = RealDate.UTC;
  const $ = name => {
    if (!(name in nodes)) throw new Error('no node ' + name);
    const arr = nodes[name].map(json => ({ json }));
    return { all: () => arr, first: () => arr[0] };
  };
  const $input = { all: () => inputItems.map(json => ({ json })), first: () => ({ json: inputItems[0] }) };
  const fn = new Function('$', 'Date', '$execution', '$input', 'require', code);
  return fn($, FakeDate, { id: 'test' }, $input, undefined)[0].json;
}
module.exports = { runNode };
