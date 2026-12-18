import * as XLSX from 'xlsx';
import { thaiShortDate, type DeadlinePhase } from './deadline';
import { shortHospName } from './hospName';
import { AFF_TAGS, type AffTag } from './affiliation';

export interface MissingUnit {
    code: string;
    name: string;
    amp_code: string;
    amp_name: string;
    /** ป้ายสังกัดในวงเล็บ (อปท. / สังกัดอื่น); สธ. = null */
    tag: AffTag | null;
    result: number;
    /** วันที่ส่ง (ผ่านเกณฑ์ครั้งแรก) YYYY-MM-DD; null = ไม่มีบันทึก */
    sentDate?: string | null;
    timeliness?: Timeliness;
    /** ส่งช้ากี่วัน (เฉพาะ late) */
    daysLate?: number;
}

/** ontime = ส่งภายในกำหนด, late = ส่งหลังกำหนด, missing = เลยกำหนดยังไม่ส่ง,
 *  pending = ยังไม่ถึงกำหนดและยังไม่ส่ง, unknown = ส่งแล้วแต่ไม่มีวันที่ (เดือนก่อนเริ่มติดตาม) */
export type Timeliness = 'ontime' | 'late' | 'missing' | 'pending' | 'unknown';

export interface DistrictSummary {
    amp_code: string;
    amp_name: string;
    total: number;
    sent: number;
    ontime?: number;
    late?: number;
}

export interface DeadlineStatus {
    today: string;
    dataMonthCode: string;
    fiscalYear: string;
    dataMonthLabel: string;
    deadlineLabel: string;
    deadlineDate?: string;
    judgeDate?: string;
    judgeLabel?: string;
    daysLeft: number;
    phase: DeadlinePhase;
    source: 'opendata' | 'database';
    asOf: string | null;
    /** เวลาที่ sync จาก Open Data ล่าสุด (ISO) */
    syncedAt?: string | null;
    /** sync ล่าสุดเกิน 26 ชม. (ปกติ sync วันละ 2 รอบ) = ตัว sync น่าจะหยุดทำงาน */
    stale?: boolean;
    total: number;
    sent: number;
    missing: MissingUnit[];
    /** เดือนนี้ติดตามวันส่งตั้งแต่ก่อนครบกำหนดหรือไม่ (false = แยกตรงเวลา/ช้าไม่ได้) */
    tracked?: boolean;
    /** หน่วยที่ส่งหลังกำหนด เรียงจากช้ามากไปน้อย */
    late?: MissingUnit[];
    timelinessCount?: { ontime: number; late: number; notSent: number; unknown: number };
    districts: DistrictSummary[];
    /** สรุปหน่วยที่มีป้ายสังกัด ในขอบเขตที่เลือก */
    tagSummary: { tag: AffTag; total: number; sent: number; ontime?: number; late?: number }[];
}

/** "เข้า HDC 22 ธ.ค. 69 (ช้าอย่างน้อย 3 วัน)" */
export const lateText = (u: MissingUnit) => `เข้า HDC ${thaiShortDate(u.sentDate)} (ช้าอย่างน้อย ${u.daysLate} วัน)`;

/** เช่น "อปท. 2 · สังกัดอื่น 1" ; ไม่มีหน่วยที่ติดป้าย = '' */
export function missingTagText(d: DeadlineStatus): string {
    return AFF_TAGS
        .map(tag => ({ tag, n: d.missing.filter(u => u.tag === tag).length }))
        .filter(x => x.n > 0)
        .map(x => `${x.tag} ${x.n}`)
        .join(' · ');
}

const tagSuffix = (u: MissingUnit) => (u.tag ? ` (${u.tag})` : '');

const unitStatus = (u: MissingUnit) => (u.result > 0 ? 'มีข้อมูลแล้ว แต่ยังไม่ถึงเกณฑ์' : 'ยังไม่มีข้อมูล');

export const deadlineText = (d: DeadlineStatus) =>
    d.phase === 'overdue' ? `เลยกำหนดมาแล้ว ${-d.daysLeft} วัน`
        : d.phase === 'due' ? 'ครบกำหนดวันนี้'
            : `เหลืออีก ${d.daysLeft} วัน`;

const sourceText = (d: DeadlineStatus) =>
    `ที่มา: ${d.source === 'opendata' ? 'MOPH Open Data (s_opd_all)' : 'ข้อมูลอัปโหลดล่าสุด'}${d.asOf ? ` ณ ${d.asOf} น.` : ''}`;

