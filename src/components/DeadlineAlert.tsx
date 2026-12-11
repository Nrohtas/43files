'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { authenticatedFetch } from '@/utils/apiClient';
import { shortHospName } from '@/utils/hospName';
import type { DeadlinePhase } from '@/utils/deadline';
import { buildLineMessage, copyText, exportDeadlineExcel, groupByDistrict, missingTagText, lateText, type DeadlineStatus, type MissingUnit } from '@/utils/deadlineExport';

const THEME: Record<Exclude<DeadlinePhase, 'normal'> | 'complete', { bg: string; border: string; color: string; icon: string }> = {
    // ส่งครบทุกหน่วยแล้ว (ไม่ว่าจะอยู่ช่วงไหนของเดือน)
    complete: { bg: '#ECFDF5', border: '#10B981', color: '#047857', icon: 'ph-check-circle' },
    warning: { bg: '#FFFBEB', border: '#F59E0B', color: '#B45309', icon: 'ph-hourglass-medium' },
    due: { bg: '#FEF2F2', border: '#EF4444', color: '#B91C1C', icon: 'ph-alarm' },
    overdue: { bg: '#FEF2F2', border: '#DC2626', color: '#991B1B', icon: 'ph-warning-octagon' },
};

const LATE_COLOR = '#EA580C';

// การ์ดในรายการ — วางแบบคอลัมน์ (columns) ให้เฉลี่ยความสูงเท่า ๆ กัน ไม่เหลือการ์ดเดี่ยวบรรทัดล่าง
const CARD_STYLE: React.CSSProperties = {
    background: 'white', borderRadius: '10px', padding: '12px 14px',
    breakInside: 'avoid', display: 'inline-block', width: '100%',
    marginBottom: '12px', boxSizing: 'border-box',
};

/** สีชื่อหน่วยตามสังกัด — ชุดเดียวกับหน้า /hdc/report (สธ. เขียว / อปท. ม่วง / อื่น ๆ สีปกติ) */
const nameStyle = (u: MissingUnit): React.CSSProperties =>
    u.tag === 'อปท.' ? { color: '#7C3AED' }
        : u.tag === null ? { color: '#059669' }
            : {};

/** ป้ายสังกัดท้ายชื่อหน่วย (อปท. ม่วง / สังกัดอื่น เทา) */
function TagBadge({ unit }: { unit: MissingUnit }) {
    if (!unit.tag) return null;
    const local = unit.tag === 'อปท.';
    return (
        <span
            style={{
                marginLeft: '6px',
                padding: '1px 6px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 700,
                // พื้นเข้ม ตัวขาว ให้เด่นจากพื้นขาวของรายชื่อ — ม่วงเดียวกับชื่อหน่วย อปท. ในหน้า /hdc/report
                background: local ? '#7C3AED' : '#475569',
                color: '#FFFFFF',
            }}
        >
            {unit.tag}
        </span>
    );
}

const buttonStyle = (border: string, color: string): React.CSSProperties => ({
    border: `1px solid ${border}`,
    background: 'white',
    color,
    borderRadius: '12px',
    padding: '8px 14px',
    fontWeight: 700,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
});

/**
 * แถบเตือนกำหนดส่ง 43 แฟ้ม: แสดงตั้งแต่วันที่ 10 ของเดือน (ข้อมูลเดือนก่อนหน้า กำหนดส่งวันที่ 15)
 * district: amp_code ที่เลือกอยู่ (null/'all' = ทั้งจังหวัด)
 * hostype:  ชื่อสังกัดตามตัวกรองของหน้า (null = ทุกสังกัด)
 * ทดสอบวันที่อื่นได้ด้วย ?asof=YYYY-MM-DD ใน URL ของหน้า
 */
