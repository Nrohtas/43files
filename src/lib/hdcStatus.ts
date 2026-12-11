/**
 * เกณฑ์ "ส่งแล้ว" ของแฟ้ม Service (HDC) ตามประเภทหน่วยบริการ (hostype_new)
 * ใช้ร่วมกันระหว่างการ sync จาก Open Data, การอัปโหลดไฟล์ และการติดตามกำหนดส่ง
 * เพื่อให้ตัดสินตรงกันทุกหน้า
 *
 * จำนวนครั้งบริการต้อง "มากกว่า" ค่านี้จึงนับว่าส่งแล้ว
 */
const THRESHOLDS: Record<number, number> = {
    13: 99, 18: 99, 21: 99,
    5: 9999, 12: 9999,
    8: 499, 11: 499,
    7: 4999,
};

/** hostype ที่ติดตามการส่ง 43 แฟ้ม (มีเกณฑ์) — hostype อื่นไม่นำมาคิด */
export const TRACKED_HOSTYPES = Object.keys(THRESHOLDS).map(Number);

export function hdcThreshold(hostype: string | number | null | undefined): number | null {
    const type = parseInt(String(hostype ?? '0'));
    return THRESHOLDS[type] ?? null;
}

export function calculateHdcStatus(hostype: string | number | null | undefined, serviceVal: unknown): 'Y' | 'N' {
    const threshold = hdcThreshold(hostype);
    if (threshold === null) return 'N';
    const service = parseInt(String(serviceVal ?? '')) || 0;
    return service > threshold ? 'Y' : 'N';
}
