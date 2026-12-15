// เวอร์ชันล่าสุดของ PLK Gap ที่ออกจริง: อ่าน latest.yml จาก GitHub release (ไฟล์เดียวกับที่แอปใช้อัปเดตตัวเอง)
// ไม่โยน error: อ่านไม่ได้คืน null แล้วหน้าเว็บกลับไปใช้เวอร์ชันสูงสุดที่พบแทน
import { bangkokDate } from '@/lib/usageStatus';

export interface LatestRelease {
    version: string;
    /** วันที่ออก ตามวันที่ไทย 'YYYY-MM-DD' */
    releaseDate: string | null;
}

const LATEST_YML_URL = 'https://github.com/nrohtas/PLKGap-Release/releases/latest/download/latest.yml';
const OK_TTL_MS = 30 * 60_000;
const FAIL_TTL_MS = 5 * 60_000;
const TIMEOUT_MS = 5_000;
const VERSION_RE = /^[0-9A-Za-z.+-]{1,32}$/;

/** ดึง version / releaseDate จากเนื้อหา latest.yml ของ electron-builder */
export function parseLatestYml(text: string): LatestRelease | null {
    const field = (name: string) => {
        const m = text.match(new RegExp(`^${name}:\\s*['"]?([^'"\\r\\n]+?)['"]?\\s*$`, 'm'));
        return m ? m[1] : null;
    };
    const version = field('version');
    if (!version || !VERSION_RE.test(version)) return null;
    const date = field('releaseDate');
    return { version, releaseDate: bangkokDate(date) };
}

type CacheState = { value: LatestRelease | null; at: number; ttl: number; inflight: Promise<LatestRelease | null> | null };
const g = globalThis as unknown as { __plkgapLatestRelease?: CacheState };

export async function getLatestRelease(): Promise<LatestRelease | null> {
    const c = (g.__plkgapLatestRelease ??= { value: null, at: 0, ttl: 0, inflight: null });
    if (c.at && Date.now() - c.at < c.ttl) return c.value;
    if (c.inflight) return c.inflight;
    c.inflight = (async () => {
        let value: LatestRelease | null = null;
        try {
            const res = await fetch(LATEST_YML_URL, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
            if (res.ok) value = parseLatestYml(await res.text());
        } catch {
            value = null;
        }
        if (!value) console.warn('plkgap: could not read latest release from GitHub');
        Object.assign(c, { value, at: Date.now(), ttl: value ? OK_TTL_MS : FAIL_TTL_MS, inflight: null });
        return value;
    })();
    return c.inflight;
}

/** สำหรับเทสต์ */
export function resetLatestReleaseCache() {
    g.__plkgapLatestRelease = undefined;
}