export default function DeadlineAlert({ district, hostype }: { district?: string | null; hostype?: string | null }) {
    const searchParams = useSearchParams();
    const asof = searchParams.get('asof');
    const [data, setData] = useState<DeadlineStatus | null>(null);
    const [expanded, setExpanded] = useState(false);
    const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);

    useEffect(() => {
        let cancelled = false;
        const params = new URLSearchParams({ district: district || 'all' });
        if (hostype) params.set('hostype', hostype);
        if (asof) params.set('date', asof);
        authenticatedFetch(`/api/deadline-status?${params}`)
            .then(res => (res.ok ? res.json() : null))
            .then(json => { if (!cancelled) setData(json); })
            .catch(() => { if (!cancelled) setData(null); });
        return () => { cancelled = true; };
    }, [district, hostype, asof]);

    if (!data || data.phase === 'normal' || data.total === 0) return null;

    const missingCount = data.missing.length;
    const complete = missingCount === 0;
    const theme = THEME[complete ? 'complete' : data.phase];
    const percent = Math.round((data.sent / data.total) * 100);

    let headline: string;
    if (data.phase === 'warning') headline = `ใกล้ครบกำหนดส่ง — เหลืออีก ${data.daysLeft} วัน`;
    else if (data.phase === 'due') headline = 'ครบกำหนดส่งวันนี้';
    else headline = `เลยกำหนดส่งมาแล้ว ${-data.daysLeft} วัน`;

    const byDistrict = groupByDistrict(data.missing);
    const scopeLabel = (district && district !== 'all'
        ? `อำเภอ${data.districts[0]?.amp_name || district}`
        : 'ทุกอำเภอ') + (hostype ? ` ${hostype}` : '');
    const tagText = missingTagText(data);
    const lateUnits = data.late ?? [];
    const lateCount = lateUnits.length;
    const showList = missingCount > 0 || lateCount > 0;
    // วันที่ 16-20: ข้อมูลที่ส่งทันวันที่ 15 อาจยังไม่ขึ้น HDC (รอประมวลผล)
    const awaitingProcessing = !complete && data.phase === 'overdue' && !!data.judgeDate && data.today <= data.judgeDate;
    const stale = !!data.stale;

    const handleCopy = async () => {
        const ok = await copyText(buildLineMessage(data, scopeLabel));
        setCopied(ok ? 'ok' : 'fail');
        setTimeout(() => setCopied(null), 2500);
    };

    return (
        <div
            role={complete ? 'status' : 'alert'}
            style={{
                background: theme.bg,
                border: `1px solid ${theme.border}`,
                borderLeft: `6px solid ${theme.border}`,
                borderRadius: '12px',
                padding: '16px 20px',
                marginBottom: '20px',
                color: theme.color,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <i className={`ph-fill ${theme.icon}`} style={{ fontSize: '32px' }}></i>
                <div style={{ flex: '1 1 320px' }}>
                    <div style={{ fontSize: '18px', fontWeight: 700 }}>
                        {complete
                            ? <>ข้อมูลเดือน {data.dataMonthLabel} ส่งครบทุกหน่วยแล้ว</>
                            : <>{headline}: ข้อมูลเดือน {data.dataMonthLabel} ต้องส่งภายใน {data.deadlineLabel}</>}
                    </div>
                    <div style={{ fontSize: '14px', marginTop: '4px', color: '#5A6A85' }}>
                        ส่งแล้ว <b style={{ color: '#059669' }}>{data.sent}</b> / {data.total} แห่ง ({percent}%)
                        {missingCount > 0 && <> · {awaitingProcessing ? 'ยังไม่พบข้อมูลใน HDC' : 'ยังไม่ส่ง'} <b style={{ color: theme.color }}>{missingCount}</b> แห่ง{tagText && ` (${tagText})`}</>}
                        {lateCount > 0 && (
                            <> · <i className="ph-bold ph-clock-clockwise" style={{ color: LATE_COLOR }}></i> ส่งช้า <b style={{ color: LATE_COLOR }}>{lateCount}</b> แห่ง</>
                        )}
                        {' · '}ข้อมูล MOPH Open Data{data.asOf && ` ณ ${data.asOf} น.`}
                    </div>
                    {awaitingProcessing && (
                        <div style={{ fontSize: '13px', marginTop: '6px', color: '#B45309' }}>
                            <i className="ph-fill ph-hourglass-medium" style={{ marginRight: '4px' }}></i>
                            อยู่ระหว่างรอ HDC ประมวลผล: หน่วยที่ HDC พบข้อมูลภายใน {data.judgeLabel} ยังนับว่าตรงเวลา
                        </div>
                    )}
                    {stale && (
                        <div style={{ fontSize: '13px', marginTop: '6px', color: '#B91C1C', fontWeight: 600 }}>
                            <i className="ph-fill ph-warning" style={{ marginRight: '4px' }}></i>
                            ข้อมูลไม่เป็นปัจจุบัน: sync ล่าสุด {data.syncedAt ? new Date(data.syncedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : 'ไม่เคย'} — ตัวเลขอาจต่ำกว่าความจริง
                        </div>
                    )}
                    <div style={{ height: '8px', background: '#E5E7EB', borderRadius: '4px', marginTop: '10px', overflow: 'hidden' }}>
                        <div style={{ width: `${percent}%`, height: '100%', background: '#10B981' }} />
                    </div>
                </div>
                {showList && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button onClick={() => setExpanded(!expanded)} style={buttonStyle(theme.border, theme.color)}>
                            <i className={`ph-bold ${expanded ? 'ph-caret-up' : 'ph-list-bullets'}`}></i>
                            {expanded ? 'ซ่อนรายชื่อ' : missingCount > 0 ? `ดูรายชื่อที่ยังไม่ส่ง (${missingCount})` : `ดูรายชื่อที่ส่งช้า (${lateCount})`}
                        </button>
                        <button
                            onClick={() => exportDeadlineExcel(data, scopeLabel)}
                            style={buttonStyle('#10B981', '#047857')}
                            title="ไฟล์ Excel รายชื่อที่ยังไม่ส่ง พร้อมช่องบันทึกการติดตาม และชีตสรุปรายอำเภอ"
                        >
                            <i className="ph-bold ph-microsoft-excel-logo"></i>
                            Export Excel
                        </button>
                        <button
                            onClick={handleCopy}
                            style={buttonStyle('#06C755', '#05A346')}
                            title="คัดลอกข้อความรายชื่อที่ยังไม่ส่ง เพื่อวางในกลุ่ม LINE"
                        >
                            <i className={`ph-bold ${copied === 'ok' ? 'ph-check' : 'ph-copy'}`}></i>
                            {copied === 'ok' ? 'Copied' : copied === 'fail' ? 'Copy failed' : 'Copy'}
                        </button>
                    </div>
                )}
            </div>

            {expanded && showList && (
                <div style={{ marginTop: '16px', columnWidth: '280px', columnGap: '12px' }}>
                    {lateCount > 0 && (
                        <div style={{ ...CARD_STYLE, border: `1px solid ${LATE_COLOR}` }}>
                            <div style={{ fontWeight: 700, color: LATE_COLOR, marginBottom: '6px' }}>
                                <i className="ph-bold ph-clock-clockwise" style={{ marginRight: '6px' }}></i>
                                ส่งแล้วแต่ช้า ({lateCount})
                            </div>
                            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '14px', color: '#5A6A85' }}>
                                {lateUnits.map(u => (
                                    <li key={u.code}>
                                        <span title={u.name} style={nameStyle(u)}>{u.code} {shortHospName(u.name)}</span>
                                        <TagBadge unit={u} />
                                        <span style={{ color: LATE_COLOR }}> — {lateText(u)}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {byDistrict.map(g => (
                        <div key={g.code} style={{ ...CARD_STYLE, border: '1px solid #F3F4F6' }}>
                            <div style={{ fontWeight: 700, color: '#2A3547', marginBottom: '6px' }}>
                                อำเภอ{g.name || g.code} <span style={{ color: theme.color }}>({g.units.length})</span>
                            </div>
                            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '14px', color: '#5A6A85' }}>
                                {g.units.map(u => (
                                    <li key={u.code}>
                                        <span title={u.name} style={nameStyle(u)}>{u.code} {shortHospName(u.name)}</span>
                                        <TagBadge unit={u} />
                                        {u.result > 0 && <span style={{ color: '#8D99AE' }}> (มีข้อมูล {u.result.toLocaleString()} ครั้ง ยังไม่ถึงเกณฑ์)</span>}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
