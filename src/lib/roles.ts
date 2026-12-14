import { NextResponse } from 'next/server';
import { verifyToken } from '@/lib/jwt';

/**
 * ค่า users.level ที่ถือเป็นแต่ละบทบาท — แก้ที่นี่ที่เดียว
 * หมายเหตุ: ค่าระดับผู้ดูแลจริงใน DB ยังไม่ได้ยืนยันจากโค้ด (ต้องตรวจสอบ)
 */
export const ADMIN_LEVELS: readonly string[] = ['administrator', 'admin'];
export const EXECUTIVE_LEVELS: readonly string[] = ['executive'];

export type Role = 'admin' | 'executive';

/** แปลงค่า role ใน JWT เป็นบทบาท; guest/ไม่รู้จัก/ไม่มี username -> null */
export function roleOf(claims: unknown): Role | null {
    const c = (claims ?? {}) as { username?: unknown; role?: unknown };
    if (typeof c.username !== 'string' || !c.username) return null; // guest token ไม่มี username
    if (typeof c.role !== 'string') return null;
    const level = c.role.trim().toLowerCase();
    if (ADMIN_LEVELS.includes(level)) return 'admin';
    if (EXECUTIVE_LEVELS.includes(level)) return 'executive';
    return null;
}

/** ตรวจ Bearer token และบทบาท: คืน {ok:true, role, username} หรือ NextResponse 401/403 */
export function requireRole(
    request: Request,
    allowed: readonly Role[]
): { ok: true; role: Role; username: string } | { ok: false; response: NextResponse } {
    const token = request.headers.get('Authorization')?.split(' ')[1];
    const decoded = token ? verifyToken(token) : null;
    if (!decoded) {
        return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
    }
    const role = roleOf(decoded);
    if (!role || !allowed.includes(role)) {
        return { ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
    return { ok: true, role, username: (decoded as { username: string }).username };
}
