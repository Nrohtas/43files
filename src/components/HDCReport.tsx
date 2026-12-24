'use client';

import React, { useState, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import Header from '@/components/Header';
import NavBar from '@/components/NavBar';
import CustomSelect from '@/components/CustomSelect';
import Footer from './Footer';
import DeadlineAlert from './DeadlineAlert';
import { JUDGE_DAY } from '@/utils/deadline';
import { authenticatedFetch } from '@/utils/apiClient';
import * as XLSX from 'xlsx';

// Types
interface District {
    code: string;
    name: string;
}

interface Unit {
    code: string;
    name: string;
    hostype?: string;
    hostype_name?: string | null;
    amp_code?: string;
    amp_name?: string;
    months: (string | null)[];
    /** วันที่ส่งรายเดือน (ตามลำดับ ต.ค.-ก.ย.) จาก hdc_send_log — null = ไม่มีบันทึก */
    timing?: ({ s: 'ontime' | 'late'; d: string; late: number } | null)[] | null;
}

/** "2026-12-17" -> "17 ธ.ค. 69" */
const thaiDate = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return `${d} ${months[m - 1]} ${String(y + 543).slice(-2)}`;
};

interface Hostype {
    code: string;
    name: string;
}

interface MissingUnit {
    code: string;
    name: string;
}

