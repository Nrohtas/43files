import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { RowDataPacket } from 'mysql2';

import { verifyToken } from '@/lib/jwt';
import { getCurrentFiscalYear } from '@/utils/fiscalYear';
import { getSendTiming } from '@/lib/sendTiming';

export async function GET(
    request: Request,
    { params }: { params: Promise<{ district: string }> }
) {
    // Authenticate (Guest or Admin)
    const authHeader = request.headers.get('Authorization');
    const token = authHeader?.split(' ')[1];
    const decoded = token ? verifyToken(token) : null;

    if (!decoded) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { district } = await params;
    const { searchParams } = new URL(request.url);
    const hostype = searchParams.get('hostype');
    const year = searchParams.get('year') || getCurrentFiscalYear();

    const isAll = district.toLowerCase() === 'all';

    // ใช้ b_year เป็นปีงบประมาณ และ status10-09 เป็นสถานะแต่ละเดือน
    let sql = `
        SELECT 
            ho.hospcode,
            ho.hospname,
            ho.hostype_new,
            ht.hostype_name,
            ho.amp_code,
            ho.amp_name,
            hdc.b_year as fiscal_year,
            hdc.status10 as month_10,
            hdc.status11 as month_11,
            hdc.status12 as month_12,
            hdc.status01 as month_13,
            hdc.status02 as month_14,
            hdc.status03 as month_15,
            hdc.status04 as month_16,
            hdc.status05 as month_17,
            hdc.status06 as month_18,
            hdc.status07 as month_19,
            hdc.status08 as month_20,
            hdc.status09 as month_21
        FROM hospital ho
        LEFT JOIN hdc ON ho.hospcode = hdc.hospcode 
            AND hdc.b_year = ?
        LEFT JOIN hostype ht ON ho.hostype_new = ht.hostype_new
    `;

    const sqlParams: any[] = [year];
    const conditions: string[] = [];

    if (!isAll) {
        conditions.push('ho.amp_code = ?');
        sqlParams.push(district);
    }

    if (hostype) {
        conditions.push('ht.hostype_name = ?');
        sqlParams.push(hostype);
    }

    if (conditions.length > 0) {
        sql += ` WHERE ${conditions.join(' AND ')}`;
    }

    sql += ' ORDER BY ho.amp_code ASC, ho.hospcode ASC';

    try {
        const [rows] = await pool.query<RowDataPacket[]>(sql, sqlParams);
        // วันที่ส่ง (ตรงเวลา/ช้า) รายเดือน — มีเฉพาะเดือนที่ระบบเริ่มบันทึกแล้ว
        const timingByHosp = await getSendTiming(String(year));

        const units = rows.map((row: any) => ({
            code: row.hospcode,
            name: row.hospname,
            hostype: row.hostype_new,
            hostype_name: row.hostype_name,
            amp_code: row.amp_code,
            amp_name: row.amp_name,
            months: [
                row.month_10, row.month_11, row.month_12,
                row.month_13, row.month_14, row.month_15,
                row.month_16, row.month_17, row.month_18,
                row.month_19, row.month_20, row.month_21
            ],
            timing: timingByHosp.get(String(row.hospcode)) ?? null,
        }));

        return NextResponse.json(units);
    } catch (error) {
        console.error('Error executing query:', error);
        return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }
}
