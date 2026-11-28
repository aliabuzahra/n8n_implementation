// Runs an n8n Code node body with mocked $() node outputs and a fixed clock.
const fs = require('fs');
function runNode(file, nodes, nowIso) {
  const code = fs.readFileSync(file, 'utf8');
  const RealDate = Date;
  const fixed = RealDate.parse(nowIso);
  class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fixed); } static now() { return fixed; } }
  FakeDate.parse = RealDate.parse; FakeDate.UTC = RealDate.UTC;
  const $ = name => {
    if (!(name in nodes)) throw new Error('no node ' + name);
    const arr = nodes[name].map(json => ({ json }));
    return { all: () => arr, first: () => arr[0] };
  };
  const fn = new Function('$', 'Date', '$execution', code);
  return fn($, FakeDate, { id: 'test' })[0].json;
}
module.exports = { runNode };
