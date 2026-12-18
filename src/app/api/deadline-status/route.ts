import { NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2';
import { pool } from '@/lib/db';
import { verifyToken } from '@/lib/jwt';
import { TRACKED_HOSTYPES } from '@/lib/hdcStatus';
import { bangkokToday, daysBetween, getDeadlineInfo, parseYmd } from '@/utils/deadline';
import { AFF_TAGS, affTagOf } from '@/utils/affiliation';

/**
 * GET /api/deadline-status?district=6501&hostype=...&date=2026-12-10
 *
 * ติดตามการส่ง 43 แฟ้ม (แฟ้ม Service) ของ "เดือนก่อนหน้า" เทียบกำหนดส่งวันที่ 15
 * อ่านจากตาราง hdc ซึ่ง sync จาก MOPH Open Data (s_opd_all) อัตโนมัติ (ดู src/lib/hdcSync.ts)
 * นับเฉพาะหน่วยบริการที่ hostype มีเกณฑ์ (ตรงกับที่ sync บันทึก)
 *
 * district: amp_code หรือ all (ค่าเริ่มต้น all)
 * hostype:  hostype_name ตามตัวกรอง "สังกัด" ของหน้าเว็บ (ไม่ระบุ = ทุกสังกัด)
 * date:     YYYY-MM-DD ใช้จำลองวันที่สำหรับทดสอบ (ค่าเริ่มต้น = วันนี้ตามเวลาไทย)
 */

// sync ปกติวันละ 2 รอบ — เกิน 26 ชม. แปลว่าตัว sync หยุดทำงาน
const STALE_MS = 26 * 60 * 60 * 1000;

/** "202612101554" -> "2026-12-10 15:54" */
const formatDateCom = (s: unknown) => {
    const v = s == null ? '' : String(s);
    return /^\d{12}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)} ${v.slice(8, 10)}:${v.slice(10, 12)}` : null;
};

export async function GET(request: Request) {
    const authHeader = request.headers.get('Authorization');
    const token = authHeader?.split(' ')[1];
    if (!token || !verifyToken(token)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const district = searchParams.get('district') || 'all';
    const hostype = searchParams.get('hostype') || null;
    const today = parseYmd(searchParams.get('date')) || bangkokToday();
    const info = getDeadlineInfo(today);
    // มาจาก dataMonthCode (01-12) เท่านั้น ปลอดภัยต่อ SQL injection
    const resultCol = `result${info.dataMonthCode}`;
    const statusCol = `status${info.dataMonthCode}`;

    try {
        const conditions = [`h.hostype_new IN (${TRACKED_HOSTYPES.map(() => '?').join(', ')})`];
        const params: (string | number)[] = [info.fiscalYear, ...TRACKED_HOSTYPES];
        if (district !== 'all') { conditions.push('h.amp_code = ?'); params.push(district); }
        if (hostype) { conditions.push('ht.hostype_name = ?'); params.push(hostype); }

        // หน่วยบริการเป็นตัวตั้ง — ไม่มีแถวใน hdc = ยังไม่ส่ง
        const [rows] = await pool.query<RowDataPacket[]>(`
            SELECT h.hospcode, h.hospname, h.amp_code, h.amp_name, ht.hostype_name,
                   hdc.${resultCol} AS result, hdc.${statusCol} AS status
            FROM hospital h
            LEFT JOIN hostype ht ON h.hostype_new = ht.hostype_new
            LEFT JOIN hdc ON hdc.hospcode = h.hospcode AND hdc.b_year = ?
            WHERE ${conditions.join(' AND ')}
            ORDER BY h.amp_code, h.hospcode`, params);

        // ข้อมูล ณ = เวลาที่ HDC ประมวลผล (date_com) ของปีงบนี้
        const [[meta]] = await pool.query<RowDataPacket[]>(
            `SELECT MAX(date_com) AS date_com FROM hdc WHERE b_year = ?`, [info.fiscalYear]);
        const [[log]] = await pool.query<RowDataPacket[]>(
            `SELECT MAX(d_update) AS synced FROM hdc_api WHERE b_year = ?`, [info.fiscalYear]);

        // วันที่ส่ง (ผ่านเกณฑ์ครั้งแรก) — ตารางจะถูกสร้างตอน sync ครั้งแรก ถ้ายังไม่มีถือว่ายังไม่ได้ติดตาม
        let tracked = false;
        const sentDateByHosp = new Map<string, string>();
        try {
            const [track] = await pool.query<RowDataPacket[]>(
                'SELECT 1 FROM hdc_send_track WHERE b_year = ? AND month = ?', [info.fiscalYear, info.dataMonthCode]);
            tracked = track.length > 0;
            if (tracked) {
                const [logs] = await pool.query<RowDataPacket[]>(
                    "SELECT hospcode, DATE_FORMAT(sent_date, '%Y-%m-%d') AS sent_date FROM hdc_send_log WHERE b_year = ? AND month = ?",
                    [info.fiscalYear, info.dataMonthCode]);
                for (const l of logs) sentDateByHosp.set(String(l.hospcode), String(l.sent_date));
            }
        } catch { tracked = false; }

        // เลยวันตัดสิน (วันที่ 23) แล้วยังไม่พบข้อมูล = ยังไม่ส่ง
        const pastJudge = info.today > info.judgeDate;
        const units = rows.map(h => {
            const code = String(h.hospcode);
            const sentDate = sentDateByHosp.get(code) ?? null;
            const sent = String(h.status || '').toUpperCase() === 'Y' || !!sentDate;
            // ontime = HDC พบภายในวันตัดสิน, late = พบหลังวันตัดสิน, missing = เลยวันตัดสินยังไม่พบ,
            // pending = ยังไม่ถึงวันตัดสินและยังไม่พบ, unknown = ส่งแล้วแต่ไม่มีวันที่ (เดือนก่อนเริ่มติดตาม)
            let timeliness: 'ontime' | 'late' | 'missing' | 'pending' | 'unknown';
            if (!sent) timeliness = pastJudge ? 'missing' : 'pending';
            else if (!sentDate) timeliness = 'unknown';
            else timeliness = sentDate <= info.judgeDate ? 'ontime' : 'late';
            return {
                code,
                name: h.hospname,
                amp_code: String(h.amp_code ?? ''),
                amp_name: h.amp_name,
                tag: affTagOf(h.hostype_name),
                result: Number(h.result) || 0,
                sent,
                sentDate,
                timeliness,
                // ช้า "อย่างน้อย" กี่วัน: หักเวลาประมวลผลที่ให้ไว้แล้ว
                daysLate: timeliness === 'late' && sentDate ? daysBetween(info.judgeDate, sentDate) : 0,
            };
        });

        const missing = units.filter(u => !u.sent);
        const late = units.filter(u => u.timeliness === 'late').sort((a, b) => b.daysLate - a.daysLate);
        const timelinessCount = {
            ontime: units.filter(u => u.timeliness === 'ontime').length,
            late: late.length,
            notSent: missing.length,
            unknown: units.filter(u => u.timeliness === 'unknown').length,
        };

        // สรุปหน่วยที่มีป้ายสังกัด (อปท. / สังกัดอื่น) — เฉพาะที่มีหน่วยบริการ
        const tagSummary = AFF_TAGS.map(tag => {
            const inTag = units.filter(u => u.tag === tag);
            return {
                tag,
                total: inTag.length,
                sent: inTag.filter(u => u.sent).length,
                ontime: inTag.filter(u => u.timeliness === 'ontime').length,
                late: inTag.filter(u => u.timeliness === 'late').length,
            };
        }).filter(t => t.total > 0);

        // สรุปรายอำเภอ (ใช้ในชีตสรุปของไฟล์ Excel)
        const districtMap = new Map<string, { amp_code: string; amp_name: string; total: number; sent: number; ontime: number; late: number }>();
        for (const u of units) {
            const d = districtMap.get(u.amp_code) || { amp_code: u.amp_code, amp_name: u.amp_name, total: 0, sent: 0, ontime: 0, late: 0 };
            d.total++;
            if (u.sent) d.sent++;
            if (u.timeliness === 'ontime') d.ontime++;
            if (u.timeliness === 'late') d.late++;
            districtMap.set(u.amp_code, d);
        }

        return NextResponse.json({
            ...info,
            district,
            hostype,
            source: 'opendata',
            asOf: formatDateCom(meta?.date_com),
            syncedAt: log?.synced ?? null,
            stale: !log?.synced || Date.now() - new Date(log.synced).getTime() > STALE_MS,
            total: units.length,
            sent: units.length - missing.length,
            missing,
            tracked,
            late,
            timelinessCount,
            districts: [...districtMap.values()],
            tagSummary,
        });
    } catch (error) {
        console.error('deadline-status error:', error);
        return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }
}
