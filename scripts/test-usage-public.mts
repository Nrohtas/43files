// ทดสอบ /api/usage/public ด้วย mock pool (ไม่แตะฐานข้อมูลจริง): ต้องส่งเฉพาะฟิลด์ที่อนุญาต
import assert from 'node:assert/strict';
import { pool } from '../src/lib/db';
import { GET } from '../src/app/api/usage/public/route';

const now = Date.now();
const isoAgo = (days: number) => new Date(now - days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
const base = { amp_code: '6501', amp_name: 'เมือง', hostype_new: '05', hostype_name: 'รพช.', first_seen_at: isoAgo(100), os: 'win32', ping_count: 9 };
const rows = [
    { ...base, hospcode: '00001', hospname: 'A', last_active_at: isoAgo(0), last_import_at: isoAgo(2), app_version: '2026.1211.0' },
    { ...base, hospcode: '00002', hospname: 'B', last_active_at: isoAgo(3), last_import_at: null, app_version: '2026.1101.0' },
    { ...base, hospcode: '00003', hospname: 'C', last_active_at: isoAgo(10), last_import_at: null, app_version: null },
    { ...base, hospcode: '00004', hospname: 'D', last_active_at: null, last_import_at: null, app_version: null },
];
globalThis.fetch = (async () => new Response("version: 2026.1214.0\nreleaseDate: '2026-12-14T09:24:41.000Z'\n")) as typeof fetch;
let queries = 0;
(pool as unknown as { query: unknown }).query = async (sql: string) => {
    queries++;
    return /FROM hospital/.test(sql) ? [rows, []] : [[], []];
};

const res = await GET();
assert.equal(res.status, 200);
const body = await res.json();
assert.equal(body.viewerRole, 'public');
assert.deepEqual(body.latestRelease, { version: '2026.1214.0', releaseDate: '2026-12-14' });

const ALLOWED = ['code', 'name', 'amp_code', 'amp_name', 'hostype', 'hostype_name', 'tag', 'status', 'lastActiveDate', 'lastImportDate', 'appVersion'].sort();
for (const u of body.units) assert.deepEqual(Object.keys(u).sort(), ALLOWED);

const text = JSON.stringify(body);
for (const leak of ['win32', 'T0', 'T1', 'T2', 'Z"', 'pingCount', 'firstSeen', 'versionStatus', 'lastActiveAt'])
    assert.ok(!text.includes(leak), `leaked: ${leak}`);

const [a, b, c, d] = body.units;
assert.deepEqual([a.status, b.status, c.status, d.status], ['active', 'idle', 'inactive', 'never']);
assert.deepEqual([a.appVersion, b.appVersion, c.appVersion, d.appVersion], ['2026.1211.0', '2026.1101.0', null, null]);
assert.match(a.lastActiveDate, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(d.lastActiveDate, null);

const before = queries;
assert.equal((await GET()).status, 200);
assert.equal(queries, before, 'second call within 60s should be served from cache');

console.log('usage public OK');
