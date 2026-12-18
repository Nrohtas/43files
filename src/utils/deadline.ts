/**
 * กำหนดส่ง 43 แฟ้ม: ข้อมูลเดือน M ต้องส่งภายในวันที่ 15 ของเดือน M+1
 * (เช่น ข้อมูล ต.ค. 69 ต้องส่งภายใน 15 พ.ย. 69) และเริ่มเตือนตั้งแต่วันที่ 10
 *
 * คำนวณด้วยวันที่ตามเวลาไทย (UTC+7) เสมอ เซิร์ฟเวอร์จะตั้ง timezone อะไรก็ได้ผลเดียวกัน
 */

export const WARN_START_DAY = 10;
export const DUE_DAY = 15;
/**
 * วันสุดท้ายที่นับว่าตรงเวลา (ตัดสินด้วยวันที่ HDC ประมวลผลพบข้อมูล)
 * HDC จังหวัดพิษณุโลกใช้เวลาประมวลผลราว 4 วันหลังหน่วยบริการส่ง กำหนดส่งตามหนังสือคือวันที่ 15
 * เผื่อรอบประมวลผล 2 รอบ (4 วัน x 2 = 8 วัน)
 * จึงให้ HDC พบข้อมูลภายในวันที่ 23 ยังนับว่าตรงเวลา ตั้งแต่วันที่ 24 = ส่งช้า
 */
export const JUDGE_DAY = 23;

export type DeadlinePhase = 'normal' | 'warning' | 'due' | 'overdue';

export interface DeadlineInfo {
    /** วันนี้ (เวลาไทย) รูปแบบ YYYY-MM-DD ค.ศ. */
    today: string;
    /** เดือนของข้อมูลที่กำลังติดตาม 1-12 */
    dataMonth: number;
    /** เดือนของข้อมูลแบบ 2 หลัก ตรงกับคอลัมน์ result10/status10 ... */
    dataMonthCode: string;
    /** ปีงบประมาณ (พ.ศ.) ของเดือนข้อมูล */
    fiscalYear: string;
    /** เช่น "พ.ย. 69" */
    dataMonthLabel: string;
    /** เช่น "15 ธ.ค. 69" */
    deadlineLabel: string;
    /** วันครบกำหนด YYYY-MM-DD ค.ศ. เช่น "2026-12-15" */
    deadlineDate: string;
    /** วันสุดท้ายที่ HDC ประมวลผลแล้วยังนับว่าตรงเวลา เช่น "2026-12-23" */
    judgeDate: string;
    /** เช่น "23 ธ.ค. 69" */
    judgeLabel: string;
    /** เช่น "10 ธ.ค. 69" */
    warnStartLabel: string;
    /** จำนวนวันก่อนถึงกำหนด (0 = วันนี้ครบกำหนด, ติดลบ = เลยกำหนด) */
    daysLeft: number;
    phase: DeadlinePhase;
}

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

const shortThaiYear = (yearAD: number) => String(yearAD + 543).slice(-2);

/** วันที่ปัจจุบันตามเวลาไทย -> { y, m (1-12), d } */
export function bangkokToday(now: Date = new Date()): { y: number; m: number; d: number } {
    const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    return { y: bkk.getUTCFullYear(), m: bkk.getUTCMonth() + 1, d: bkk.getUTCDate() };
}

/** แปลง "YYYY-MM-DD" -> { y, m, d } ; รูปแบบผิดคืน null */
export function parseYmd(s: string | null | undefined): { y: number; m: number; d: number } | null {
    const match = s?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return { y, m, d };
}

/**
 * ข้อมูลที่ติดตามคือ "เดือนก่อนหน้า" ของวันนี้ เสมอ
 * - วันที่ 1-9   : normal  (ยังไม่เตือน)
 * - วันที่ 10-14 : warning (นับถอยหลัง)
 * - วันที่ 15    : due     (ครบกำหนดวันนี้)
 * - วันที่ 16+   : overdue (เลยกำหนด ยังไม่ส่ง = ล่าช้า)
 */
