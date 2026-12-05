// Async variant of harness.js: runs a Code node body as an async function, returns the full item array.
// No require is passed: node code must not need it.
function runNodeAsync(code, nodes, nowIso, { http, inputItems = [] } = {}) {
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
  const helpers = {
    httpRequest: http || (async () => { throw new Error('no http mock'); }),
    prepareBinaryData: async (buf, fileName, mimeType) => ({ data: Buffer.from(buf).toString('base64'), fileName, mimeType }),
  };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const fn = new AsyncFunction('$', 'Date', '$execution', '$input', 'require', code);
  return fn.call({ helpers }, $, FakeDate, { id: 'test' }, $input, undefined);
}
module.exports = { runNodeAsync };
