import { RowDataPacket } from 'mysql2';
import { pool } from '@/lib/db';
import { daysBetween, judgeDateOf } from '@/utils/deadline';

/** ลำดับเดือนตามปีงบ: index 0 = ต.ค. ... 11 = ก.ย. */
export const FISCAL_MONTHS = ['10', '11', '12', '01', '02', '03', '04', '05', '06', '07', '08', '09'];

/** วันที่ส่งของหน่วยในเดือนหนึ่ง: s = ontime/late, d = วันที่ HDC พบข้อมูล (YYYY-MM-DD), late = ช้าอย่างน้อยกี่วัน */
export interface MonthTiming {
    s: 'ontime' | 'late';
    d: string;
    late: number;
}

/**
 * อ่านวันที่ส่ง (ผ่านเกณฑ์ครั้งแรก) ทั้งปีงบ จาก hdc_send_log (บันทึกโดย sync — ดู hdcSync.ts)
 * คืน hospcode -> 12 ช่องตามลำดับ FISCAL_MONTHS (null = ไม่มีบันทึก)
 * ตารางยังไม่ถูกสร้าง (ยังไม่เคย sync) -> คืน Map ว่าง
 */
export async function getSendTiming(fiscalYear: string): Promise<Map<string, (MonthTiming | null)[]>> {
    const byHosp = new Map<string, (MonthTiming | null)[]>();
    try {
        const [rows] = await pool.query<RowDataPacket[]>(
            "SELECT hospcode, month, DATE_FORMAT(sent_date, '%Y-%m-%d') AS sent_date FROM hdc_send_log WHERE b_year = ?",
            [fiscalYear]
        );
        for (const r of rows) {
            const idx = FISCAL_MONTHS.indexOf(String(r.month));
            if (idx < 0) continue;
            const judge = judgeDateOf(fiscalYear, Number(r.month));
            const d = String(r.sent_date);
            const late = d > judge ? daysBetween(judge, d) : 0;
            const arr = byHosp.get(String(r.hospcode)) ?? new Array(12).fill(null);
            arr[idx] = { s: late > 0 ? 'late' : 'ontime', d, late };
            byHosp.set(String(r.hospcode), arr);
        }
    } catch {
        /* ยังไม่มีตาราง = ยังไม่มีบันทึกวันส่ง */
    }
    return byHosp;
}
