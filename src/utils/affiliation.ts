/**
 * ป้ายสังกัดที่แสดงในวงเล็บท้ายชื่อหน่วยบริการในการแจ้งเตือน
 * - "อปท."      : หน่วยที่ถ่ายโอนไปท้องถิ่น
 * - "สังกัดอื่น" : hostype_name = สังกัดอื่น
 * หน่วยสังกัด สธ. ไม่ติดป้าย
 * ตัดสินจาก hostype.hostype_name
 */
export type AffTag = 'อปท.' | 'สังกัดอื่น';

/** ลำดับการแสดงผล */
export const AFF_TAGS: AffTag[] = ['อปท.', 'สังกัดอื่น'];

export function affTagOf(hostypeName: string | null | undefined): AffTag | null {
    const name = (hostypeName || '').trim();
    if (/อปท|ท้องถิ่น|เทศบาล|อบจ|อบต/.test(name)) return 'อปท.';
    if (name.includes('อื่น')) return 'สังกัดอื่น';
    return null;
}

/**
 * สีชื่อหน่วยตามสังกัด (รหัส hostype_new) — ชุดเดียวกับ /hdc/report, /oppp/report, /hdc/service:
 * สธ. (05, 07, 08, 11, 18) เขียว / อปท. (21) ม่วง / อื่น ๆ สีปกติ
 */
export const AFF_GREEN_CODES = ['05', '07', '08', '11', '18', '5', '7', '8'];
export const AFF_PURPLE_CODES = ['21'];
export const AFF_GREEN = '#059669';
export const AFF_PURPLE = '#7C3AED';

export function affColorOf(hostype: string | number | null | undefined): string | null {
    const code = hostype == null ? '' : String(hostype).trim();
    if (AFF_GREEN_CODES.includes(code)) return AFF_GREEN;
    if (AFF_PURPLE_CODES.includes(code)) return AFF_PURPLE;
    return null;
}
