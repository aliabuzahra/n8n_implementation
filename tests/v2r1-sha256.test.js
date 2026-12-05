// V2-R1 Task 6b: pure-JS SHA-256 (src/v2r1/sha256.js) matches Node's crypto, and no V2-R1/V2-M1 node code calls require.
// The test itself may use Node's crypto (it is the reference); the node code may not.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src/v2r1/sha256.js'), 'utf8');
let checks = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const ok = (c, m) => { assert.ok(c, m); checks++; };

// Load in a fresh realm with only standard JS globals: no require, Buffer, crypto or TextEncoder.
const ctx = vm.createContext({});
const sha256Hex = vm.runInContext(SRC + '\nsha256Hex', ctx);
eq(vm.runInContext('typeof require + typeof Buffer + typeof crypto', ctx), 'undefinedundefinedundefined', 'sandbox has no require/Buffer/crypto');
const ref = b => crypto.createHash('sha256').update(b).digest('hex');

eq(sha256Hex(''), ref(''), "''");
eq(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', "'' known vector");
eq(sha256Hex('abc'), ref('abc'), "'abc'");
eq(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', "'abc' known vector");
for (const s of ['1. FC Köln', 'UD Logroñés', '⚽ 🏆 الدوري', 'x'.repeat(1000), 'lone \ud800 surrogate'])
  eq(sha256Hex(s), ref(Buffer.from(s, 'utf8')), 'utf-8 string ' + JSON.stringify(s.slice(0, 20)));
for (const n of [1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129]) {
  const b = crypto.randomBytes(n);
  eq(sha256Hex(b), ref(b), `random ${n} bytes (padding boundary)`);
}
const mb = crypto.randomBytes(1024 * 1024);
eq(sha256Hex(mb), ref(mb), '1 MB random Buffer');
eq(sha256Hex(new Uint8Array(mb)), ref(mb), '1 MB random Uint8Array');
const sub = mb.subarray(1000, 5000);
eq(sha256Hex(sub), ref(sub), 'Buffer view with a byte offset');
const jpg = fs.readFileSync(path.join(ROOT, 'docs/v2-r1/upcoming-story-preview.jpg'));
ok(jpg[0] === 0xff && jpg[1] === 0xd8 && jpg.length > 100000, 'real JPEG loaded');
eq(sha256Hex(jpg), ref(jpg), 'real JPEG docs/v2-r1/upcoming-story-preview.jpg');
const out = sha256Hex(jpg);
ok(/^[0-9a-f]{64}$/.test(out), '64 lowercase hex');
assert.throws(() => sha256Hex(null), /expected Uint8Array/); checks++;
assert.throws(() => sha256Hex(new Uint32Array(2)), /expected Uint8Array/); checks++;

// Static check: no node code under src/v2r1 or src/v2m1 calls require.
const files = ['src/v2r1', 'src/v2m1'].flatMap(d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.js')).map(f => path.join(d, f)));
ok(files.length >= 10, 'node code files found: ' + files.length);
for (const f of files) ok(!fs.readFileSync(path.join(ROOT, f), 'utf8').includes('require('), f + ' has no require(');

console.log(`V2-R1 sha256: ${checks}/${checks} checks passed`);
