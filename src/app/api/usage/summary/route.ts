import { NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2';
import { pool } from '@/lib/db';
import { verifyToken } from '@/lib/jwt';
import { ensureUsageTable } from '@/lib/plkgapUsage';
import { affTagOf } from '@/utils/affiliation';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
    const authHeader = request.headers.get('Authorization');
    const token = authHeader?.split(' ')[1];
    const decoded = token ? verifyToken(token) : null;
    if (!decoded) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Admin only: login tokens carry `username`; guest tokens (/api/auth/token) do not and have role 'guest'
    const claims = decoded as { username?: unknown; role?: unknown };
    if (typeof claims.username !== 'string' || !claims.username || claims.role === 'guest') {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const iso = (c: string) => `DATE_FORMAT(u.${c}, '%Y-%m-%dT%H:%i:%sZ')`;
    const sql = `
        SELECT
            ho.hospcode, ho.hospname, ho.amp_code, a.amp_name,
            ho.hostype_new, ht.hostype_name,
            ${iso('last_active_at')} AS last_active_at,
            ${iso('last_import_at')} AS last_import_at,
            ${iso('first_seen_at')} AS first_seen_at,
            u.app_version, u.os, u.ping_count
        FROM hospital ho
        LEFT JOIN ampur a ON ho.amp_code = a.amp_code
        LEFT JOIN hostype ht ON ho.hostype_new = ht.hostype_new
        LEFT JOIN plkgap_usage u ON u.hospcode = ho.hospcode
        ORDER BY (u.last_active_at IS NULL), u.last_active_at DESC, ho.hospcode ASC
    `;

    try {
        await ensureUsageTable();
        const [rows] = await pool.query<RowDataPacket[]>(sql);
        return NextResponse.json(rows.map((r) => ({
            code: r.hospcode,
            name: r.hospname,
            amp_code: r.amp_code,
            amp_name: r.amp_name,
            hostype: r.hostype_new,
            hostype_name: r.hostype_name,
            tag: affTagOf(r.hostype_name),
            lastActiveAt: r.last_active_at,
            lastImportAt: r.last_import_at,
            firstSeenAt: r.first_seen_at,
            appVersion: r.app_version,
            os: r.os,
            pingCount: r.ping_count
        })));
    } catch (error) {
        console.error('Error executing query:', error);
        return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }
}
