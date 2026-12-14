import { NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2';
import { pool } from '@/lib/db';
import { ensureUsageTable } from '@/lib/plkgapUsage';
import { affTagOf } from '@/utils/affiliation';
import { bangkokDate, cmpVersion, maxVersionOf, statusOf } from '@/lib/usageStatus';

// สถานะการใช้งาน PlkGap แบบสาธารณะ (ไม่ต้องล็อกอิน)
// ส่งเฉพาะฟิลด์ที่ระบุไว้ข้างล่างเท่านั้น: ไม่มีเวลาละเอียด, เลขเวอร์ชัน, os, จำนวน ping, วันที่เริ่มใช้
// ข้อมูลเต็มอยู่ที่ /api/usage/summary (เฉพาะ admin/executive)

export const dynamic = 'force-dynamic';

const CACHE_MS = 60_000;
let cache: { at: number; body: unknown } | null = null;

export async function GET() {
    const now = Date.now();
    if (cache && now - cache.at < CACHE_MS) {
        return NextResponse.json(cache.body, { headers: { 'Cache-Control': 'public, max-age=60' } });
    }

    const iso = (c: string) => `DATE_FORMAT(u.${c}, '%Y-%m-%dT%H:%i:%sZ')`;
    const sql = `
        SELECT
            ho.hospcode, ho.hospname, ho.amp_code, a.amp_name,
            ho.hostype_new, ht.hostype_name,
            ${iso('last_active_at')} AS last_active_at,
            ${iso('last_import_at')} AS last_import_at,
            u.app_version
        FROM hospital ho
        LEFT JOIN ampur a ON ho.amp_code = a.amp_code
        LEFT JOIN hostype ht ON ho.hostype_new = ht.hostype_new
        LEFT JOIN plkgap_usage u ON u.hospcode = ho.hospcode
        ORDER BY (u.last_active_at IS NULL), u.last_active_at DESC, ho.hospcode ASC
    `;

    try {
        await ensureUsageTable();
        const [rows] = await pool.query<RowDataPacket[]>(sql);
        const maxVersion = maxVersionOf(rows.map(r => r.app_version));
        const units = rows.map((r) => ({
            code: r.hospcode,
            name: r.hospname,
            amp_code: r.amp_code,
            amp_name: r.amp_name,
            hostype: r.hostype_new,
            hostype_name: r.hostype_name,
            tag: affTagOf(r.hostype_name),
            status: statusOf(r.last_active_at, now),
            lastActiveDate: bangkokDate(r.last_active_at),
            lastImportDate: bangkokDate(r.last_import_at),
            versionStatus: r.app_version && maxVersion
                ? (cmpVersion(r.app_version, maxVersion) < 0 ? 'outdated' : 'latest')
                : null,
        }));
        const body = { viewerRole: 'public', units };
        cache = { at: now, body };
        return NextResponse.json(body, { headers: { 'Cache-Control': 'public, max-age=60' } });
    } catch (error) {
        console.error('Error executing query:', error);
        return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }
}
