'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import * as XLSX from 'xlsx';
import { affColorOf, AFF_GREEN, AFF_PURPLE } from '@/utils/affiliation';
import { shortHostypeName } from '@/utils/hospName';
import { cmpVersion, displayVersion, maxVersionOf, statusOf, type UsageStatus } from '@/lib/usageStatus';
import type { LatestRelease } from '@/lib/plkgapRelease';

interface UsageUnit {
    code: string;
    name: string;
    amp_code: string;
    amp_name: string | null;
    hostype?: string | null;
    hostype_name: string | null;
    tag: 'อปท.' | 'สังกัดอื่น' | null;
    // มุมมองผู้ดูแล/ผู้บริหาร (/api/usage/summary)
    lastActiveAt?: string | null;
    lastImportAt?: string | null;
    appVersion?: string | null;
    os?: string | null;
    pingCount?: number | null;
    // มุมมองสาธารณะ (/api/usage/public): สถานะคำนวณจากเซิร์ฟเวอร์ วันที่ไม่มีเวลา ไม่มีเลขเวอร์ชัน
    status?: UsageStatus;
    lastActiveDate?: string | null;
    lastImportDate?: string | null;
}

type ViewerRole = 'admin' | 'executive' | 'public';
const ROLE_LABEL: Record<Exclude<ViewerRole, 'public'>, string> = { admin: 'ผู้ดูแลระบบ', executive: 'ผู้บริหาร' };

type Status = UsageStatus;

const STATUS_META: Record<Status, { label: string; color: string; bg: string }> = {
    active: { label: 'ใช้งานวันนี้', color: '#2563EB', bg: '#EFF6FF' },
    idle: { label: 'ใช้งานภายใน 7 วัน', color: '#F59E0B', bg: '#FEF3C7' },
    inactive: { label: 'ไม่ได้ใช้ > 7 วัน', color: '#F87171', bg: '#FEF2F2' },
    never: { label: 'ไม่เคยเชื่อมต่อ', color: '#94A3B8', bg: '#F1F5F9' },
};

