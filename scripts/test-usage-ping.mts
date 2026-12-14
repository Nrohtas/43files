// ทดสอบตรรกะ ingest ด้วยข้อมูลสังเคราะห์และ mock pool (ไม่แตะฐานข้อมูลจริง)
import assert from 'node:assert/strict';
import { validatePing, isRateLimited, markAccepted, toSqlUtc } from '../src/lib/plkgapUsage';

const now = Date.parse('2026-12-14T00:00:00Z');
const ok = { hospcode: '07478', appVersion: '2026.1211.0', lastActiveAt: '2026-12-13T10:00:00Z', lastImportAt: null, os: 'win32', extra: 'x' };
const v = validatePing(ok, now);
assert.ok(v); assert.equal("extra" in v!, false); assert.equal(v!.lastImportAt, null);
for (const bad of [
    { ...ok, hospcode: '1234' }, { ...ok, hospcode: 7478 }, { ...ok, appVersion: 'a b' },
    { ...ok, appVersion: 'x'.repeat(33) }, { ...ok, os: 'x'.repeat(17) },
    { ...ok, lastActiveAt: '2026-12-20T00:00:00Z' }, { ...ok, lastActiveAt: 'yesterday' },
    { ...ok, lastImportAt: 'nope' }, null, [], 'str',
]) assert.equal(validatePing(bad, now), null, JSON.stringify(bad));
assert.ok(validatePing({ ...ok, lastImportAt: '2026-12-13T09:00:00+07:00' }, now));
assert.equal(toSqlUtc(new Date('2026-12-13T09:00:00+07:00')), '2026-12-13 02:00:00');
assert.equal(isRateLimited('07478', 1000), false);
markAccepted('07478', 1000);
assert.equal(isRateLimited('07478', 30_000), true);
assert.equal(isRateLimited('07478', 62_000), false);
console.log('usage ping logic OK');
