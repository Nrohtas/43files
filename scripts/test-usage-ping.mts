// ทดสอบตรรกะ ingest ด้วยข้อมูลสังเคราะห์และ mock pool (ไม่แตะฐานข้อมูลจริง)
import assert from 'node:assert/strict';
import {
    validatePing, isRateLimited, markAccepted, toSqlUtc,
    hospitalExists, resetHospitalCache, HOSPITAL_CACHE_TTL_MS,
} from '../src/lib/plkgapUsage';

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

// --- hospcode cache (loader จำลอง ไม่แตะฐานข้อมูลจริง) ---
async function cacheTests() {
    let calls = 0;
    const mk = (codes: string[]) => async () => { calls++; return codes; };
    resetHospitalCache();
    const t0 = 1_000_000;
    // โหลดพร้อมกัน -> query เดียว
    const l1 = mk(['07478', '10001']);
    const r = await Promise.all([
        hospitalExists('07478', l1, t0), hospitalExists('99999', l1, t0), hospitalExists('10001', l1, t0),
    ]);
    assert.deepEqual(r, [true, false, true]);
    assert.equal(calls, 1);
    // รหัสไม่รู้จักไม่ query เพิ่ม
    assert.equal(await hospitalExists('88888', l1, t0 + 1000), false);
    assert.equal(await hospitalExists('07478', l1, t0 + 2000), true);
    assert.equal(calls, 1);
    // หมดอายุ -> โหลดใหม่
    assert.equal(await hospitalExists('20002', mk(['20002']), t0 + HOSPITAL_CACHE_TTL_MS), true);
    assert.equal(calls, 2);
    // รีเฟรชล้มเหลว -> ใช้ชุดเดิม ไม่ throw
    const t1 = t0 + 2 * HOSPITAL_CACHE_TTL_MS;
    const bad = async () => { calls++; throw new Error('db down'); };
    assert.equal(await hospitalExists('20002', bad, t1), true);
    assert.equal(await hospitalExists('07478', bad, t1), false);
    assert.equal(calls, 3);
    // โหลดครั้งแรกล้มเหลว -> throw และลองใหม่ได้
    resetHospitalCache();
    await assert.rejects(hospitalExists('07478', bad, t0), /db down/);
    assert.equal(await hospitalExists('07478', mk(['07478']), t0), true);
}
await cacheTests();
console.log('usage ping logic OK');
