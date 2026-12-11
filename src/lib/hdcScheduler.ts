import { bangkokToday } from '@/utils/deadline';
import { syncHdcFromOpenData } from '@/lib/hdcSync';

/**
 * ตั้งเวลา sync ข้อมูล HDC จาก Open Data อัตโนมัติ (แทน scheduler.py ของ py-get-hdc)
 *
 * เปิดใช้ด้วย env:  HDC_SYNC_ENABLED=true
 * กำหนดเวลา (เวลาไทย): HDC_SYNC_TIMES=09:09,16:16   (ค่าเริ่มต้น)
 *
 * เปิดเฉพาะเครื่อง server ที่รันจริง "เครื่องเดียว / process เดียว"
 * ถ้ารันหลาย instance (เช่น PM2 cluster) ให้เปิดแค่ตัวเดียว ไม่งั้นจะ sync ซ้ำ
 */

const g = globalThis as unknown as { __hdcSchedulerStarted?: boolean };

function parseTimes(raw: string | undefined): string[] {
    return (raw || '09:09,16:16')
        .split(',')
        .map(s => s.trim())
        .filter(s => /^\d{1,2}:\d{2}$/.test(s))
        .map(s => s.padStart(5, '0'));
}

function bangkokHHMM(now = new Date()): string {
    const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    return `${String(bkk.getUTCHours()).padStart(2, '0')}:${String(bkk.getUTCMinutes()).padStart(2, '0')}`;
}

export function startHdcScheduler() {
    if (process.env.HDC_SYNC_ENABLED !== 'true') {
        console.log('[hdc-sync] scheduler ปิดอยู่ (ตั้ง HDC_SYNC_ENABLED=true เพื่อเปิด)');
        return;
    }
    if (g.__hdcSchedulerStarted) return;
    g.__hdcSchedulerStarted = true;

    const times = parseTimes(process.env.HDC_SYNC_TIMES);
    console.log(`[hdc-sync] scheduler เริ่มทำงาน: sync ทุกวันเวลา ${times.join(', ')} น. (เวลาไทย)`);

    let lastSlot = '';
    setInterval(() => {
        const hhmm = bangkokHHMM();
        if (!times.includes(hhmm)) return;
        const t = bangkokToday();
        const slot = `${t.y}-${t.m}-${t.d} ${hhmm}`;
        if (slot === lastSlot) return; // รันครั้งเดียวต่อรอบเวลา
        lastSlot = slot;
        syncHdcFromOpenData(`schedule ${hhmm}`).catch(err => console.error('[hdc-sync] error:', err));
    }, 20 * 1000);
}
