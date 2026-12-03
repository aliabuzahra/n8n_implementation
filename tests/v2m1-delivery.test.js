// V2-R1 Task 6: V2-M1 delivery authorization (key validation + serve/deny decision).
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { runNode } = require('./harness');

const VALIDATE = path.join(__dirname, '../src/v2m1/validate-key.js');
const AUTH = path.join(__dirname, '../src/v2m1/authorize.js');
const NOW = '2026-12-03T08:00:00.000Z';
let checks = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };

const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
for (const [label, item, want] of [
  ['valid via params', { params: { asset_key: KEY + '.jpg' } }, { asset_key: KEY, valid: true }],
  ['valid top-level asset_key', { asset_key: KEY + '.jpg' }, { asset_key: KEY, valid: true }],
  ['missing suffix', { params: { asset_key: KEY } }, { asset_key: '', valid: false }],
  ['uppercase hex', { params: { asset_key: KEY.toUpperCase() + '.jpg' } }, { asset_key: '', valid: false }],
  ['31 chars', { params: { asset_key: KEY.slice(1) + '.jpg' } }, { asset_key: '', valid: false }],
  ['33 chars', { params: { asset_key: KEY + '0.jpg' } }, { asset_key: '', valid: false }],
  ['non-hex', { params: { asset_key: 'g'.repeat(32) + '.jpg' } }, { asset_key: '', valid: false }],
  ['path traversal', { params: { asset_key: '../' + KEY + '.jpg' } }, { asset_key: '', valid: false }],
  ['double suffix', { params: { asset_key: KEY + '.jpg.jpg' } }, { asset_key: '', valid: false }],
  ['newline suffix', { params: { asset_key: KEY + '.jpg\n' } }, { asset_key: '', valid: false }],
  ['empty', { params: {} }, { asset_key: '', valid: false }],
]) eq(runNode(VALIDATE, {}, NOW, [item]), want, 'validate: ' + label);

const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(300), Buffer.from([0xff, 0xd9])]);
const B64 = bytes.toString('base64');
const SHA = crypto.createHash('sha256').update(bytes).digest('hex');
const blob = (o = {}) => ({ asset_key: KEY, queue_row_id: 7, publish_key: 'pk', slide_no: 1, sha256: SHA, width: 1080, height: 1350,
  bytes: bytes.length, data_base64: B64, template: 'v4', created_at: NOW, is_test: false, ...o });
const q = (o = {}) => ({ id: 7, status: 'RENDERED', ...o });
const run = (blobs, queue) => runNode(AUTH, { 'Read One Blob': blobs, 'Read Queue Row': queue }, NOW);
const DENY = { serve: false };

eq(run([blob()], [q()]), { serve: true, jpg_base64: B64, sha256: SHA }, 'valid -> serve');
for (const st of ['DRAFT', 'APPROVED', 'RENDERED']) eq(run([blob()], [q({ status: st })]).serve, true, 'alive status ' + st);
eq(run([blob({ queue_row_id: '7' })], [q()]).serve, true, 'id string vs number');
for (const st of ['SUPERSEDED', 'EXPIRED', 'CANCELLED', 'FAILED']) eq(run([blob()], [q({ status: st })]), DENY, 'dead ' + st);
eq(run([blob()], []), DENY, 'queue row missing');
eq(run([blob()], [q({ id: 8 })]), DENY, 'other queue row only');
eq(run([blob()], [q(), q()]), DENY, 'duplicate queue rows');
eq(run([], [q()]), DENY, 'no blob');
eq(run([{}], [q()]), DENY, 'empty placeholder item');
eq(run([blob(), blob()], [q()]), DENY, 'two blob rows');
const flipped = Buffer.from(bytes); flipped[100] ^= 1;
eq(run([blob({ data_base64: flipped.toString('base64') })], [q()]), DENY, 'tampered bytes');
eq(run([blob({ data_base64: B64.slice(0, -8) })], [q()]), DENY, 'truncated base64');
eq(run([blob({ data_base64: B64 + '\n' })], [q()]), DENY, 'non-canonical base64');
eq(run([blob({ data_base64: '' })], [q()]), DENY, 'empty data');
eq(run([blob({ sha256: SHA.replace(/^./, c => (c === '0' ? '1' : '0')) })], [q()]), DENY, 'wrong stored sha');
eq(run([blob({ sha256: null })], [q()]), DENY, 'missing sha');
eq(Object.keys(run([blob()], [q({ status: 'FAILED' })])), ['serve'], 'deny output has no reason');
console.log(`V2-M1 delivery: ${checks}/${checks} checks passed`);
