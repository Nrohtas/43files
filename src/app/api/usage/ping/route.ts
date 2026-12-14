import { NextResponse } from 'next/server';
import {
    MAX_BODY_BYTES, validatePing, isRateLimited, markAccepted, hospitalExists, upsertUsage
} from '@/lib/plkgapUsage';

// Public ingest (ไม่มี auth) — รับเฉพาะข้อมูลสรุปการใช้งาน ไม่มีข้อมูลผู้ป่วย
export async function POST(request: Request) {
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_BODY_BYTES) return new NextResponse(null, { status: 400 });

    let text: string;
    try {
        text = await request.text();
    } catch {
        return new NextResponse(null, { status: 400 });
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return new NextResponse(null, { status: 400 });

    let body: unknown;
    try {
        body = JSON.parse(text);
    } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }
    const ping = validatePing(body);
    if (!ping) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });

    try {
        if (isRateLimited(ping.hospcode)) {
            return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': '60' } });
        }
        if (!(await hospitalExists(ping.hospcode))) {
            return NextResponse.json({ error: 'Unknown hospcode' }, { status: 404 });
        }
        await upsertUsage(ping);
        markAccepted(ping.hospcode);
        return new NextResponse(null, { status: 204 });
    } catch (error) {
        console.error('plkgap usage ping failed:', error instanceof Error ? error.message : 'unknown');
        return NextResponse.json({ error: 'Server error' }, { status: 500 });
    }
}