function relative(iso: string | null | undefined, now: number): string {
    if (!iso) return '-';
    const diff = now - Date.parse(iso);
    if (diff < 0 || diff < 60_000) return 'เมื่อสักครู่';
    const min = Math.floor(diff / 60_000);
    if (min < 60) return `${min} นาทีที่แล้ว`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} ชั่วโมงที่แล้ว`;
    const d = Math.floor(hr / 24);
    if (d < 30) return `${d} วันที่แล้ว`;
    if (d < 365) return `${Math.floor(d / 30)} เดือนที่แล้ว`;
    return `${Math.floor(d / 365)} ปีที่แล้ว`;
}

function fmtDate(iso: string | null | undefined): string {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** 'YYYY-MM-DD' (วันที่ตามเวลาไทย) -> '14 ธ.ค. 2569' */
function fmtDay(ymd: string): string {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** 'YYYY-MM-DD' -> 'วันนี้' / 'เมื่อวาน' / 'N วันที่แล้ว' (นับตามวันที่ไทย) */
function relativeDay(ymd: string, now: number): string {
    const today = new Date(now + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const d = Math.round((Date.parse(today) - Date.parse(ymd)) / (24 * 60 * 60 * 1000));
    if (d <= 0) return 'วันนี้';
    if (d === 1) return 'เมื่อวาน';
    if (d < 30) return `${d} วันที่แล้ว`;
    if (d < 365) return `${Math.floor(d / 30)} เดือนที่แล้ว`;
    return `${Math.floor(d / 365)} ปีที่แล้ว`;
}

export default function UsageDashboard() {
    const [units, setUnits] = useState<UsageUnit[]>([]);
    const [viewerRole, setViewerRole] = useState<ViewerRole | null>(null);
    const [latestRelease, setLatestRelease] = useState<LatestRelease | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [district, setDistrict] = useState('');
    const [hostype, setHostype] = useState('');
    // เลือกได้หลายสถานะ (ไม่เลือกเลย = แสดงทุกสถานะ) ค่าเริ่มต้นกรองเฉพาะ "ใช้งานวันนี้"
    const [statusFilter, setStatusFilter] = useState<Status[]>(['active']);
    const toggleStatus = (s: Status) =>
        setStatusFilter(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
    const [now] = useState(() => Date.now());
    // ฐานการคิด % บนการ์ด: หน่วยทั้งหมด หรือเฉพาะหน่วยที่เคยเชื่อมต่อแล้ว
    const [pctBase, setPctBase] = useState<'all' | 'used'>('all');

    useEffect(() => {
        // ผู้ดูแล/ผู้บริหารที่ล็อกอินแล้วได้ข้อมูลเต็ม คนอื่น (หรือ token หมดอายุ) ได้มุมมองสาธารณะ
        const load = async () => {
            const token = localStorage.getItem('authToken');
            if (token && localStorage.getItem('userRole')) {
                const res = await fetch('/api/usage/summary', { headers: { Authorization: `Bearer ${token}` } });
                if (res.ok) {
                    const body = await res.json();
                    setUnits(body.units);
                    setLatestRelease(body.latestRelease ?? null);
                    setViewerRole(body.viewerRole === 'admin' ? 'admin' : 'executive');
                    return;
                }
                if (res.status !== 401 && res.status !== 403) throw new Error('load failed');
            }
            const res = await fetch('/api/usage/public');
            if (!res.ok) throw new Error('load failed');
            const body = await res.json();
            setUnits(body.units);
            setLatestRelease(body.latestRelease ?? null);
            setViewerRole('public');
        };
        load()
            .catch(() => setError('โหลดข้อมูลไม่สำเร็จ'))
            .finally(() => setLoading(false));
    }, []);

    // เทียบกับเวอร์ชันที่ออกจริงบน GitHub ถ้าอ่านไม่ได้ใช้เวอร์ชันสูงสุดที่พบแทน
    const maxSeen = useMemo(() => maxVersionOf(units.map(u => u.appVersion)), [units]);
    const refVersion = latestRelease?.version ?? maxSeen;
    const refLabel = latestRelease ? 'เวอร์ชันล่าสุด' : 'เวอร์ชันล่าสุดที่พบ';
    const releaseDay = /^\d{4}-\d{2}-\d{2}$/.test(latestRelease?.releaseDate ?? '') ? latestRelease!.releaseDate : null;

    const rows = useMemo(() => units.map(u => ({ ...u, status: u.status ?? statusOf(u.lastActiveAt ?? null, now) })), [units, now]);

    // ตัวเลขบนการ์ดนับตามอำเภอ/สังกัดที่เลือก
    const inScope = useMemo(() => rows.filter(r =>
        (!district || r.amp_code === district) &&
        (!hostype || r.hostype_name === hostype)), [rows, district, hostype]);

    const counts = useMemo(() => {
        const c: Record<Status, number> = { active: 0, idle: 0, inactive: 0, never: 0 };
        inScope.forEach(r => { c[r.status]++; });
        return c;
    }, [inScope]);
    const usedCount = counts.active + counts.idle + counts.inactive;  // เคยเชื่อมต่อแล้ว
    const recentCount = counts.active + counts.idle;                   // ใช้ภายใน 7 วัน
    const pct = (n: number, d: number) => d ? `${(n * 100 / d).toFixed(1)}%` : '–';
    // "ไม่เคยเชื่อมต่อ" ไม่อยู่ในกลุ่มที่เคยใช้ จึงคิดจากหน่วยทั้งหมดเสมอ (โหมด used มีคำกำกับบนการ์ด)
    const cardPct = (s: Status) =>
        pctBase === 'all' ? pct(counts[s], inScope.length)
            : s === 'never' ? `${pct(counts[s], inScope.length)} ของทั้งหมด`
            : pct(counts[s], usedCount);

    const districts = useMemo(() => {
        const m = new Map<string, string>();
        units.forEach(u => m.set(u.amp_code, u.amp_name || u.amp_code));
        return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    }, [units]);

    // Affiliation options ordered สธ. (green) -> อปท. (purple) -> others, then by name.
    const hostypes = useMemo(() => {
        const rank = (hostype: string | null | undefined) => {
            const colour = affColorOf(hostype);
            return colour === AFF_GREEN ? 0 : colour === AFF_PURPLE ? 1 : 2;
        };
        const best = new Map<string, number>();
        for (const u of units) {
            if (!u.hostype_name) continue;
            const r = rank(u.hostype);
            best.set(u.hostype_name, Math.min(best.get(u.hostype_name) ?? 2, r));
        }
        return [...best.entries()]
            .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
            .map(([name]) => name);
    }, [units]);

    const shown = inScope.filter(r => statusFilter.length === 0 || statusFilter.includes(r.status));

    const outdated = (v: string | null | undefined) => !!v && !!refVersion && cmpVersion(v, refVersion) < 0;

    const isAdmin = viewerRole === 'admin';
    const isPublic = viewerRole === 'public';

    // ทุกบทบาทส่งออกได้ แต่ส่งออกเฉพาะข้อมูลที่บทบาทนั้นได้รับจาก API อยู่แล้ว
    const exportExcel = () => {
        const data = shown.map(r => ({
            'รหัสหน่วย': r.code,
            'หน่วยบริการ': r.name,
            'อำเภอ': r.amp_name || '',
            'สังกัด': r.hostype_name || '',
            'สถานะ': STATUS_META[r.status].label,
            ...(isPublic ? {
                'ใช้งานล่าสุด': r.lastActiveDate ? fmtDay(r.lastActiveDate) : '',
                'นำเข้าล่าสุด': r.lastImportDate ? fmtDay(r.lastImportDate) : '',
            } : {
                'ใช้งานล่าสุด': r.lastActiveAt ? fmtDate(r.lastActiveAt) : '',
                'นำเข้าล่าสุด': r.lastImportAt ? fmtDate(r.lastImportAt) : '',
            }),
            'เวอร์ชัน': displayVersion(r.appVersion),
            'สถานะเวอร์ชัน': !r.appVersion || !refVersion ? '' : outdated(r.appVersion) ? 'ไม่ล่าสุด' : 'ล่าสุด',
            ...(isAdmin ? {
                'ระบบปฏิบัติการ': r.os || '',
                'จำนวนครั้งที่ส่งสัญญาณ': r.pingCount ?? '',
            } : {}),
        }));
        const ws = XLSX.utils.json_to_sheet(data);
        ws['!cols'] = [{ wch: 10 }, { wch: 35 }, { wch: 18 }, { wch: 25 }, { wch: 22 }, { wch: 20 }, { wch: 20 }, { wch: 12 }, { wch: 14 }, ...(isAdmin ? [{ wch: 14 }, { wch: 20 }] : [])];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'PLK Gap');
        XLSX.writeFile(wb, `plkgap-usage-${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    // หัวตารางติดด้านบนกล่องตาราง (กล่องเลื่อนเองทั้งแนวตั้งและแนวนอน) จึงยังเห็นหัวข้อเมื่อเลื่อนดูหลายหน่วย
    const th: React.CSSProperties = { textAlign: 'left', padding: '12px 16px', color: '#64748B', fontWeight: 600, fontSize: '13px', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 1, background: '#F8FAFC', boxShadow: 'inset 0 -1px 0 #E2E8F0' };
    const td: React.CSSProperties = { padding: '12px 16px', color: '#1E293B', fontSize: '14px' };
    // ล็อกคอลัมน์สถานะ + หน่วยบริการไว้ทางซ้ายเมื่อเลื่อนตารางแนวนอน
    const STATUS_COL_W = 64;
    const lockStatus: React.CSSProperties = { position: 'sticky', left: 0, width: STATUS_COL_W, minWidth: STATUS_COL_W, maxWidth: STATUS_COL_W, boxSizing: 'border-box' };
    const lockName: React.CSSProperties = { position: 'sticky', left: STATUS_COL_W, maxWidth: '45vw', boxShadow: 'inset -1px 0 0 #E2E8F0' };
    const thLocked: React.CSSProperties = { zIndex: 3 };
    const tdLocked: React.CSSProperties = { zIndex: 1, background: '#fff' };
    const selectStyle: React.CSSProperties = { padding: '8px 12px', border: '1px solid #E2E8F0', borderRadius: '10px', background: '#fff', color: '#1E293B', fontSize: '14px' };

    return (
        <div className="main-content">
            <div className="dashboard-content">
                <div className="province-summary-card" style={{ marginBottom: '24px' }}>
                    <div className="province-summary-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
                        <h2 style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
                            <Image src="/plkgap_logo.png" alt="PLK Gap" width={32} height={32} style={{ objectFit: 'contain', borderRadius: '6px' }} />
                            การใช้งาน PLK Gap
                            {viewerRole && !isPublic && (
                                <span style={{ fontSize: '12px', fontWeight: 600, padding: '3px 12px', borderRadius: '20px', background: isAdmin ? '#EEF2FF' : '#F1F5F9', color: isAdmin ? '#6366F1' : '#64748B' }}>
                                    {ROLE_LABEL[viewerRole as Exclude<ViewerRole, 'public'>]}
                                </span>
                            )}
                        </h2>
                        <div className="dashboard-filters" style={{ flexWrap: 'wrap' }}>
                            {(statusFilter.length > 0 || district || hostype) && (
                                <button type="button" onClick={() => { setStatusFilter([]); setDistrict(''); setHostype(''); }}
                                    style={{ background: 'none', border: 'none', color: '#7C3AED', fontSize: '13px', cursor: 'pointer', padding: 0 }}>
                                    <i className="ph-bold ph-x"></i> ล้างตัวกรอง
                                </button>
                            )}
                            <select value={district} onChange={e => setDistrict(e.target.value)} style={selectStyle} aria-label="อำเภอ">
                                <option value="">ทุกอำเภอ</option>
                                {districts.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                            </select>
                            <select value={hostype} onChange={e => setHostype(e.target.value)} style={selectStyle} aria-label="สังกัด">
                                <option value="">ทุกสังกัด</option>
                                {hostypes.map(h => <option key={h} value={h}>{h}</option>)}
                            </select>
                            {viewerRole && <button type="button" onClick={exportExcel} disabled={loading || shown.length === 0} style={{ ...selectStyle, cursor: 'pointer', color: '#059669', borderColor: '#A7F3D0', fontWeight: 600 }}>
                                <i className="ph-bold ph-file-xls"></i> Export Excel
                            </button>}
                            {viewerRole && !isPublic && (
                                <Link href="/admin" style={{ color: '#64748B', fontSize: '14px', textDecoration: 'none' }}>
                                    <i className="ph-bold ph-arrow-left"></i> กลับหน้าผู้ดูแล
                                </Link>
                            )}
                        </div>
                    </div>

                    {loading ? (
                        <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8' }}>
                            <i className="ph-duotone ph-spinner-gap ph-spin" style={{ fontSize: '40px' }}></i>
                        </div>
                    ) : error ? (
                        <div style={{ textAlign: 'center', padding: '40px', color: '#F87171' }}>{error}</div>
                    ) : (<>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '8px', marginBottom: '10px', fontSize: '13px', color: '#64748B' }}>
                            <span>คิด % จาก:</span>
                            <div role="radiogroup" aria-label="ฐานการคิด %" style={{ display: 'inline-flex', border: '1px solid #E2E8F0', borderRadius: '10px', overflow: 'hidden' }}>
                                {([['all', 'หน่วยทั้งหมด'], ['used', 'เฉพาะที่เคยใช้']] as const).map(([v, label]) => (
                                    <button key={v} type="button" role="radio" aria-checked={pctBase === v} onClick={() => setPctBase(v)}
                                        style={{
                                            padding: '5px 12px', border: 'none', cursor: 'pointer', fontSize: '13px',
                                            background: pctBase === v ? '#2563EB' : '#fff', color: pctBase === v ? '#fff' : '#475569',
                                            fontWeight: pctBase === v ? 600 : 500
                                        }}>{label}</button>
                                ))}
                            </div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px' }}>
                            {(Object.keys(STATUS_META) as Status[]).map(s => {
                                const on = statusFilter.includes(s);
                                return (
                                    <button key={s} type="button" role="checkbox" aria-checked={on} onClick={() => toggleStatus(s)}
                                        style={{
                                            display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: '12px', rowGap: '6px',
                                            textAlign: 'left', cursor: 'pointer', padding: '10px 16px', borderRadius: '12px',
                                            background: STATUS_META[s].bg, border: on ? `2px solid ${STATUS_META[s].color}` : '2px solid transparent'
                                        }}>
                                        <i className={on ? 'ph-fill ph-check-square' : 'ph ph-square'} style={{ fontSize: '18px', color: on ? STATUS_META[s].color : '#94A3B8' }}></i>
                                        <span style={{ fontSize: '32px', fontWeight: 700, lineHeight: 1, color: STATUS_META[s].color }}>{counts[s]}</span>
                                        <span style={{ flex: '1 1 100px', fontSize: '13px', fontWeight: 500, color: '#475569', lineHeight: 1.3 }}>
                                            {STATUS_META[s].label}{' '}
                                            <span style={{ whiteSpace: 'nowrap', fontSize: '14px', fontWeight: 700, color: STATUS_META[s].color }}>
                                                ({cardPct(s)})
                                            </span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px', marginTop: '12px' }}>
                            {[
                                { icon: 'ph-plugs-connected', color: '#0D9488', bg: '#F0FDFA', title: 'ความครอบคลุม', note: 'หน่วยที่เคยเชื่อมต่อ ÷ หน่วยทั้งหมด', n: usedCount, d: inScope.length },
                                { icon: 'ph-arrows-clockwise', color: '#7C3AED', bg: '#F5F3FF', title: 'ยังใช้ต่อเนื่อง', note: 'ใช้ภายใน 7 วัน ÷ หน่วยที่เคยเชื่อมต่อ', n: recentCount, d: usedCount },
                            ].map(k => (
                                <div key={k.title} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 16px', borderRadius: '12px', background: k.bg }}>
                                    <i className={`ph-duotone ${k.icon}`} style={{ fontSize: '28px', color: k.color }}></i>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>{k.title}</div>
                                        <div style={{ fontSize: '12px', color: '#64748B' }}>{k.note}</div>
                                    </div>
                                    <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                        <div style={{ fontSize: '24px', fontWeight: 700, lineHeight: 1.1, color: k.color }}>{pct(k.n, k.d)}</div>
                                        <div style={{ fontSize: '12px', color: '#64748B' }}>{k.n}/{k.d} หน่วย</div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>)}

                    <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', fontSize: '12px', color: '#64748B' }}>
                        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                            <span>สังกัด:</span>
                            <span><span style={{ color: AFF_GREEN, fontWeight: 600 }}>●</span> สธ.</span>
                            <span><span style={{ color: AFF_PURPLE, fontWeight: 600 }}>●</span> อปท.</span>
                            <span><span style={{ color: '#1E293B' }}>●</span> สังกัดอื่น ๆ</span>
                        </div>
                        {!loading && !error && (
                            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
                                {refVersion && (
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#2563EB', fontWeight: 600 }}>
                                        <i className="ph-fill ph-seal-check" style={{ fontSize: '14px' }}></i>
                                        {refLabel} {displayVersion(refVersion)}{releaseDay ? ` (ออก ${fmtDay(releaseDay)})` : ''}
                                    </span>
                                )}
                                <span>แสดง {shown.length} จาก {rows.length} หน่วย</span>
                            </div>
                        )}
                    </div>
                </div>

                {!loading && !error && (
                    <>
                        <div style={{ background: '#fff', borderRadius: '12px', boxShadow: 'var(--shadow-card)', overflow: 'auto', maxHeight: 'calc(100dvh - 32px)' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                <thead>
                                    <tr style={{ background: '#F8FAFC' }}>
                                        <th style={{ ...th, ...lockStatus, ...thLocked, padding: '12px 14px' }}>สถานะ</th>
                                        <th style={{ ...th, ...lockName, ...thLocked, boxShadow: 'inset -1px 0 0 #E2E8F0, inset 0 -1px 0 #E2E8F0' }}>หน่วยบริการ</th>
                                        <th style={th}>อำเภอ / สังกัด</th>
                                        <th style={th}>ใช้งานล่าสุด</th>
                                        <th style={th}>นำเข้าล่าสุด</th>
                                        <th style={th}>เวอร์ชัน</th>
                                        {isAdmin && <th style={th}>ระบบปฏิบัติการ</th>}
                                        {isAdmin && <th style={th}>จำนวน ping</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {shown.map(r => (
                                        <tr key={r.code} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                            <td style={{ ...td, ...lockStatus, ...tdLocked, padding: '12px 16px' }}>
                                                <span title={STATUS_META[r.status].label} style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: STATUS_META[r.status].color }}></span>
                                            </td>
                                            <td style={{ ...td, ...lockName, ...tdLocked }}>
                                                <span style={{ color: affColorOf(r.hostype) ?? undefined, fontWeight: affColorOf(r.hostype) ? 600 : undefined }}>{r.name}</span>
                                                <div style={{ color: '#94A3B8', fontSize: '12px' }}>{r.code}</div>
                                            </td>
                                            <td style={td}>
                                                {r.amp_name || '-'}
                                                <div style={{ color: affColorOf(r.hostype) ?? '#94A3B8', fontSize: '12px' }} title={r.hostype_name || undefined}>{r.hostype_name ? shortHostypeName(r.hostype_name) : '-'}</div>
                                            </td>
                                            <td style={td}>
                                                {r.lastActiveAt ? <>{relative(r.lastActiveAt, now)}<div style={{ color: '#94A3B8', fontSize: '12px' }}>{fmtDate(r.lastActiveAt)}</div></>
                                                    : r.lastActiveDate ? <>{relativeDay(r.lastActiveDate, now)}<div style={{ color: '#94A3B8', fontSize: '12px' }}>{fmtDay(r.lastActiveDate)}</div></>
                                                    : <span style={{ color: '#94A3B8' }}>ไม่เคยเชื่อมต่อ</span>}
                                            </td>
                                            <td style={td}>
                                                {r.lastImportAt ? <>{relative(r.lastImportAt, now)}<div style={{ color: '#94A3B8', fontSize: '12px' }}>{fmtDate(r.lastImportAt)}</div></>
                                                    : r.lastImportDate ? <>{relativeDay(r.lastImportDate, now)}<div style={{ color: '#94A3B8', fontSize: '12px' }}>{fmtDay(r.lastImportDate)}</div></>
                                                    : '-'}
                                            </td>
                                            <td style={td}>
                                                {r.appVersion ? (
                                                    <span style={{ color: outdated(r.appVersion) ? '#D97706' : '#2563EB', fontWeight: 600 }}
                                                        title={outdated(r.appVersion) ? `เก่ากว่า${refLabel} (${displayVersion(refVersion)})` : refLabel}>
                                                        {displayVersion(r.appVersion)}
                                                    </span>
                                                ) : '-'}
                                            </td>
                                            {isAdmin && <td style={td}>{r.os || '-'}</td>}
                                            {isAdmin && <td style={td}>{r.pingCount ?? '-'}</td>}
                                        </tr>
                                    ))}
                                    {shown.length === 0 && (
                                        <tr><td colSpan={isAdmin ? 8 : 6} style={{ ...td, textAlign: 'center', color: '#94A3B8', padding: '40px' }}>ไม่พบข้อมูล</td></tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
