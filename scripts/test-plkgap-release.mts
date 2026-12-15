// ทดสอบการอ่าน latest.yml ของ PLK Gap ด้วย mock fetch (ไม่ต่ออินเทอร์เน็ต)
import assert from 'node:assert/strict';
import { getLatestRelease, parseLatestYml, resetLatestReleaseCache } from '../src/lib/plkgapRelease';

const yml = `version: 2026.1214.0
files:
  - url: PLK-Gap-Setup-2026.1214.0.exe
    sha512: abc
    size: 123
path: PLK-Gap-Setup-2026.1214.0.exe
sha512: abc
releaseDate: '2026-12-14T09:24:41.123Z'
`;
assert.deepEqual(parseLatestYml(yml), { version: '2026.1214.0', releaseDate: '2026-12-14' });
assert.deepEqual(parseLatestYml('version: "2026.1211.2"\r\n'), { version: '2026.1211.2', releaseDate: null });
assert.equal(parseLatestYml('<html>not found</html>'), null);
assert.equal(parseLatestYml('version: rm -rf /'), null);

let calls = 0;
let mode: 'ok' | 'fail' | 'throw' = 'ok';
globalThis.fetch = (async () => {
    calls++;
    if (mode === 'throw') throw new Error('offline');
    return new Response(mode === 'ok' ? yml : 'nope', { status: mode === 'ok' ? 200 : 404 });
}) as typeof fetch;

resetLatestReleaseCache();
const [a, b] = await Promise.all([getLatestRelease(), getLatestRelease()]);
assert.equal(a?.version, '2026.1214.0');
assert.equal(b?.version, '2026.1214.0');
assert.equal(calls, 1, 'concurrent calls share one fetch');
await getLatestRelease();
assert.equal(calls, 1, 'served from cache');

resetLatestReleaseCache(); mode = 'fail';
assert.equal(await getLatestRelease(), null);
resetLatestReleaseCache(); mode = 'throw';
assert.equal(await getLatestRelease(), null);
const before = calls;
assert.equal(await getLatestRelease(), null);
assert.equal(calls, before, 'failure is cached too');

console.log('plkgap release OK');
