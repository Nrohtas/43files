/**
 * Next.js เรียก register() ครั้งเดียวตอนเซิร์ฟเวอร์เริ่มทำงาน
 * ใช้เริ่มตัวตั้งเวลา sync ข้อมูล HDC จาก Open Data (ดู src/lib/hdcScheduler.ts)
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return;
    const { startHdcScheduler } = await import('@/lib/hdcScheduler');
    startHdcScheduler();
}
