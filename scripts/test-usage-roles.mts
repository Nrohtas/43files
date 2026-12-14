// ทดสอบสิทธิ์ตามบทบาทของ /api/usage/summary ด้วย JWT สังเคราะห์และ mock pool (ไม่แตะฐานข้อมูลจริง)
import assert from 'node:assert/strict';
import { pool } from '../src/lib/db';
import { signToken } from '../src/lib/jwt';
import { GET } from '../src/app/api/usage/summary/route';

const row = {
    hospcode: '07478', hospname: 'หน่วยทดสอบ', amp_code: '6501', amp_name: 'เมือง', hostype_new: '05', hostype_name: 'รพช.',
    last_active_at: '2026-12-13T10:00:00Z', last_import_at: null, first_seen_at: '2026-12-01T00:00:00Z',
    app_version: '2026.1211.0', os: 'win32', ping_count: 7,
};
(pool as unknown as { query: unknown }).query = async (sql: string) => (/FROM hospital/.test(sql) ? [[row], []] : [[], []]);

const call = (token?: string) => GET(new Request('http://x/api/usage/summary', { headers: token ? { Authorization: `Bearer ${token}` } : {} }));

assert.equal((await call()).status, 401);
assert.equal((await call('garbage')).status, 401);
assert.equal((await call(signToken({ role: 'guest' }))).status, 403);
assert.equal((await call(signToken({ username: 'u', role: 'user' }))).status, 403);
assert.equal((await call(signToken({ username: 'u' }))).status, 403);

const ex = await call(signToken({ username: 'e', role: 'executive' }));
assert.equal(ex.status, 200);
const exBody = await ex.json();
assert.equal(exBody.viewerRole, 'executive');
assert.equal(exBody.units.length, 1);
assert.ok(!('os' in exBody.units[0]) && !('pingCount' in exBody.units[0]));

const ad = await call(signToken({ username: 'a', role: 'admin' }));
assert.equal(ad.status, 200);
const adBody = await ad.json();
assert.equal(adBody.viewerRole, 'admin');
assert.equal(adBody.units[0].os, 'win32');
assert.equal(adBody.units[0].pingCount, 7);
const adm = await call(signToken({ username: 'a', role: 'administrator' }));
assert.equal(adm.status, 200);
assert.equal((await adm.json()).viewerRole, 'admin');
console.log('usage roles OK');
process.exit(0);
