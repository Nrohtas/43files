# การติดตามการใช้งาน PLK Gap

หน้า `/plkgap/usage` (เมนู PLK Gap; `/admin/usage` เดิม redirect มาที่นี่) แสดงว่าแต่ละหน่วยบริการเปิดใช้โปรแกรม PLK Gap (เดสก์ท็อป) ครั้งล่าสุดเมื่อใด

## ข้อมูลที่รับ

รับเฉพาะข้อมูลสรุปการใช้งาน **ไม่รับและไม่เก็บข้อมูลผู้ป่วยใดๆ**

`POST /api/usage/ping` (ไม่ต้องมี Authorization — public ingest)

```json
{
  "hospcode": "07478",
  "appVersion": "2026.1211.0",
  "lastActiveAt": "2026-12-14T03:00:00.000Z",
  "lastImportAt": "2026-12-13T08:30:00.000Z",
  "os": "win32"
}
```

- `hospcode` เลข 5 หลัก และต้องมีในตาราง `hospital`
- `appVersion` ยาวไม่เกิน 32 ตัวอักษร (`0-9 A-Z a-z . - +`)
- `os` ยาวไม่เกิน 16 ตัวอักษร
- `lastActiveAt` / `lastImportAt` เป็น ISO 8601 มีเขตเวลา (`lastImportAt` เป็น `null` ได้); `lastActiveAt` ต้องไม่เกินอนาคต 1 วัน
- ขนาด body ไม่เกิน 2 KB; คีย์อื่นที่เกินมาจะถูกละทิ้ง ไม่เก็บ

| สถานะ | ความหมาย |
|---|---|
| 204 | สำเร็จ |
| 400 | ข้อมูลไม่ถูกต้อง |
| 404 | ไม่พบ hospcode |
| 429 | เกิน 1 ping ที่รับได้ต่อ hospcode ต่อนาที |
| 500 | ข้อผิดพลาดฝั่งฐานข้อมูล (ไม่เปิดเผยรายละเอียด) |

## ตาราง `plkgap_usage`

สร้างด้วย `CREATE TABLE IF NOT EXISTS` เมื่อมีการใช้งานครั้งแรก (`src/lib/plkgapUsage.ts`)

`hospcode` (PK), `last_active_at`, `last_import_at` (NULL ได้), `app_version`, `os`, `first_seen_at`, `ping_count`, `updated_at` — เวลาทั้งหมดเก็บเป็น UTC

Upsert ด้วย `ON DUPLICATE KEY UPDATE`: `first_seen_at` คงเดิม, `last_active_at` เลื่อนไปข้างหน้าเท่านั้น, `last_import_at` คงค่าใหม่กว่า (ค่า null ไม่ทับค่าเดิม)

## แดชบอร์ด

ทุกคนเปิดหน้า `/plkgap/usage` ได้โดยไม่ต้องล็อกอิน ถ้าล็อกอินเป็นผู้ดูแล/ผู้บริหาร หน้าจะใช้ `/api/usage/summary` (ข้อมูลเต็ม) ไม่เช่นนั้นใช้ `/api/usage/public`

### มุมมองสาธารณะ `GET /api/usage/public`

ไม่ต้องมี token, cache ฝั่งเซิร์ฟเวอร์ 60 วินาที ส่งเฉพาะฟิลด์ที่ระบุไว้ในโค้ด (allowlist) — คอลัมน์ใหม่ในตารางจะไม่หลุดออกไปเอง

| ฟิลด์ | หมายเหตุ |
|---|---|
| `code`, `name`, `amp_code`, `amp_name`, `hostype`, `hostype_name`, `tag` | ข้อมูลหน่วยบริการ |
| `status` | `active` (ใช้วันนี้ ตามวันที่ไทย) / `idle` (1-7 วันก่อน) / `inactive` (> 7 วัน) / `never` คำนวณที่เซิร์ฟเวอร์ (`src/lib/usageStatus.ts`) |
| `lastActiveDate`, `lastImportDate` | วันที่ตามเวลาไทย `YYYY-MM-DD` ไม่มีเวลา |
| `appVersion` | เลขเวอร์ชันที่ PLK Gap ส่งมา (เช่น `2026.1211.0`) หรือ `null` — หน้าเว็บแสดงแบบเดียวกับบนแอป (`20261211`) ด้วย `displayVersion()` |

นอกจาก `units` ทั้ง `/api/usage/public` และ `/api/usage/summary` ส่ง `latestRelease: { version, releaseDate } | null` ด้วย

### เวอร์ชันล่าสุด

