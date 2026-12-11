'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import CustomSelect from './CustomSelect';
import DeadlineAlert from './DeadlineAlert';

import { authenticatedFetch } from '@/utils/apiClient';

interface DistrictSummary {
    code: string;
    name: string;
    totalUnits: number;
    submitted: number;
    missing: number;
}

interface MissingUnit {
    code: string;
    name: string;
    hostype?: string;
}

interface DistrictMissingGroup {
    districtCode: string;
    districtName: string;
    units: MissingUnit[];
}

interface Month {
    value: string;
    name: string;
}

export default function HDCDashboard() {
    // State
    const [year, setYear] = useState('');
    const [month, setMonth] = useState('');
    const [years, setYears] = useState<string[]>([]);
    const [months, setMonths] = useState<Month[]>([]);

    // Data State
    const [summary, setSummary] = useState<DistrictSummary[]>([]);
    const [allMissingUnits, setAllMissingUnits] = useState<DistrictMissingGroup[]>([]);
    const [filteredMissingUnits, setFilteredMissingUnits] = useState<DistrictMissingGroup[]>([]);
    const [lastUpdate, setLastUpdate] = useState<string>('-');

    // UI State
    const [loading, setLoading] = useState(true);
    const [missingSectionExpanded, setMissingSectionExpanded] = useState(false);
    const [missingSectionTitle, setMissingSectionTitle] = useState('รายชื่อหน่วยบริการที่รอประมวลผล/ไม่ได้ส่ง HDC');

    // Init Logic
    useEffect(() => {
        const init = async () => {
            // Calculate default month (previous month) - use 2-digit format
            const today = new Date();
            const prevMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            const defaultMonth = (prevMonthDate.getMonth() + 1).toString().padStart(2, '0');
            // Calculate default fiscal year
            const defaultYear = (prevMonthDate.getMonth() >= 9)
                ? (prevMonthDate.getFullYear() + 544).toString()
                : (prevMonthDate.getFullYear() + 543).toString();

            setMonth(defaultMonth);
            setYear(defaultYear);

            await fetchYears();
            await fetchMonths();
            await fetchData(defaultYear, defaultMonth);
        };
        init();
    }, []);

    // Fetch data when year/month changes
    useEffect(() => {
        // Skip initial load as it's handled by init
        if (months.length > 0 && year && month) {
            fetchData(year, month);
        }
    }, [year, month]);

    const fetchYears = async () => {
        try {
            const res = await fetch('/api/years');
            if (res.ok) {
                const data = await res.json();
                setYears(data);
            }
        } catch (error) {
            console.error('Error fetching years:', error);
        }
    };

    const fetchMonths = async () => {
        try {
            const res = await fetch('/api/months');
            if (res.ok) {
                const data = await res.json();
                // Custom sort for fiscal year (Oct - Sep)
                // 10, 11, 12, 01, 02, ... 09
                const fiscalOrder = ['10', '11', '12', '01', '02', '03', '04', '05', '06', '07', '08', '09'];
                const sortedMonths = data.sort((a: Month, b: Month) => {
                    return fiscalOrder.indexOf(a.value) - fiscalOrder.indexOf(b.value);
                });
                setMonths(sortedMonths);
            }
        } catch (error) {
            console.error('Error fetching months:', error);
        }
    };

    const fetchData = async (selectedYear: string, selectedMonth: string) => {
        setLoading(true);
        // Collapse missing section on refresh
        setMissingSectionExpanded(false);
        setMissingSectionTitle('รายชื่อหน่วยบริการที่รอประมวลผล/ไม่ได้ส่ง HDC');

        try {
            // Fetch Summary
            const startSummary = Date.now();
            const resSummary = await authenticatedFetch(`/api/districts/summary?year=${selectedYear}&month=${selectedMonth}`);
            if (resSummary.ok) {
                const data = await resSummary.json();
                setSummary(data);
            }

            // Fetch Missing Units
            const resMissing = await authenticatedFetch(`/api/missing-units/all?year=${selectedYear}&month=${selectedMonth}`);
            if (resMissing.ok) {
                const data = await resMissing.json();
                setAllMissingUnits(data);
                setFilteredMissingUnits(data); // Default show all
            }

            // Fetch Last Update
            const resUpdate = await authenticatedFetch(`/api/last-update?type=hdc&t=${Date.now()}`);
            if (resUpdate.ok) {
                const data = await resUpdate.json();
                if (data.lastUpdate) {
                    formatLastUpdate(data.lastUpdate);
                } else {
                    setLastUpdate('-');
                }
            } else {
                setLastUpdate('-');
            }

        } catch (error) {
            console.error('Error fetching dashboard data:', error);
        } finally {
            setLoading(false);
        }
    };

    const formatLastUpdate = (dateStr: string) => {
        try {
            // Helper to parse date string robustly
            let cleanDateStr = dateStr;
            if (typeof cleanDateStr === 'string' && cleanDateStr.includes(' ') && !cleanDateStr.includes('T')) {
                cleanDateStr = cleanDateStr.replace(' ', 'T');
            }

            const date = new Date(cleanDateStr);
            if (isNaN(date.getTime())) {
                setLastUpdate('Err Date');
                return;
            }

            const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
            const d = date.getDate();
            const m = thaiMonths[date.getMonth()];
            const y = date.getFullYear() + 543;
            const time = `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')} น.`;

            setLastUpdate(`${d} ${m} ${y} เวลา ${time}`);
        } catch (e) {
            setLastUpdate('-');
        }
    };

    // Calculate province stats
    const totalUnits = summary.reduce((acc, curr) => acc + curr.totalUnits, 0);
    const totalSubmitted = summary.reduce((acc, curr) => acc + curr.submitted, 0);
    const totalMissing = summary.reduce((acc, curr) => acc + curr.missing, 0);

    // Handlers
    const handleYearChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setYear(e.target.value);
    };

    const handleMonthChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setMonth(e.target.value);
    };

    const toggleMissingSection = () => {
        setMissingSectionExpanded(!missingSectionExpanded);
    };

    const showMissingForDistrict = (districtCode: string, districtName: string) => {
        const districtData = allMissingUnits.filter(d => d.districtCode === districtCode);
        setFilteredMissingUnits(districtData);
        setMissingSectionTitle(`รายชื่อหน่วยบริการที่รอประมวลผล/ไม่ได้ส่ง HDC (${districtName})`);
        setMissingSectionExpanded(true);

        // Scroll to section
        const section = document.getElementById('provinceMissingSection');
        if (section) {
            section.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const resetMissingFilter = (e: React.MouseEvent) => {
        e.stopPropagation();
        setFilteredMissingUnits(allMissingUnits);
        setMissingSectionTitle('รายชื่อหน่วยบริการที่รอประมวลผล/ไม่ได้ส่ง HDC');
    };

    return (
        <div className="dashboard-content hdc-page">
            {/* Deadline warning ภาพรวมทั้งจังหวัด (แสดงตั้งแต่วันที่ 10) — Suspense เพราะอ่าน ?asof จาก URL */}
            <Suspense fallback={null}>
                <DeadlineAlert />
            </Suspense>

            <div className="province-summary-card">
                <div className="province-summary-header">
                    <h2>
                        <Image
                            src="/moph_logo.png"
                            alt="HDC Logo"
                            width={32}
                            height={32}
                            style={{ objectFit: 'contain', verticalAlign: 'middle', marginRight: '10px' }}
                        />
                        Dashboard การจัดส่งข้อมูล 43 แฟ้ม HDC
                    </h2>
                    <div className="dashboard-filters">
                        <Link href="/hdc/report" className="dashboard-btn-report">
                            <i className="ph-duotone ph-table"></i>
                            Dashboard รายเดือน
                        </Link>
                        <Link href="/hdcservice" className="dashboard-btn-report">
                            <i className="ph-duotone ph-briefcase"></i>
                            แฟ้ม Service
                        </Link>
                        <CustomSelect
                            value={year}
                            options={years.map(y => ({ value: y, label: `ปีงบประมาณ ${y}` }))}
                            onChange={(val) => setYear(val)}
                            theme="green"
                        />
                        <CustomSelect
                            value={month}
                            options={[
                                ...(months.length === 0 ? [{ value: '', label: 'ไม่มีข้อมูลเดือน' }] : []),
                                ...months.map(m => ({ value: m.value, label: m.name }))
                            ]}
                            onChange={(val) => setMonth(val)}
                            theme="green"
                        />
                    </div>
                </div>

                <div className="province-stats">
                    <div className="province-stat">
                        <div className="province-stat-label">
                            <i className="ph-fill ph-hospital" style={{ color: '#10B981', fontSize: '18px', marginRight: '6px', verticalAlign: 'text-bottom' }}></i>
                            หน่วยบริการทั้งหมด
                        </div>
                        <div className="province-stat-value" id="provinceTotalUnits">{totalUnits}</div>
                    </div>
                    <div className="province-stat">
                        <div className="province-stat-label">
                            <i className="ph-fill ph-check-circle" style={{ color: '#10B981', fontSize: '18px', marginRight: '6px', verticalAlign: 'text-bottom' }}></i>
                            ประมวลผลแล้ว
                        </div>
                        <div className="province-stat-value" id="provinceSubmitted">{totalSubmitted}</div>
                    </div>
                    <div
                        className="province-stat clickable"
                        id="provinceMissingCard"
                        onClick={toggleMissingSection}
                    >
                        <div className="province-stat-label">
                            <i className="ph-fill ph-warning-circle" style={{ color: '#EF4444', fontSize: '16px', marginRight: '6px' }}></i>
                            รอประมวลผล/ไม่ได้ส่ง
                            <i className="ph-bold ph-magnifying-glass"
                                style={{ color: '#EF4444', fontSize: '14px', marginLeft: '4px' }}></i>
                        </div>
                        <div className="province-stat-value" id="provinceMissing">{totalMissing}</div>
                    </div>
                </div>

                <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '16px', fontSize: '12px', color: '#64748b' }}>
                    <a href="https://hdc.moph.go.th/plk/public/standard-report-detail/92a705c26f22754d7462e9f742436b6f"
                        target="_blank" rel="noopener noreferrer"
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#10B981', textDecoration: 'none', transition: 'all 0.2s', padding: '4px 8px', borderRadius: '4px' }}>
                        <i className="ph-bold ph-link-simple" style={{ fontSize: '14px' }}></i>
                        <span style={{ fontWeight: 500 }}>ที่มา: รายงาน HDC</span>
                        <i className="ph-bold ph-arrow-square-out" style={{ fontSize: '12px' }}></i>
                    </a>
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
                </div>
            </div>

            {/* Expandable Missing Units Section */}
            <div className={`province-missing-section ${missingSectionExpanded ? 'expanded' : ''}`} id="provinceMissingSection">
                <div className="missing-section-card">
                    <div className="missing-section-header-province" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3>
                            <i className="ph-fill ph-warning-circle"></i>
                            {missingSectionTitle}
                            <span style={{
                                fontSize: '12px',
                                fontWeight: 600,
                                color: '#059669',
                                background: '#ECFDF5',
                                padding: '4px 12px',
                                borderRadius: '20px',
                                marginLeft: '12px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                verticalAlign: 'middle',
                                border: '1px solid #A7F3D0',
                                boxShadow: '0 1px 2px rgba(16, 185, 129, 0.1)'
                            }}>
                                <i className="ph-bold ph-calendar-check" style={{ fontSize: '14px' }}></i>
                                ปีงบ {year} | {months.find(m => m.value === month)?.name || '-'}
                            </span>
                            {filteredMissingUnits.length !== allMissingUnits.length && (
                                <button
                                    onClick={resetMissingFilter}
                                    style={{
                                        fontSize: '11px',
                                        marginLeft: '10px',
                                        padding: '4px 10px',
                                        borderRadius: '12px',
                                        border: '1px solid #E2E8F0',
                                        background: '#fff',
                                        color: '#475569',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        fontWeight: 600,
                                        transition: 'all 0.2s',
                                        boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                                    }}
                                    onMouseOver={(e) => {
                                        e.currentTarget.style.borderColor = '#CBD5E1';
                                        e.currentTarget.style.color = '#1E293B';
                                        e.currentTarget.style.background = '#F8FAFC';
                                    }}
                                    onMouseOut={(e) => {
                                        e.currentTarget.style.borderColor = '#E2E8F0';
                                        e.currentTarget.style.color = '#475569';
                                        e.currentTarget.style.background = '#fff';
                                    }}
                                >
                                    <i className="ph-bold ph-arrows-clockwise" style={{ fontSize: '12px' }}></i>
                                    แสดงทั้งหมด
                                </button>
                            )}
                        </h3>
                        <button
                            onClick={() => setMissingSectionExpanded(false)}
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
                    <div className="missing-section-body-province" id="provinceMissingSectionBody">
                        {filteredMissingUnits.length === 0 ? (
                            <div className="empty-missing-state">
                                <i className="ph-fill ph-check-circle"></i>
                                <h4>ทุกหน่วยบริการส่งข้อมูลครบแล้ว</h4>
                                <p>ไม่มีหน่วยบริการที่รอประมวลผลในเดือนนี้ 🎉</p>
                            </div>
                        ) : (
                            filteredMissingUnits.map(group => (
                                group.units.length > 0 && (
                                    <div key={group.districtCode} className="district-group">
                                        <div className="district-group-header">
                                            <i className="ph-fill ph-map-pin"></i>
                                            <h4>{group.districtName} <span className="district-group-count">{group.units.length}</span></h4>
                                        </div>
                                        <div className="district-units-list">
                                            {group.units.map(unit => {
                                                const hostypeStr = unit.hostype ? String(unit.hostype).trim() : '';
                                                const targetGreen = ['05', '07', '08', '11', '18', '5', '7', '8'];
                                                const targetPurple = ['21'];

                                                let nameStyle: React.CSSProperties = {};
                                                let codeStyle: React.CSSProperties = {};

                                                if (targetGreen.includes(hostypeStr)) {
                                                    nameStyle = { color: '#059669', fontWeight: 600 };
                                                    codeStyle = { color: '#059669' };
                                                } else if (targetPurple.includes(hostypeStr)) {
                                                    nameStyle = { color: '#7C3AED', fontWeight: 600 };
                                                    codeStyle = { color: '#7C3AED' };
                                                }

                                                return (
                                                    <div key={unit.code} className="missing-unit-item-small">
                                                        <span className="unit-code" style={codeStyle}>{unit.code}</span>
                                                        <span className="unit-name" style={nameStyle}>{unit.name}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )
                            ))
                        )}
                    </div>
                </div>
            </div>

            <div id="districtsContainer" className="districts-grid">
                {loading ? (
                    <div className="loading">
                        <p>กำลังโหลดข้อมูล...</p>
                    </div>
                ) : summary.length === 0 ? (
                    <div className="empty-state">
                        <i className="ph ph-folder-notch-open"></i>
                        <p>ไม่พบข้อมูลอำเภอ</p>
                    </div>
                ) : (
                    summary.map(district => (
                        <div
                            key={district.code}
                            className="district-card"
                        >
                            <div className="district-card-header">
                                <div>
                                    <div className="district-name">{district.name}</div>
                                    <div className="district-code">รหัสอำเภอ: {district.code}</div>
                                </div>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <div
                                        className="district-icon"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            window.location.href = `/hdc/report/?district=${district.code}&year=${year}&month=${month}`;
                                        }}
                                        title="ดูรายละเอียด Dashboard รายเดือน"
                                        style={{ width: 'auto', height: 'auto', padding: '6px 12px', borderRadius: '20px', display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer', transition: 'transform 0.2s', background: '#ECFDF5', color: '#10B981' }}
                                    >
                                        <span style={{ fontSize: '12px', fontWeight: 600 }}>รายเดือน</span>
                                        <i className="ph-duotone ph-table" style={{ fontSize: '14px' }}></i>
                                    </div>
                                    <div
                                        className="district-icon"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            window.location.href = `/hdcservice/?district=${district.code}&year=${year}`;
                                        }}
                                        title="ดูรายละเอียด แฟ้ม Service"
                                        style={{ width: 'auto', height: 'auto', padding: '6px 12px', borderRadius: '20px', display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer', transition: 'transform 0.2s', background: '#ECFDF5', color: '#10B981' }}
                                    >
                                        <span style={{ fontSize: '12px', fontWeight: 600 }}>Service</span>
                                        <i className="ph-duotone ph-briefcase" style={{ fontSize: '14px' }}></i>
                                    </div>
                                </div>
                            </div>

                            <div className="district-stats">
                                <div className="stat-item">
                                    <div className="stat-value total">{district.totalUnits}</div>
                                    <div className="stat-label">หน่วยบริการ</div>
                                </div>
                                <div className="stat-item" style={{ backgroundColor: '#F0FDF4' }}>
                                    <div className="stat-value submitted" style={{ color: '#16A34A' }}>{district.submitted}</div>
                                    <div className="stat-label">ประมวลผลแล้ว</div>
                                </div>
                                <div
                                    className="stat-item"
                                    style={{ background: '#FEF2F2', cursor: district.missing > 0 ? 'pointer' : 'default', transition: 'transform 0.2s', position: 'relative' }}
                                    onClick={() => {
                                        if (district.missing > 0) {
                                            showMissingForDistrict(district.code, district.name);
                                        }
                                    }}
                                    onMouseOver={(e) => { if (district.missing > 0) e.currentTarget.style.transform = 'scale(1.05)'; }}
                                    onMouseOut={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
                                >
                                    {district.missing > 0 && (
                                        <i className="ph-bold ph-magnifying-glass" style={{ position: 'absolute', top: '8px', right: '8px', fontSize: '14px', color: '#DC2626' }}></i>
                                    )}
                                    <div className="stat-value missing" style={{ color: '#DC2626' }}>{district.missing}</div>
                                    <div className="stat-label">รอประมวลผล/ไม่ได้ส่ง</div>
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
