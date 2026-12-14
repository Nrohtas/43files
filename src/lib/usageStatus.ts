// ตรรกะสถานะการใช้งาน PlkGap ที่ใช้ร่วมกันทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ (ไม่มี dependency ฝั่งเซิร์ฟเวอร์)

export type UsageStatus = 'active' | 'idle' | 'inactive' | 'never';
export type VersionStatus = 'latest' | 'outdated';

const DAY = 24 * 60 * 60 * 1000;
const BKK_OFFSET = 7 * 60 * 60 * 1000;

/** นับจำนวนวันตามปฏิทินไทย (0 = วันนี้, 1 = เมื่อวาน) */
function bangkokDaysAgo(ms: number, now: number): number {
    return Math.floor((now + BKK_OFFSET) / DAY) - Math.floor((ms + BKK_OFFSET) / DAY);
}

/** วันนี้ (ตามวันที่ไทย) = active, ภายใน 7 วัน = idle, เกิน 7 วัน = inactive, ไม่มีข้อมูล = never */
export function statusOf(iso: string | null, now: number): UsageStatus {
    if (!iso) return 'never';
    const ms = Date.parse(iso);
    if (isNaN(ms)) return 'never';
    const days = bangkokDaysAgo(ms, now);
    if (days <= 0) return 'active';
    if (days <= 7) return 'idle';
    return 'inactive';
}

/** เทียบเวอร์ชันแบบตัวเลขคั่นจุด (เช่น 2026.1211.0) */
export function cmpVersion(a: string, b: string): number {
    const pa = a.split(/[.\-+]/), pb = b.split(/[.\-+]/);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const x = parseInt(pa[i] ?? '0', 10), y = parseInt(pb[i] ?? '0', 10);
        if (!isNaN(x) && !isNaN(y) && x !== y) return x - y;
    }
    return 0;
}

export function maxVersionOf(versions: (string | null | undefined)[]): string | null {
    let max: string | null = null;
    for (const v of versions) if (v && (!max || cmpVersion(v, max) > 0)) max = v;
    return max;
}

/** ISO UTC -> วันที่ตามเวลาประเทศไทย 'YYYY-MM-DD' (ตัดเวลาทิ้ง) */
export function bangkokDate(iso: string | null): string | null {
    if (!iso) return null;
    const ms = Date.parse(iso);
    if (isNaN(ms)) return null;
    return new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
