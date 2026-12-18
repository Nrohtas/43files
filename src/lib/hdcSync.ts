import { RowDataPacket, ResultSetHeader } from 'mysql2';
import { pool } from '@/lib/db';
import { calculateHdcStatus, hdcThreshold } from '@/lib/hdcStatus';
import { bangkokToday, dataMonthStartOf, judgeDateOf } from '@/utils/deadline';

/**
 * ดึงข้อมูล s_opd_all จาก MOPH Open Data แล้ว upsert ลงตาราง hdc
 * (ย้ายมาจากโปรเจกต์ py-get-hdc — ทำงานเหมือนเดิม)
 *
 * - ข้ามหน่วยบริการที่ hostype_new ไม่มีเกณฑ์ (ไม่ได้ติดตาม 43 แฟ้ม)
 * - คำนวณ status01..status12 ด้วยเกณฑ์ใน hdcStatus.ts
 * - บันทึก log แต่ละปีงบลงตาราง hdc_api (h_y/h_n = จำนวน Y/N ของเดือนก่อนหน้า)
 */

const OPENDATA_URL = 'https://opendata.moph.go.th/api/report_data';
const PROVINCE = Number(process.env.HDC_PROVINCE || 65);
const MONTHS = ['10', '11', '12', '01', '02', '03', '04', '05', '06', '07', '08', '09'];
const PAGE = 10000;

interface OpenDataRow {
    hospcode: string;
    areacode?: string;
    date_com?: string;
    b_year?: string;
    target?: number;
    result?: number;
    [key: string]: unknown;
}

export interface YearSyncResult {
    year: string;
    ok: boolean;
    fetched: number;
    saved: number;
    skipped: number;
    h_y: number;
    h_n: number;
    dateCom: string | null;
    /** จำนวนหน่วยที่บันทึกวันส่งครั้งแรกในรอบนี้ */
    newlySent: number;
    error?: string;
    /** บันทึกวันส่งไม่สำเร็จ (ข้อมูล hdc บันทึกแล้ว) */
    logError?: string;
}