export function getDeadlineInfo(today: { y: number; m: number; d: number } = bangkokToday()): DeadlineInfo {
    const { y, m, d } = today;

    // เดือนของข้อมูล = เดือนก่อนหน้า
    const dataMonth = m === 1 ? 12 : m - 1;
    const dataYearAD = m === 1 ? y - 1 : y;
    const fiscalYearAD = dataMonth >= 10 ? dataYearAD + 1 : dataYearAD;

    const daysLeft = DUE_DAY - d;
    let phase: DeadlinePhase;
    if (d < WARN_START_DAY) phase = 'normal';
    else if (d < DUE_DAY) phase = 'warning';
    else if (d === DUE_DAY) phase = 'due';
    else phase = 'overdue';

    return {
        today: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        dataMonth,
        dataMonthCode: String(dataMonth).padStart(2, '0'),
        fiscalYear: String(fiscalYearAD + 543),
        dataMonthLabel: `${THAI_MONTHS[dataMonth - 1]} ${shortThaiYear(dataYearAD)}`,
        deadlineLabel: `${DUE_DAY} ${THAI_MONTHS[m - 1]} ${shortThaiYear(y)}`,
        deadlineDate: `${y}-${String(m).padStart(2, '0')}-${String(DUE_DAY).padStart(2, '0')}`,
        judgeDate: `${y}-${String(m).padStart(2, '0')}-${String(JUDGE_DAY).padStart(2, '0')}`,
        judgeLabel: `${JUDGE_DAY} ${THAI_MONTHS[m - 1]} ${shortThaiYear(y)}`,
        warnStartLabel: `${WARN_START_DAY} ${THAI_MONTHS[m - 1]} ${shortThaiYear(y)}`,
        daysLeft,
        phase,
    };
}

/**
 * วันครบกำหนดส่งของข้อมูลเดือน dataMonth (1-12) ในปีงบ fiscalYear (พ.ศ.)
 * เช่น (2570, 11) -> "2026-12-15" ; (2570, 9) -> "2027-10-15"
 */
export function deadlineDateOf(fiscalYear: string | number, dataMonth: number): string {
    const fyAD = Number(fiscalYear) - 543;
    const dataYearAD = dataMonth >= 10 ? fyAD - 1 : fyAD;
    const dueMonth = dataMonth === 12 ? 1 : dataMonth + 1;
    const dueYear = dataMonth === 12 ? dataYearAD + 1 : dataYearAD;
    return `${dueYear}-${String(dueMonth).padStart(2, '0')}-${String(DUE_DAY).padStart(2, '0')}`;
}

/** วันแรกของเดือนข้อมูล YYYY-MM-DD */
export function dataMonthStartOf(fiscalYear: string | number, dataMonth: number): string {
    const fyAD = Number(fiscalYear) - 543;
    const dataYearAD = dataMonth >= 10 ? fyAD - 1 : fyAD;
    return `${dataYearAD}-${String(dataMonth).padStart(2, '0')}-01`;
}

/** จำนวนวันระหว่าง 2 วันที่ (YYYY-MM-DD) b - a */
export function daysBetween(a: string, b: string): number {
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

/** "2026-12-17" -> "17 ธ.ค. 69" */
export function thaiShortDate(ymd: string | null | undefined): string {
    const p = parseYmd(ymd);
    return p ? `${p.d} ${THAI_MONTHS[p.m - 1]} ${shortThaiYear(p.y)}` : '-';
}

/** วันสุดท้ายที่ HDC ประมวลผลแล้วยังนับว่าตรงเวลา ของข้อมูลเดือน dataMonth เช่น (2570, 11) -> "2026-12-20" */
export function judgeDateOf(fiscalYear: string | number, dataMonth: number): string {
    return deadlineDateOf(fiscalYear, dataMonth).slice(0, 8) + String(JUDGE_DAY).padStart(2, '0');
}