`src/lib/plkgapRelease.ts` อ่าน `latest.yml` จาก GitHub release `nrohtas/PLKGap-Release` (ไฟล์เดียวกับที่แอปใช้อัปเดตตัวเอง) cache 30 นาที ถ้าอ่านไม่ได้ cache ค่า null 5 นาที (timeout 5 วินาที) `releaseDate` เป็นวันที่ไทย `YYYY-MM-DD`
หน้าเว็บเทียบเวอร์ชันของแต่ละหน่วยกับ `latestRelease.version` (ล่าสุด = ตัวอักษรน้ำเงิน, เก่ากว่า = ตัวอักษรส้ม) ถ้า `latestRelease` เป็น null จะเทียบกับเวอร์ชันสูงสุดที่พบแทนและขึ้นว่า "เวอร์ชันล่าสุดที่พบ" — เครื่องที่ deploy ต้องออก `github.com` ได้จึงจะรู้เวอร์ชันที่ออกจริง (ทดสอบด้วย `npx tsx scripts/test-plkgap-release.mts`)

ไม่ส่ง: เวลาละเอียด, `os`, `ping_count`, `first_seen_at` (ทดสอบด้วย `npx tsx scripts/test-usage-public.mts`)

### มุมมองผู้ดูแล `GET /api/usage/summary`

`GET /api/usage/summary` (ต้องใช้ JWT จากการล็อกอิน) คืน `{ viewerRole, units }` โดย `units` คือทุกหน่วยบริการ join กับ `plkgap_usage` (ไม่มีแถว = ไม่เคยเชื่อมต่อ)

### บทบาทและสิทธิ์

บทบาทอ่านจาก `users.level` ที่ฝังใน JWT (`role`) กำหนดค่าที่ถือเป็นแต่ละบทบาทที่เดียวใน `src/lib/roles.ts` (`ADMIN_LEVELS`, `EXECUTIVE_LEVELS`) และใช้ `requireRole()` ตรวจสิทธิ์ (ขณะนี้ใช้กับ route นี้เท่านั้น)

| บทบาท | ค่า `users.level` | สิทธิ์ใน `/api/usage/summary` |
|---|---|---|
| guest (token จาก `/api/auth/token`) | - | 403 เสมอ (หน้าเว็บจะแสดงมุมมองสาธารณะแทน) |
| executive (ผู้บริหาร) | `executive` | การ์ดภาพรวม ตัวกรอง ตารางหลัก ส่งออก Excel (ไม่มีคอลัมน์ `os` / `pingCount`); ไม่ได้รับ `os` / `pingCount` |
| admin (ผู้ดูแลระบบ) | `administrator` หรือ `admin` | ทุกอย่าง: ส่งออก Excel, คอลัมน์ `os` และ `ping_count` |

ปุ่มส่งออก Excel แสดงทุกมุมมอง (รวมสาธารณะ) แต่ส่งออกเฉพาะข้อมูลที่มุมมองนั้นได้รับจาก API อยู่แล้ว
| level อื่น/ว่าง | - | 403 |

**ยืนยันแล้ว:** ค่า `users.level` ของผู้ดูแลระบบในฐานข้อมูลคือ `administrator` (`ADMIN_LEVELS` รองรับทั้ง `administrator` และ `admin`) ถ้ามีค่าอื่นให้เพิ่มใน `ADMIN_LEVELS` ปุ่มซ่อนฝั่ง UI เป็นเพียงความสะดวก การจำกัดข้อมูลจริงทำที่ฝั่งเซิร์ฟเวอร์

### สร้างบัญชีผู้บริหาร (เอกสารเท่านั้น ห้ามรันอัตโนมัติ)

```sql
INSERT INTO users (username, password, level, fname, lname, email)
VALUES ('exec01', '<รหัสผ่าน>', 'executive', 'ชื่อ', 'นามสกุล', 'exec01@example.com');
```

ตรวจชื่อคอลัมน์ให้ตรงกับตาราง `users` จริงก่อนรัน

คำเตือน: ระบบล็อกอินปัจจุบันเก็บและเปรียบเทียบรหัสผ่านเป็นข้อความธรรมดาในตาราง `users` ควรเปลี่ยนเป็นแฮช (เช่น bcrypt/argon2) ก่อนเพิ่มบัญชีจำนวนมาก (ยังไม่ได้แก้โค้ดล็อกอิน)

สถานะ: ใช้งานวันนี้ (น้ำเงิน), ใช้งานภายใน 7 วัน (เหลือง), ไม่ได้ใช้ > 7 วัน (แดงอ่อน), ไม่เคยเชื่อมต่อ (เทา) เปิดหน้ามาจะกรองไว้ที่ "ใช้งานวันนี้" เป็นค่าเริ่มต้น กดการ์ดเพื่อเลือก/ยกเลิกสถานะ หรือกดล้างตัวกรองเพื่อดูทุกสถานะ เลขเวอร์ชันแสดงแบบเดียวกับบนแอป: ล่าสุดเป็นสีน้ำเงิน เก่ากว่าเป็นตัวอักษรสีส้ม ทุกมุมมองส่งออก Excel ได้

## ข้อจำกัด

ตัวจำกัดอัตรา (429) เก็บในหน่วยความจำของโปรเซส Node หากรันหลายอินสแตนซ์ ขีดจำกัดจะนับแยกกัน