export interface SyncResult {
    startedAt: string;
    finishedAt: string;
    trigger: string;
    years: YearSyncResult[];
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function postOpenData(body: object) {
    for (let attempt = 0; ; attempt++) {
        const res = await fetch(OPENDATA_URL, {
            method: 'POST',
            // User-Agent ของ node ถูก Cloudflare ตอบ 403
            headers: { 'User-Agent': 'curl/8', 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(60000),
            cache: 'no-store',
        });
        if (res.ok) return res.json();
        // 429 = ยิงถี่เกิน -> รอแล้วลองใหม่ (สูงสุด 5 ครั้ง)
        if (res.status !== 429 || attempt === 5) throw new Error(`Open Data HTTP ${res.status}`);
        await sleep(2 ** attempt * 1000);
    }
}

export async function fetchOpenDataOpd(fiscalYear: string): Promise<OpenDataRow[]> {
    const rows: OpenDataRow[] = [];
    for (let offset = 0; ; offset += PAGE) {
        const body = await postOpenData({ tableName: 's_opd_all', year: Number(fiscalYear), province: PROVINCE, type: 'json', limit: PAGE, offset });
        const data: OpenDataRow[] = Array.isArray(body) ? body : (body?.data ?? []);
        const total = Number(body?.total) || data.length;
        rows.push(...data);
        if (rows.length >= total || !data.length) break;
        await sleep(400);
    }
    return rows;
}

/** ปีงบที่ต้อง sync: ปีงบปัจจุบัน + ปีก่อนหน้า (เวลาไทย) — เปลี่ยนเองเมื่อขึ้นปีงบใหม่ */
export function defaultSyncYears(): string[] {
    const { y, m } = bangkokToday();
    const current = y + 543 + (m >= 10 ? 1 : 0);
    return [String(current), String(current - 1)];
}

async function syncYear(year: string, hostypeByHosp: Map<string, string>, countMonth: string): Promise<YearSyncResult> {
    const result: YearSyncResult = { year, ok: false, fetched: 0, saved: 0, skipped: 0, h_y: 0, h_n: 0, dateCom: null, newlySent: 0 };
    try {
        const rows = await fetchOpenDataOpd(year);
        result.fetched = rows.length;
        if (!rows.length) throw new Error('Open Data ไม่มีข้อมูลของปีงบนี้');
        result.dateCom = rows[0]?.date_com ?? null;

        const columns = ['id', 'hospcode', 'areacode', 'date_com', 'b_year', 'target', 'result',
            ...MONTHS.flatMap(mm => [`result${mm}`, `status${mm}`]), 'd_update'];
        const values: unknown[][] = [];
        const sentByMonth = new Map<string, { hospcode: string; result: number }[]>(MONTHS.map(mm => [mm, []]));

        for (const r of rows) {
            const hospcode = String(r.hospcode);
            const hostype = hostypeByHosp.get(hospcode);
            if (hdcThreshold(hostype) === null) { result.skipped++; continue; }

            const bYear = String(r.b_year || year);
            const row: unknown[] = [`${hospcode}_${bYear}`, hospcode, r.areacode ?? null, r.date_com ?? null, bYear, Number(r.target) || 0, Number(r.result) || 0];
            for (const mm of MONTHS) {
                const val = Number(r[`result${mm}`]) || 0;
                const status = calculateHdcStatus(hostype, val);
                row.push(val, status);
                if (status === 'Y') sentByMonth.get(mm)!.push({ hospcode, result: val });
                if (mm === countMonth) {
                    if (status === 'Y') result.h_y++;
                    else result.h_n++;
                }
            }
            row.push(new Date());
            values.push(row);
        }

        if (values.length) {
            const updates = columns.filter(c => c !== 'id').map(c => `${c} = VALUES(${c})`).join(', ');
            await pool.query<ResultSetHeader>(
                `INSERT INTO hdc (${columns.join(', ')}) VALUES ? ON DUPLICATE KEY UPDATE ${updates}`,
                [values]
            );
        }
        result.saved = values.length;

        await pool.query(
            'INSERT INTO hdc_api (b_year, h_count, h_y, h_n, d_update) VALUES (?, ?, ?, ?, NOW())',
            [year, result.fetched, result.h_y, result.h_n]
        );
        result.ok = true;

        // บันทึกวันส่ง — ถ้าพลาดไม่ทำให้การ sync หลักล้ม แต่รายงานไว้
        try {
            result.newlySent = await logFirstSent(year, rows[0]?.date_com, sentByMonth);
        } catch (err) {
            result.logError = err instanceof Error ? err.message : String(err);
            console.error(`[hdc-sync] บันทึกวันส่งปี ${year} ไม่สำเร็จ:`, err);
        }
    } catch (err) {
        result.error = err instanceof Error ? err.message : String(err);
    }
    return result;
}

/** "202612101554" -> "2026-12-10" ; รูปแบบผิด = วันนี้ (เวลาไทย) */
function dateComToDate(dateCom: unknown): string {
    const s = dateCom == null ? '' : String(dateCom);
    if (/^\d{8}/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    const t = bangkokToday();
    return `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`;
}

/**
 * บันทึก "วันที่ส่ง" = ครั้งแรกที่หน่วยบริการผ่านเกณฑ์ของเดือนนั้น (ใช้วันที่ HDC ประมวลผล date_com)
 * - เริ่มติดตามเดือนใดก็ต่อเมื่อเดือนนั้นเริ่มแล้วและยังไม่เลยวันตัดสิน (วันที่ 23 ดู JUDGE_DAY)
 *   จึงตัดสินได้แน่นอนว่าตรงเวลาหรือช้า — เดือนที่เลยกำหนดไปก่อนเริ่มติดตาม = ไม่ทราบ
 * - ติดตามแล้วบันทึกต่อไปเรื่อย ๆ หน่วยที่ส่งหลังวันที่ 15 จะได้วันที่ส่งจริงไว้คิดว่าช้ากี่วัน
 * - INSERT IGNORE: บันทึกครั้งแรกครั้งเดียว ไม่ทับ
 */
async function logFirstSent(year: string, dateCom: unknown, sentByMonth: Map<string, { hospcode: string; result: number }[]>): Promise<number> {
    const sentDate = dateComToDate(dateCom);
    let inserted = 0;
    for (const [mm, units] of sentByMonth) {
        const month = Number(mm);
        // เดือนข้อมูลยังไม่เริ่ม -> ข้าม
        if (dataMonthStartOf(year, month) > sentDate) continue;

        const [tracked] = await pool.query<RowDataPacket[]>(
            'SELECT started_date FROM hdc_send_track WHERE b_year = ? AND month = ?', [year, mm]);
        if (!tracked.length) {
            // เริ่มติดตามได้เฉพาะเดือนที่ยังไม่เลยวันตัดสิน — ทุกหน่วยที่พบตอนนี้ยังนับว่าตรงเวลาได้ถูกต้อง
            if (sentDate > judgeDateOf(year, month)) continue;
            await pool.query('INSERT IGNORE INTO hdc_send_track (b_year, month, started_date) VALUES (?, ?, ?)', [year, mm, sentDate]);
        }

        if (!units.length) continue;
        const [res] = await pool.query<ResultSetHeader>(
            'INSERT IGNORE INTO hdc_send_log (b_year, month, hospcode, sent_date, date_com, result, synced_at) VALUES ?',
            [units.map(u => [year, mm, u.hospcode, sentDate, dateCom == null ? null : String(dateCom), u.result, new Date()])]
        );
        inserted += res.affectedRows;
    }
    return inserted;
}

async function ensureLogTable() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS hdc_send_track (
            b_year VARCHAR(4) NOT NULL COMMENT 'ปีงบประมาณ',
            month CHAR(2) NOT NULL COMMENT 'เดือนข้อมูล 01-12',
            started_date DATE NOT NULL COMMENT 'วันที่เริ่มติดตาม (ก่อนครบกำหนด)',
            PRIMARY KEY (b_year, month)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='เดือนที่ติดตามวันส่ง 43 แฟ้ม'`);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS hdc_send_log (
            b_year VARCHAR(4) NOT NULL COMMENT 'ปีงบประมาณ',
            month CHAR(2) NOT NULL COMMENT 'เดือนข้อมูล 01-12',
            hospcode VARCHAR(5) NOT NULL,
            sent_date DATE NOT NULL COMMENT 'วันที่ผ่านเกณฑ์ครั้งแรก (ตาม date_com ของ HDC)',
            date_com VARCHAR(14) NULL COMMENT 'date_com ของ Open Data ตอนพบครั้งแรก',
            result INT NULL COMMENT 'จำนวนครั้งบริการตอนพบครั้งแรก',
            synced_at DATETIME NULL COMMENT 'เวลาที่ sync พบครั้งแรก',
            PRIMARY KEY (b_year, month, hospcode)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='วันที่ส่ง 43 แฟ้ม (ผ่านเกณฑ์ครั้งแรก) รายหน่วยรายเดือน'`);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS hdc_api (
            api_id INT AUTO_INCREMENT PRIMARY KEY,
            b_year VARCHAR(4) DEFAULT NULL COMMENT 'ปีงบประมาณ',
            h_count INT COMMENT 'จำนวน hospcode',
            h_y INT DEFAULT 0 COMMENT 'จำนวน status Y',
            h_n INT DEFAULT 0 COMMENT 'จำนวน status N',
            d_update DATETIME COMMENT 'วันเวลาที่บันทึก'
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// กันรันซ้อน (ตั้งเวลา + กดปุ่มพร้อมกัน) — เก็บใน globalThis ให้รอด hot reload
const g = globalThis as unknown as { __hdcSyncRunning?: Promise<SyncResult> | null };

export function isSyncRunning() {
    return !!g.__hdcSyncRunning;
}

export async function syncHdcFromOpenData(trigger: string, years: string[] = defaultSyncYears()): Promise<SyncResult> {
    if (g.__hdcSyncRunning) return g.__hdcSyncRunning;

    const run = (async () => {
        const startedAt = new Date().toISOString();
        await ensureLogTable();

        const [hospitals] = await pool.query<RowDataPacket[]>('SELECT hospcode, hostype_new FROM hospital');
        const hostypeByHosp = new Map(hospitals.map(h => [String(h.hospcode), String(h.hostype_new ?? '')]));

        // นับ Y/N ของเดือนก่อนหน้า (เหมือน py-get-hdc)
        const { m } = bangkokToday();
        const countMonth = String(m === 1 ? 12 : m - 1).padStart(2, '0');

        const results: YearSyncResult[] = [];
        for (const year of years) results.push(await syncYear(year, hostypeByHosp, countMonth));

        const summary = { startedAt, finishedAt: new Date().toISOString(), trigger, years: results };
        console.log(`[hdc-sync] ${trigger}: ` + results.map(r =>
            r.ok ? `${r.year} ok (fetched ${r.fetched}, saved ${r.saved}, skipped ${r.skipped}, Y ${r.h_y}, N ${r.h_n}, new sent ${r.newlySent})`
                : `${r.year} FAILED: ${r.error}`).join(' | '));
        return summary;
    })();

    g.__hdcSyncRunning = run;
    try {
        return await run;
    } finally {
        g.__hdcSyncRunning = null;
    }
}