export default function HDCReport() {
    const searchParams = useSearchParams();
    const router = useRouter();

    // URL Params
    const paramYear = searchParams.get('year');
    const paramMonth = searchParams.get('month') || '11'; // Not heavily used for filtering list, but for consistency
    const paramDistrict = searchParams.get('district');
    const paramHostype = searchParams.get('hostype');

    // State
    const [years, setYears] = useState<string[]>([]);
    const [districts, setDistricts] = useState<District[]>([]);
    const [hostypes, setHostypes] = useState<Hostype[]>([]);

    // Selection State
    const [selectedYear, setSelectedYear] = useState<string>('');
    const [selectedDistrict, setSelectedDistrict] = useState<string | null>(null);
    const [selectedHostype, setSelectedHostype] = useState<string | null>(null);

    // Data State
    const [units, setUnits] = useState<Unit[]>([]);
    const [loading, setLoading] = useState(false);
    const [lastUpdate, setLastUpdate] = useState('-');

    // UI State
    const [missingExpanded, setMissingExpanded] = useState(false);
    const [yearDropdownOpen, setYearDropdownOpen] = useState(false);
    const [districtDropdownOpen, setDistrictDropdownOpen] = useState(false);
    const [hostypeDropdownOpen, setHostypeDropdownOpen] = useState(false);

    // Initial Load
    useEffect(() => {
        const init = async () => {
            // Calculate default year similar to legacy logic
            const today = new Date();
            const prevMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            const defaultFiscalYear = (prevMonthDate.getMonth() >= 9) ? prevMonthDate.getFullYear() + 544 : prevMonthDate.getFullYear() + 543;

            // 1. Load Years
            try {
                const res = await fetch('/api/years/report');
                if (res.ok) {
                    const data = await res.json();
                    setYears(data);
                }
            } catch (e) { console.error(e); }

            // 2. Load Districts
            try {
                const res = await fetch('/api/districts');
                if (res.ok) {
                    const data = await res.json();
                    setDistricts(data);
                }
            } catch (e) { console.error(e); }

            // 3. Load Hostypes
            try {
                const res = await fetch('/api/hostypes');
                if (res.ok) {
                    const data = await res.json();
                    setHostypes(data);
                }
            } catch (e) { console.error(e); }

            // 4. Last Update
            fetchLastUpdate();

            // Set initial selection from URL or Defaults
            setSelectedYear(paramYear || defaultFiscalYear.toString());
            setSelectedDistrict(paramDistrict);
            setSelectedHostype(paramHostype);
        };
        init();
    }, []);

    const fetchLastUpdate = async () => {
        try {
            const res = await authenticatedFetch(`/api/last-update?type=hdc&t=${Date.now()}`);
            if (res.ok) {
                const data = await res.json();
                if (data.lastUpdate) {
                    // Parse date
                    let dateStr = data.lastUpdate;
                    if (typeof dateStr === 'string' && dateStr.includes(' ') && !dateStr.includes('T')) {
                        dateStr = dateStr.replace(' ', 'T');
                    }
                    const d = new Date(dateStr);
                    if (!isNaN(d.getTime())) {
                        const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
                        setLastUpdate(`${d.getDate()} ${thaiMonths[d.getMonth()]} ${d.getFullYear() + 543} เวลา ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')} น.`);
                        return;
                    }
                }
            }
            setLastUpdate('-');
        } catch (e) {
            setLastUpdate('-');
        }
    };

    // React to params or state changes to fetch unit data
    useEffect(() => {
        if (selectedDistrict && selectedYear) {
            fetchUnits(selectedDistrict, selectedYear, selectedHostype);
        }
    }, [selectedDistrict, selectedYear, selectedHostype]);

    // Update URL when selection changes
    useEffect(() => {
        const params = new URLSearchParams();
        if (selectedYear) params.set('year', selectedYear);
        if (selectedDistrict) params.set('district', selectedDistrict);
        if (selectedHostype) params.set('hostype', selectedHostype);
        params.set('month', paramMonth); // preserve month param

        router.replace(`/hdc/report?${params.toString()}`);
    }, [selectedYear, selectedDistrict, selectedHostype]);

    const handleYearChange = (val: string) => setSelectedYear(val);
    const handleDistrictChange = (val: string | null) => setSelectedDistrict(val);
    const handleHostypeChange = (val: string | null) => setSelectedHostype(val);

    const handleExportExcel = () => {
        if (units.length === 0) {
            alert('ไม่มีข้อมูลสำหรับส่งออก');
            return;
        }

        const isAllDistricts = selectedDistrict === 'all';
        const prevYearSuffix = (parseInt(selectedYear) - 1).toString().slice(-2);
        const currYearSuffix = selectedYear.slice(-2);
        const monthHeaders = [
            `ต.ค. ${prevYearSuffix}`, `พ.ย. ${prevYearSuffix}`, `ธ.ค. ${prevYearSuffix}`,
            `ม.ค. ${currYearSuffix}`, `ก.พ. ${currYearSuffix}`, `มี.ค. ${currYearSuffix}`,
            `เม.ย. ${currYearSuffix}`, `พ.ค. ${currYearSuffix}`, `มิ.ย. ${currYearSuffix}`,
            `ก.ค. ${currYearSuffix}`, `ส.ค. ${currYearSuffix}`, `ก.ย. ${currYearSuffix}`
        ];
        const headerRow = isAllDistricts
            ? ['รหัส', 'หน่วยบริการ', 'สังกัด', 'อำเภอ', ...monthHeaders]
            : ['รหัส', 'หน่วยบริการ', 'สังกัด', ...monthHeaders];

        // Prepare Data Rows
        const dataRows = units.map(unit => {
            const affiliation = unit.hostype_name?.trim() || '-';
            const row: (string | number | null)[] = isAllDistricts
                ? [unit.code, unit.name, affiliation, unit.amp_name || '-']
                : [unit.code, unit.name, affiliation];
            // Flatten months array — ส่งช้าระบุจำนวนวันไว้ด้วย เพื่อใช้สรุปให้ผู้บริหาร
            unit.months.forEach((m, idx) => {
                const timing = unit.timing?.[idx];
                if (m?.toUpperCase() === 'Y' && timing?.s === 'late') {
                    row.push(`Y (ช้า ${timing.late} วัน: เข้า HDC ${thaiDate(timing.d)})`);
                } else {
                    row.push(m || '-'); // Use '-' for null values
                }
            });
            return row;
        });

        // Combine all to AOA
        const aoa = [headerRow, ...dataRows];

        // Create Worksheet
        const ws = XLSX.utils.aoa_to_sheet(aoa);

        // Set column widths
        ws['!cols'] = [
            { wch: 10 }, // รหัส
            { wch: 35 }, // หน่วยบริการ
            { wch: 25 }, // สังกัด
            ...(isAllDistricts ? [{ wch: 20 }] : []), // อำเภอ
            ...new Array(12).fill({ wch: 15 }) // Month columns
        ];

        // Create Workbook and Save
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "HDC Report");

        // Generate Filename
        const districtName = selectedDistrict === 'all'
            ? 'ทุกอำเภอ'
            : (districts.find(d => d.code === selectedDistrict)?.name || selectedDistrict);

        // Prepare current date and time formatted as YYYYMMDD_HHmm
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const timestamp = `${year}${month}${day}_${hours}${minutes}`;

        const filename = `HDC_Report_${districtName}_${selectedYear}_${timestamp}.xlsx`;

        XLSX.writeFile(wb, filename);
    };


    const fetchUnits = async (districtCode: string, year: string, hostype: string | null) => {
        setLoading(true);
        try {
            let url = `/api/hdc/${encodeURIComponent(districtCode)}?year=${year}`;
            if (hostype) {
                url += `&hostype=${encodeURIComponent(hostype)}`;
            }

            const res = await authenticatedFetch(url);
            if (res.ok) {
                const data = await res.json();
                setUnits(data);
            } else {
                setUnits([]);
            }
        } catch (e) {
            console.error(e);
            setUnits([]);
        } finally {
            setLoading(false);
        }
    };

    // Logic for counting stats (client-side only to avoid hydration mismatch)
    const [stats, setStats] = useState<{ total: number; submitted: number; missing: number; missingList: Unit[] }>({ total: 0, submitted: 0, missing: 0, missingList: [] });

    useEffect(() => {
        if (!units.length) {
            setStats({ total: 0, submitted: 0, missing: 0, missingList: [] });
            return;
        }

        const today = new Date();
        const realFiscalYear = (today.getMonth() >= 9) ? today.getFullYear() + 544 : today.getFullYear() + 543;
        const realFiscalMonthIndex = (today.getMonth() + 3) % 12; // 0=Oct, 11=Sep

        const selectedYearInt = parseInt(selectedYear);
        let cutoffIndex = 0;

        if (selectedYearInt < realFiscalYear) {
            cutoffIndex = 12;
        } else if (selectedYearInt > realFiscalYear) {
            cutoffIndex = 0;
        } else {
            // ปีปัจจุบัน - เช็คข้อมูลถึงเดือนก่อนหน้า (เดือนปัจจุบัน - 1)
            // เช่น ตอนนี้ มีนาคม (index 5) -> เช็คถึง กุมภาพันธ์ (index 4)
            cutoffIndex = realFiscalMonthIndex;
        }

        const completeUnits = units.filter(u => {
            for (let i = 0; i < cutoffIndex; i++) {
                if (u.months[i]?.toUpperCase() !== 'Y') return false;
            }
            return true;
        });

        const incompleteUnits = units.filter(u => !completeUnits.includes(u));

        setStats({
            total: units.length,
            submitted: completeUnits.length,
            missing: incompleteUnits.length,
            missingList: incompleteUnits
        });
    }, [units, selectedYear]);

    // Helpers
    const getDistrictName = (code: string | null) => {
        if (!code) return 'เลือกอำเภอ';
        if (code === 'all') return 'ทุกอำเภอ';
        const d = districts.find(d => d.code === code);
        return d ? `อำเภอ${d.name}` : 'เลือกอำเภอ';
    };

    const getHostypeName = (code: string | null) => {
        if (!code) return 'ทั้งหมด';
        const h = hostypes.find(h => h.name === code); // API uses name as code? Wait, report.ts used name as param
        // In report.ts: data-hostype-name="${hostype.name}" -> selectedHostypeCode = name
        // So yes, it seems to filter by name or code. Let's assume code is what we want if available, but legacy used name.
        // Let's stick to what we have in state.
        return code || 'ทั้งหมด';
    };

    return (
        <div className="hdc-content hdc-page">
            {/* Title & Filters */}
            {/* Title & Filters */}
            <div className="report-header-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '20px', marginBottom: '20px' }}>
                <h2 className="report-title" style={{ margin: 0, display: 'flex', alignItems: 'center' }}>
                    <Image
                        src="/moph_logo.png"
                        alt="MOPH Logo"
                        width={40}
                        height={40}
                        style={{ objectFit: 'contain', marginRight: '10px' }}
                    />
                    Dashboard การจัดส่งข้อมูล 43 แฟ้ม HDC รายเดือน
                </h2>

                <div className="report-filters" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: 'auto', gap: '20px' }}>
                    <div className="filter-group">
                        <a href="/hdcservice" className="dashboard-btn-report" style={{ height: '42px' }}>
                            <i className="ph-duotone ph-briefcase"></i>
                            แฟ้ม Service
                        </a>

                        {/* Year Selector */}
                        <CustomSelect
                            value={selectedYear}
                            options={years.map(y => ({ value: y, label: `ปีงบประมาณ ${y}` }))}
                            onChange={handleYearChange}
                            theme="green"
                        />

                        {/* District Selector */}
                        <CustomSelect
                            value={selectedDistrict || ''}
                            options={[
                                { value: '', label: 'เลือกอำเภอ' },
                                { value: 'all', label: 'ทุกอำเภอ' },
                                ...districts.map(d => ({ value: d.code, label: `อำเภอ${d.name}` }))
                            ]}
                            onChange={(val) => handleDistrictChange(val || null)}
                            theme="green"
                        />

                        {/* Hostype Selector */}
                        <CustomSelect
                            value={selectedHostype || ''}
                            options={[
                                { value: '', label: 'ทุกสังกัด' },
                                ...hostypes.map(h => ({ value: h.name, label: h.name }))
                            ]}
                            onChange={(val) => handleHostypeChange(val || null)}
                            theme="green"
                        />
                    </div>

                </div>
            </div>

            {/* Deadline warning (starts on the 10th, due on the 15th) */}
            <DeadlineAlert district={selectedDistrict} hostype={selectedHostype} />

            {/* Stats Cards */}
            <div className="stats-row">
                <div className="info-card report-card">
                    <div className="card-header">
                        <h4>
                            <i className="ph-fill ph-hospital" style={{ color: '#10B981', fontSize: '20px', verticalAlign: 'middle', marginRight: '8px' }}></i>
                            หน่วยบริการ (แห่ง)
                        </h4>
                    </div>
                    <div className="card-value">{stats.total}</div>
                </div>
                <div className="info-card report-card">
                    <div className="card-header">
                        <h4>
                            <i className="ph-fill ph-check-circle" style={{ color: '#10B981', fontSize: '20px', verticalAlign: 'middle', marginRight: '8px' }}></i>
                            ส่งครบทุกเดือน (แห่ง)
                        </h4>
                    </div>
                    <div className="card-value" style={{ color: '#10B981' }}>{stats.submitted}</div>
                </div>
                <div
                    className="info-card report-card"
                    id="missingCard"
                    style={{ cursor: 'pointer', transition: 'transform 0.2s, boxShadow 0.2s' }}
                    onClick={() => setMissingExpanded(!missingExpanded)}
                >
                    <div className="card-header">
                        <h4>
                            <i className="ph-fill ph-warning-circle" style={{ color: '#EF4444', fontSize: '20px', verticalAlign: 'middle', marginRight: '8px' }}></i>
                            ส่งไม่ครบทุกเดือน (แห่ง)
                            <i className="ph-bold ph-magnifying-glass" style={{ marginLeft: '8px', fontSize: '16px', color: '#EF4444' }}></i>
                        </h4>
                    </div>
                    <div className="card-value" style={{ color: '#EF4444' }}>{stats.missing}</div>
                </div>
            </div>

            {/* Missing Section */}
            <div className={`missing-section ${missingExpanded ? 'expanded' : ''}`}>
                <div className="missing-section-card" id="missingSectionCard">
                    <div className="missing-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3 style={{ margin: 0, padding: 0 }}>
                            <i className="ph-fill ph-warning-circle" style={{ fontSize: '20px', marginRight: '10px', color: '#EF4444' }}></i>
                            รายชื่อหน่วยบริการส่งไม่ครบทุกเดือน
                        </h3>
                        <button
                            onClick={() => setMissingExpanded(false)}
                            style={{
                                border: '1px solid #E2E8F0',
                                padding: '4px 10px',
                                borderRadius: '12px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                cursor: 'pointer',
                                transition: 'all 0.2s',
                                background: '#fff',
                                color: '#475569',
                                fontSize: '11px',
                                fontWeight: 600,
                                marginLeft: '10px',
                                boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                            }}
                            onMouseOver={(e) => {
                                e.currentTarget.style.borderColor = '#CBD5E1';
                                e.currentTarget.style.color = '#1E293B';
                                e.currentTarget.style.background = '#F8FAFC';
                                e.currentTarget.style.transform = 'scale(1.05)';
                            }}
                            onMouseOut={(e) => {
                                e.currentTarget.style.borderColor = '#E2E8F0';
                                e.currentTarget.style.color = '#475569';
                                e.currentTarget.style.background = '#fff';
                                e.currentTarget.style.transform = 'scale(1)';
                            }}
                        >
                            <i className="ph-bold ph-minus" style={{ fontSize: '12px' }}></i>
                            ซ่อน
                        </button>
                    </div>
                    <div className="missing-section-body">
                        {stats.missingList.length === 0 ? (
                            <div className="empty-state">
                                <i className="ph-fill ph-check-circle" style={{ color: '#10B981' }}></i>
                                <h4>ทุกหน่วยบริการส่งข้อมูลครบแล้ว</h4>
                                <p>ไม่มีหน่วยบริการที่รอประมวลผลในเดือนนี้ 🎉</p>
                            </div>
                        ) : (
                            stats.missingList.map(unit => {
                                const hostypeStr = unit.hostype ? String(unit.hostype).trim() : '';
                                const targetGreen = ['05', '07', '08', '11', '18', '5', '7', '8'];
                                const targetPurple = ['21'];

                                let nameStyle: React.CSSProperties = { fontWeight: 500 };
                                let codeStyle: React.CSSProperties = { fontWeight: 600, color: '#64748B' };

                                if (targetGreen.includes(hostypeStr)) {
                                    nameStyle = { fontWeight: 600, color: '#059669' };
                                    codeStyle = { fontWeight: 600, color: '#059669' };
                                } else if (targetPurple.includes(hostypeStr)) {
                                    nameStyle = { fontWeight: 600, color: '#7C3AED' };
                                    codeStyle = { fontWeight: 600, color: '#7C3AED' };
                                }

                                return (
                                    <div key={unit.code} className="missing-unit-item">
                                        <div className="missing-unit-icon" style={{ backgroundColor: '#EF4444' }}>
                                            <i className="ph-fill ph-warning-circle" style={{ color: 'white' }}></i>
                                        </div>
                                        <div className="missing-unit-info">
                                            <div className="missing-unit-code" style={codeStyle}>{unit.code}</div>
                                            <div className="missing-unit-name" title={unit.name} style={nameStyle}>
                                                {unit.name}
                                                {selectedDistrict === 'all' && unit.amp_name && (
                                                    <span style={{ fontSize: '11px', fontWeight: 500, color: '#94A3B8', marginLeft: '6px' }}>
                                                        ({unit.amp_name.startsWith('อำเภอ') ? unit.amp_name : `อ.${unit.amp_name}`})
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            </div>

            {/* Data Table */}
            <div className="table-card">
                <div className="table-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
                    <h3 style={{ margin: 0 }}>{getDistrictName(selectedDistrict)} {selectedHostype ? `(สังกัด: ${selectedHostype})` : ''}</h3>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '12px', color: '#64748b' }}>
                        <a href="https://hdc.moph.go.th/plk/public/standard-report-detail/92a705c26f22754d7462e9f742436b6f"
                            target="_blank" rel="noopener noreferrer"
                            style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#10B981', textDecoration: 'none', transition: 'all 0.2s', padding: '4px 8px', borderRadius: '4px' }}>
                            <i className="ph-bold ph-link-simple" style={{ fontSize: '14px' }}></i>
                            <span style={{ fontWeight: 500 }}>ที่มา: รายงาน HDC</span>
                            <i className="ph-bold ph-arrow-square-out" style={{ fontSize: '12px' }}></i>
                        </a>
                        {/* คำอธิบายไอคอน */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }} title={`ตัดสินจากวันที่ HDC ประมวลผลพบข้อมูล: ภายในวันที่ ${JUDGE_DAY} ของเดือนถัดไป = ตรงเวลา`}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <i className="ph-fill ph-check-circle" style={{ color: '#10B981', fontSize: '14px' }}></i>ส่งแล้ว
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <i className="ph-fill ph-clock-clockwise" style={{ color: '#EA580C', fontSize: '14px' }}></i>ส่งช้า
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <i className="ph-fill ph-x-circle" style={{ color: '#EF4444', fontSize: '14px' }}></i>ยังไม่ส่ง
                            </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#16A34A', fontWeight: 600 }}>
                                <i className="ph-fill ph-calendar-check" style={{ fontSize: '14px' }}></i>
                                <span>ประมวลผลวันที่รับบริการ (แฟ้ม Service)</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <i className="ph ph-clock" style={{ fontSize: '14px' }}></i>
                                <span>อัปเดต: <span id="lastUpdateTime">{lastUpdate}</span></span>
                            </div>
                        </div>
                        {/* Export Button */}
                        <button
                            onClick={handleExportExcel}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '8px 16px',
                                background: '#f0fdf4',
                                border: '1px solid #bbf7d0',
                                borderRadius: '10px',
                                color: '#166534',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                                boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                            }}
                            onMouseOver={(e) => {
                                e.currentTarget.style.background = '#dcfce7';
                                e.currentTarget.style.transform = 'translateY(-1px)';
                                e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0, 0, 0, 0.1)';
                            }}
                            onMouseOut={(e) => {
                                e.currentTarget.style.background = '#f0fdf4';
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.boxShadow = '0 1px 2px rgba(0,0,0,0.05)';
                            }}
                        >
                            <i className="ph-duotone ph-file-xls" style={{ fontSize: '18px' }}></i>
                            Export Excel
                        </button>
                    </div>
                </div>
                <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 180px)', border: '1px solid #e2e8f0', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}>
                    <table className="hdc-table">
                        <thead>
                            {(() => {
                                const prevYearSuffix = (parseInt(selectedYear) - 1).toString().slice(-2);
                                const currYearSuffix = selectedYear.slice(-2);
                                const headerStyle: React.CSSProperties = { position: 'sticky', top: 0, zIndex: 30, background: '#fff', textAlign: 'center', verticalAlign: 'middle', padding: '12px 8px', fontWeight: 700, color: '#334155' };

                                return (
                                    <tr>
                                        <th className="sticky-col-code" style={{ top: 0, zIndex: 50, background: '#fff', verticalAlign: 'middle' }}>รหัส</th>
                                        <th className="sticky-col-name" style={{ top: 0, zIndex: 50, background: '#fff', verticalAlign: 'middle' }}>หน่วยบริการ</th>
                                        <th className="text-center" style={headerStyle}>ต.ค. {prevYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>พ.ย. {prevYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>ธ.ค. {prevYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>ม.ค. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>ก.พ. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>มี.ค. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>เม.ย. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>พ.ค. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>มิ.ย. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>ก.ค. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>ส.ค. {currYearSuffix}</th>
                                        <th className="text-center" style={headerStyle}>ก.ย. {currYearSuffix}</th>
                                    </tr>
                                );
                            })()}
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan={14} style={{ textAlign: 'center', padding: '40px', color: '#94A3B8' }}>
                                        กำลังโหลดข้อมูล...
                                    </td>
                                </tr>
                            ) : units.length === 0 ? (
                                <tr>
                                    <td colSpan={14} style={{ textAlign: 'center', padding: '40px', color: '#94A3B8' }}>
                                        {selectedDistrict ? 'ไม่พบข้อมูลหน่วยบริการในอำเภอนี้' : 'กรุณาเลือกอำเภอเพื่อดูข้อมูล'}
                                    </td>
                                </tr>
                            ) : (() => {
                                // คำนวณ cutoffIndex สำหรับปีงบประมาณที่เลือก
                                const today = new Date();
                                // ปีงบประมาณปัจจุบัน (ต.ค. = เดือน 9 ใน JS, เริ่มปีงบใหม่)
                                const realFiscalYear = (today.getMonth() >= 9) ? today.getFullYear() + 544 : today.getFullYear() + 543;
                                // คำนวณ fiscal month index: 0=ต.ค., 1=พ.ย., ..., 11=ก.ย.
                                const realFiscalMonthIndex = (today.getMonth() + 3) % 12;

                                const selectedYearInt = parseInt(selectedYear);
                                let cutoffIndex = 0;

                                if (selectedYearInt < realFiscalYear) {
                                    // ปีที่ผ่านมา - ทุกเดือนผ่านแล้ว
                                    cutoffIndex = 12;
                                } else if (selectedYearInt > realFiscalYear) {
                                    // ปีอนาคต - ไม่มีเดือนไหนถึง
                                    cutoffIndex = 0;
                                } else {
                                    // ปีปัจจุบัน - cutoff ที่เดือนก่อนหน้า (เดือนปัจจุบัน - 1)
                                    // เช่น ตอนนี้ มีนาคม (index 5) -> cutoff = 5 -> index 0-4 (ต.ค.-ก.พ.) แสดงโชว์ข้อมูล, index 5 (มี.ค.) เป็นต้นไปแสดง -
                                    cutoffIndex = realFiscalMonthIndex;
                                }

                                return units.map(unit => {
                                    // Style logic from report.ts
                                    const hostypeStr = unit.hostype ? String(unit.hostype).trim() : '';
                                    const targetGreen = ['05', '07', '08', '11', '18', '5', '7', '8'];
                                    const targetPurple = ['21'];

                                    let cellStyle: React.CSSProperties = { fontWeight: 500 };
                                    let codeStyle: React.CSSProperties = { fontFamily: 'monospace', background: '#f0f2f5', padding: '2px 6px', borderRadius: '4px' };

                                    let stickyBg = '#fff';
                                    if (targetGreen.includes(hostypeStr)) {
                                        cellStyle = { fontWeight: 600, color: '#059669' };
                                        codeStyle = { ...codeStyle, color: '#059669', fontWeight: 600 };
                                        stickyBg = '#fff';
                                    } else if (targetPurple.includes(hostypeStr)) {
                                        cellStyle = { fontWeight: 600, color: '#7C3AED' };
                                        codeStyle = { ...codeStyle, color: '#7C3AED', fontWeight: 600 };
                                        stickyBg = '#fff';
                                    }

                                    return (
                                        <tr key={unit.code}>
                                            <td className="sticky-col-code" style={{ zIndex: 40, background: stickyBg }}><span style={codeStyle}>{unit.code}</span></td>
                                            <td className="sticky-col-name" style={{ ...cellStyle, zIndex: 40, background: stickyBg }}>
                                                <div className="name-cell-wrapper">
                                                    {unit.name}
                                                    {selectedDistrict === 'all' && unit.amp_name && (
                                                        <span style={{ fontSize: '11px', fontWeight: 500, color: '#64748B', background: '#F1F5F9', padding: '1px 6px', borderRadius: '4px', marginLeft: '6px' }}>
                                                            {unit.amp_name.startsWith('อำเภอ') ? unit.amp_name : `อ.${unit.amp_name}`}
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            {unit.months.map((status: string | null, idx: number) => {
                                                // ถ้าเดือนยังไม่ถึง (idx >= cutoffIndex) ให้แสดง "-"
                                                const isMonthNotYet = idx >= cutoffIndex;
                                                // วันที่ส่งที่บันทึกไว้ — ส่งช้าจะคงเป็นสีส้มตลอด แม้ภายหลังส่งครบแล้ว
                                                const timing = unit.timing?.[idx] ?? null;

                                                return (
                                                    <td key={idx} className="text-center">
                                                        {isMonthNotYet ? (
                                                            <div style={{ color: '#94A3B8', fontSize: '20px', textAlign: 'center' }}>-</div>
                                                        ) : !status ? (
                                                            <div style={{ color: '#94A3B8', fontSize: '20px', textAlign: 'center' }}>-</div>
                                                        ) : status.toUpperCase() === 'Y' && timing?.s === 'late' ? (
                                                            <div title={`ส่งช้า: เข้า HDC ${thaiDate(timing.d)} (ช้าอย่างน้อย ${timing.late} วัน)`}>
                                                                <div className="status-icon late">
                                                                    <i className="ph-fill ph-clock-clockwise"></i>
                                                                </div>
                                                                {/* จำนวนวันที่ช้าแสดงใต้ไอคอน ให้เห็นได้โดยไม่ต้องชี้เมาส์ (และติดไปในภาพที่ cap) */}
                                                                <div style={{ fontSize: '11px', fontWeight: 600, color: '#C2410C', marginTop: '2px', whiteSpace: 'nowrap', lineHeight: 1.2 }}>
                                                                    ช้า {timing.late} วัน
                                                                </div>
                                                            </div>
                                                        ) : status.toUpperCase() === 'Y' ? (
                                                            <div
                                                                className="status-icon success"
                                                                title={timing ? `ตรงเวลา: เข้า HDC ${thaiDate(timing.d)}` : 'ส่งแล้ว'}
                                                            >
                                                                <i className="ph-fill ph-check-circle"></i>
                                                            </div>
                                                        ) : (
                                                            <div className="status-icon error"><i className="ph-fill ph-x-circle"></i></div>
                                                        )}
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    );
                                });
                            })()}
                        </tbody>
                    </table>
                </div>
            </div>

            <Footer />
        </div>
    );
}
