import { NextResponse } from 'next/server';
import { verifyToken } from '@/lib/jwt';
import { isSyncRunning, syncHdcFromOpenData } from '@/lib/hdcSync';

/**
 * POST /api/sync/hdc  — sync ข้อมูล HDC จาก MOPH Open Data ทันที (เฉพาะแอดมิน)
 * body (ไม่บังคับ): { "years": ["2570"] }  ไม่ระบุ = ปีงบปัจจุบัน + ปีก่อนหน้า
 */
export const maxDuration = 300;

export async function POST(request: Request) {
    const token = request.headers.get('Authorization')?.split(' ')[1];
    const decoded = token ? verifyToken(token) : null;
    if (!decoded || typeof decoded !== 'object' || !('username' in decoded)) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const username = String((decoded as { username?: string }).username || 'admin');

    let years: string[] | undefined;
    try {
        const body = await request.json();
        if (Array.isArray(body?.years)) {
            years = body.years.map(String).filter((y: string) => /^25\d{2}$/.test(y));
            if (!years?.length) years = undefined;
        }
    } catch { /* ไม่มี body = ใช้ค่าเริ่มต้น */ }

    const alreadyRunning = isSyncRunning();
    try {
        const result = await syncHdcFromOpenData(`manual by ${username}`, years);
        const success = result.years.every(y => y.ok);
        return NextResponse.json({ success, alreadyRunning, ...result }, { status: success ? 200 : 502 });
    } catch (error) {
        console.error('[hdc-sync] manual sync error:', error);
        return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Sync failed' }, { status: 500 });
    }
}
