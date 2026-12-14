import { pool } from '@/lib/db';
import { ResultSetHeader, RowDataPacket } from 'mysql2';

export const MAX_BODY_BYTES = 2048;
export const RATE_LIMIT_MS = 60_000;

export interface PingData {
    hospcode: string;
    appVersion: string;
    lastActiveAt: Date;
    lastImportAt: Date | null;
    os: string;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const MIN_DATE_MS = Date.UTC(2020, 0, 1);
const DAY_MS = 24 * 60 * 60 * 1000;

function parseIso(v: unknown, nowMs: number, allowFuture: boolean): Date | null {
    if (typeof v !== 'string' || v.length > 40 || !ISO_RE.test(v)) return null;
    const ms = Date.parse(v);
    if (Number.isNaN(ms) || ms < MIN_DATE_MS) return null;
    if (ms > nowMs + (allowFuture ? DAY_MS : DAY_MS)) return null;
    return new Date(ms);
}

/** ตรวจ payload ของ ping แบบเข้มงวด; คีย์เกินจะถูกทิ้ง ไม่เก็บ */
export function validatePing(body: unknown, nowMs: number = Date.now()): PingData | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const b = body as Record<string, unknown>;
    if (typeof b.hospcode !== 'string' || !/^\d{5}$/.test(b.hospcode)) return null;
    if (typeof b.appVersion !== 'string' || b.appVersion.length < 1 || b.appVersion.length > 32
        || !/^[0-9A-Za-z.\-+]+$/.test(b.appVersion)) return null;
    if (typeof b.os !== 'string' || b.os.length < 1 || b.os.length > 16 || !/^[0-9A-Za-z.\-+_ ]+$/.test(b.os)) return null;
    const lastActiveAt = parseIso(b.lastActiveAt, nowMs, true);
    if (!lastActiveAt) return null;
    let lastImportAt: Date | null = null;
    if (b.lastImportAt !== null && b.lastImportAt !== undefined) {
        lastImportAt = parseIso(b.lastImportAt, nowMs, true);
        if (!lastImportAt) return null;
    }
    return { hospcode: b.hospcode, appVersion: b.appVersion, lastActiveAt, lastImportAt, os: b.os };
}

/** Date -> 'YYYY-MM-DD HH:mm:ss' (UTC) */
export function toSqlUtc(d: Date): string {
    return d.toISOString().slice(0, 19).replace('T', ' ');
}

const g = globalThis as unknown as {
    __plkgapUsageReady?: Promise<void> | null;
    __plkgapUsageLast?: Map<string, number>;
};

export function ensureUsageTable(): Promise<void> {
    if (!g.__plkgapUsageReady) {
        g.__plkgapUsageReady = pool.query(`
            CREATE TABLE IF NOT EXISTS plkgap_usage (
                hospcode VARCHAR(5) NOT NULL PRIMARY KEY,
                last_active_at DATETIME NOT NULL COMMENT 'เวลาใช้งานล่าสุด (UTC)',
                last_import_at DATETIME NULL COMMENT 'เวลานำเข้าข้อมูลล่าสุด (UTC)',
                app_version VARCHAR(32) NOT NULL,
                os VARCHAR(16) NOT NULL,
                first_seen_at DATETIME NOT NULL COMMENT 'ping ครั้งแรก (UTC)',
                ping_count INT NOT NULL DEFAULT 1,
                updated_at DATETIME NOT NULL COMMENT 'ping ล่าสุดที่รับ (UTC)'
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='การใช้งานแอป PlkGap รายหน่วยบริการ (ไม่มีข้อมูลผู้ป่วย)'
        `).then(() => undefined).catch(err => {
            g.__plkgapUsageReady = null;
            throw err;
        });
    }
    return g.__plkgapUsageReady;
}

function lastMap() {
    if (!g.__plkgapUsageLast) g.__plkgapUsageLast = new Map();
    return g.__plkgapUsageLast;
}

export function isRateLimited(hospcode: string, nowMs: number = Date.now()): boolean {
    const last = lastMap().get(hospcode);
    return last !== undefined && nowMs - last < RATE_LIMIT_MS;
}

export function markAccepted(hospcode: string, nowMs: number = Date.now()) {
    lastMap().set(hospcode, nowMs);
}

export async function hospitalExists(hospcode: string): Promise<boolean> {
    const [rows] = await pool.query<RowDataPacket[]>('SELECT 1 FROM hospital WHERE hospcode = ? LIMIT 1', [hospcode]);
    return rows.length > 0;
}

export async function upsertUsage(p: PingData, now: Date = new Date()): Promise<void> {
    await ensureUsageTable();
    const nowSql = toSqlUtc(now);
    await pool.query<ResultSetHeader>(
        `INSERT INTO plkgap_usage
            (hospcode, last_active_at, last_import_at, app_version, os, first_seen_at, ping_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE
            last_active_at = GREATEST(last_active_at, VALUES(last_active_at)),
            last_import_at = CASE
                WHEN VALUES(last_import_at) IS NULL THEN last_import_at
                WHEN last_import_at IS NULL THEN VALUES(last_import_at)
                ELSE GREATEST(last_import_at, VALUES(last_import_at)) END,
            app_version = VALUES(app_version),
            os = VALUES(os),
            ping_count = ping_count + 1,
            updated_at = VALUES(updated_at)`,
        [p.hospcode, toSqlUtc(p.lastActiveAt), p.lastImportAt ? toSqlUtc(p.lastImportAt) : null,
         p.appVersion, p.os, nowSql, nowSql]
    );
}
