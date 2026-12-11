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