/** จัดกลุ่มหน่วยที่ยังไม่ส่งตามอำเภอ เรียงตามรหัสอำเภอ */
export function groupByDistrict(units: MissingUnit[]) {
    const groups = new Map<string, { code: string; name: string; units: MissingUnit[] }>();
    for (const u of units) {
        const g = groups.get(u.amp_code) || { code: u.amp_code, name: u.amp_name, units: [] };
        g.units.push(u);
        groups.set(u.amp_code, g);
    }
    return [...groups.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** ข้อความสำหรับวางในกลุ่ม LINE เพื่อติดตามหน่วยที่ยังไม่ส่ง */
export function buildLineMessage(d: DeadlineStatus, scopeLabel: string): string {
    const lines = [
        `📢 ติดตามการส่ง 43 แฟ้ม (${scopeLabel})`,
        `ข้อมูลเดือน ${d.dataMonthLabel} กำหนดส่งภายใน ${d.deadlineLabel} (${deadlineText(d)})`,
        `ส่งแล้ว ${d.sent}/${d.total} แห่ง · ${d.phase === 'overdue' ? 'ยังไม่ส่ง/ส่งล่าช้า' : 'ยังไม่ส่ง'} ${d.missing.length} แห่ง${missingTagText(d) ? ` (${missingTagText(d)})` : ''}`,
    ];
    if (d.late?.length) lines.push(`ส่งแล้วแต่ช้า ${d.late.length} แห่ง`);
    for (const g of groupByDistrict(d.missing)) {
        lines.push('', `▪️ อ.${g.name || g.code} (${g.units.length})`);
        g.units.forEach(u => lines.push(`- ${u.code} ${shortHospName(u.name)}${tagSuffix(u)}${u.result > 0 ? ' (มีข้อมูลแล้ว ยังไม่ถึงเกณฑ์)' : ''}`));
    }
    lines.push('', sourceText(d));
    return lines.join('\n');
}

/** คัดลอกข้อความ; navigator.clipboard ใช้ได้เฉพาะ https/localhost จึงมีทางสำรองสำหรับ http ในเครือข่าย */
export async function copyText(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch { /* ใช้ทางสำรองด้านล่าง */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    document.body.removeChild(ta);
    return ok;
}

/** ไฟล์ Excel: รายชื่อที่ยังไม่ส่ง (มีช่องบันทึกการติดตาม) + สรุปรายอำเภอ (ตรงเวลา/ช้า) + รายชื่อส่งช้า */
export function exportDeadlineExcel(d: DeadlineStatus, scopeLabel: string) {
    const title = `รายชื่อหน่วยบริการที่ยังไม่ส่ง 43 แฟ้ม ข้อมูลเดือน ${d.dataMonthLabel} (${scopeLabel})`;
    const subtitle = `กำหนดส่งภายใน ${d.deadlineLabel} (${deadlineText(d)}) · ส่งแล้ว ${d.sent}/${d.total} แห่ง · ${sourceText(d)}`;

    // ชีต 1: รายชื่อ — รหัสเป็นข้อความ (string) จึงไม่ถูกตัด 0 นำหน้า
    const header = ['ลำดับ', 'อำเภอ', 'รหัสหน่วยบริการ', 'ชื่อหน่วยบริการ', 'สังกัด', 'ข้อมูลที่มีแล้ว (ครั้ง)', 'สถานะ', 'วันที่ติดตาม', 'ผู้ติดตาม', 'หมายเหตุ'];
    const rows: (string | number)[][] = [];
    let no = 1;
    for (const g of groupByDistrict(d.missing)) {
        for (const u of g.units) {
            rows.push([no++, g.name || g.code, u.code, u.name, u.tag ?? '', u.result, unitStatus(u), '', '', '']);
        }
    }
    const ws1 = XLSX.utils.aoa_to_sheet([[title], [subtitle], [], header, ...rows]);
    ws1['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: header.length - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: header.length - 1 } },
    ];
    ws1['!cols'] = [{ wch: 7 }, { wch: 16 }, { wch: 15 }, { wch: 38 }, { wch: 10 }, { wch: 18 }, { wch: 28 }, { wch: 14 }, { wch: 18 }, { wch: 30 }];
    ws1['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 3, c: 0 }, e: { r: 3 + rows.length, c: header.length - 1 } }) };

    // ชีต 2: สรุปรายอำเภอ
    // ตรงเวลา/ส่งช้า แยกได้เฉพาะเดือนที่ติดตามวันส่งตั้งแต่ก่อนครบกำหนด
    const tracked = !!d.tracked;
    const sumHeader = ['รหัสอำเภอ', 'อำเภอ', 'หน่วยบริการทั้งหมด', 'ส่งแล้ว', 'ตรงเวลา', 'ส่งช้า', 'ยังไม่ส่ง', 'ร้อยละที่ส่งแล้ว', 'ร้อยละที่ส่งตรงเวลา'];
    const pct = (sent: number, total: number) => (total ? Math.round((sent / total) * 1000) / 10 : 0);
    const row = (code: string, name: string, x: { total: number; sent: number; ontime?: number; late?: number }): (string | number)[] => [
        code, name, x.total, x.sent,
        tracked ? x.ontime ?? 0 : '-', tracked ? x.late ?? 0 : '-',
        x.total - x.sent, pct(x.sent, x.total), tracked ? pct(x.ontime ?? 0, x.total) : '-',
    ];
    const sumRows: (string | number)[][] = [...d.districts]
        .sort((a, b) => a.amp_code.localeCompare(b.amp_code))
        .map(x => row(x.amp_code, x.amp_name, x));
    sumRows.push(row('', 'รวม', { total: d.total, sent: d.sent, ontime: d.timelinessCount?.ontime, late: d.timelinessCount?.late }));

    // บรรทัดย่อย: ในจำนวนนี้เป็นหน่วยสังกัด อปท. / สังกัดอื่น
    const tagRows: (string | number)[][] = (d.tagSummary ?? [])
        .map(t => row('', `ในจำนวนนี้ ${t.tag === 'อปท.' ? 'สังกัด อปท.' : t.tag}`, t));
    if (tagRows.length) tagRows.unshift([]);

    const ws2 = XLSX.utils.aoa_to_sheet([
        [`สรุปการส่ง 43 แฟ้ม ข้อมูลเดือน ${d.dataMonthLabel} รายอำเภอ`], [subtitle], [],
        sumHeader, ...sumRows, ...tagRows,
        ...(tracked ? [] : [[], ['หมายเหตุ: เดือนนี้ไม่ได้บันทึกวันส่งตั้งแต่ก่อนครบกำหนด จึงแยกตรงเวลา/ส่งช้าไม่ได้']]),
    ]);
    ws2['!cols'] = [{ wch: 11 }, { wch: 22 }, { wch: 18 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 16 }, { wch: 18 }];

    // ชีต 3: ส่งช้า (มีเมื่อมีหน่วยส่งหลังกำหนด)
    const lateUnits = d.late ?? [];
    let ws3: XLSX.WorkSheet | null = null;
    if (lateUnits.length) {
        const lateHeader = ['ลำดับ', 'อำเภอ', 'รหัสหน่วยบริการ', 'ชื่อหน่วยบริการ', 'สังกัด', 'วันที่ HDC ประมวลผลพบข้อมูล', 'ช้าอย่างน้อย (วัน)'];
        const lateRows = lateUnits.map((u, i) => [i + 1, u.amp_name || u.amp_code, u.code, u.name, u.tag ?? '', thaiShortDate(u.sentDate), u.daysLate ?? 0]);
        ws3 = XLSX.utils.aoa_to_sheet([
            [`หน่วยบริการที่ส่ง 43 แฟ้มช้า ข้อมูลเดือน ${d.dataMonthLabel} (${scopeLabel})`],
            [`กำหนดส่งภายใน ${d.deadlineLabel} · ส่งช้า ${lateUnits.length} แห่ง`],
            [`เกณฑ์: HDC จังหวัดใช้เวลาประมวลผลหลังหน่วยส่ง จึงนับว่าตรงเวลาถ้า HDC พบข้อมูลภายใน ${d.judgeLabel ?? 'วันที่ 23'} — "ช้าอย่างน้อย" นับจากวันนั้น`],
            [], lateHeader, ...lateRows,
        ]);
        ws3['!cols'] = [{ wch: 7 }, { wch: 16 }, { wch: 15 }, { wch: 38 }, { wch: 10 }, { wch: 26 }, { wch: 18 }];
        ws3['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 4, c: 0 }, e: { r: 4 + lateRows.length, c: lateHeader.length - 1 } }) };
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws1, 'ยังไม่ส่ง');
    XLSX.utils.book_append_sheet(wb, ws2, 'สรุปรายอำเภอ');
    if (ws3) XLSX.utils.book_append_sheet(wb, ws3, 'ส่งช้า');

    const stamp = d.today.replaceAll('-', '');
    const safeScope = scopeLabel.replace(/[\\/:*?"<>|\s]+/g, '');
    XLSX.writeFile(wb, `ติดตาม43แฟ้ม_ข้อมูล${d.fiscalYear}-${d.dataMonthCode}_${safeScope}_${stamp}.xlsx`);
}
