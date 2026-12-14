# DSN Lost & Found V5 — ของหายได้คืน

ชุดนี้ปรับต่อจากไฟล์ `index.html` ที่ผู้ใช้ส่งมา โดยคงหน้า Social Feed, ฟอร์มโพสต์, การค้นหา, กิจกรรม, คู่มือ, การกดถูกใจ, การแจ้งเบาะแส/ขอรับคืน และระบบรายงานโพสต์ไว้ พร้อมเปลี่ยนการเก็บข้อมูลจาก LocalStorage เป็น Cloudflare Pages Functions + D1 + R2

## สิ่งที่เปลี่ยน

- ไม่มี Login / Signup / รหัสผ่านสำหรับนักเรียน นักเรียนกรอกชื่อ–นามสกุลจริง ห้องเรียน และเลขประจำตัวครั้งแรกหรือเมื่อเปลี่ยนเครื่อง
- ระบบตรวจข้อมูลทั้งสามรายการกับทะเบียนที่โรงเรียนอัปโหลดก่อนอนุญาตให้เข้าใช้
- ชื่อจริงและห้องแสดงบนโพสต์ตามแนวทางที่ร้องขอ แต่เลขประจำตัวไม่อยู่ในฟีดหรือ API สาธารณะ
- เลขประจำตัวถูกเก็บแบบ AES-256-GCM ciphertext และใช้ HMAC สำหรับจับคู่กับทะเบียน ไม่บันทึกเลขจริงลง LocalStorage
- เฉพาะ Admin ที่ผ่านการยืนยันจาก secret ฝั่งเซิร์ฟเวอร์เท่านั้นจึงเรียก API ทะเบียนที่ถอดรหัสเลขประจำตัวได้
- โพสต์, ลบโพสต์, ถูกใจ, รายงาน, คำขอรับคืน/เบาะแส และกิจกรรม ใช้ฐานข้อมูลกลาง D1
- รูปภาพถูกเก็บใน R2 ผ่าน API และแสดงผ่าน endpoint ของเว็บไซต์ จำกัด 5 โพสต์ต่อคนต่อวัน, 850 KB ต่อรูป และหยุดรับรูปเมื่อพื้นที่ใช้งานของระบบแตะ 8 GB
- ฟีดรีเฟรชอัตโนมัติทุก 15 วินาที และรีเฟรชทันทีหลังทำรายการ
- เพิ่ม Animation หน้า check-in, โพสต์, modal และ hover พร้อมรองรับ `prefers-reduced-motion`

## ข้อจำกัดด้านตัวตนที่ต้องเข้าใจ

นี่เป็นระบบลงชื่อเข้าใช้แบบไม่ใช้รหัสผ่านตามที่ร้องขอ โดยตรวจสอบชื่อ ห้อง และเลขประจำตัวกับทะเบียนโรงเรียน แต่ไม่ใช่ MFA และไม่ได้พิสูจน์ว่าผู้กรอกเป็นเจ้าของข้อมูลจริง หากมีคนรู้ข้อมูลทั้งสามอย่างก็อาจสวมรอยได้ ควรให้โรงเรียนควบคุมการแจกทะเบียน และถ้าต้องการยืนยันตัวตนที่แข็งแรงขึ้นให้เพิ่มรหัสใช้ครั้งเดียวจากครูหรือระบบนักเรียนของโรงเรียน

## โครงสร้างไฟล์

- `public/index.html` — เว็บไซต์หลัก
- `public/_routes.json` — ส่งเฉพาะ `/api/*` เข้า Functions
- `functions/api/[[path]].js` — API, check-in, posts, moderation, encryption
- `schema.sql` — โครงสร้างฐานข้อมูล D1
- `wrangler.toml` — การผูก D1/R2 (ต้องใส่ database_id จริง)
- `student-roster-template.csv` — ตัวอย่างหัวตารางทะเบียนนักเรียน
- `SECURITY_CHECKLIST.md` — รายการตรวจความปลอดภัยก่อนเปิดใช้งาน

## ขั้นตอนติดตั้งจริง

### 1) เตรียมบัญชีและเชื่อม GitHub

1. ใช้บัญชี Cloudflare ที่โรงเรียนหรือครูผู้รับผิดชอบควบคุม
2. อัปโหลดโฟลเดอร์ชุดนี้เข้า GitHub Repository (อย่าอัปโหลดทะเบียนจริงหรือ secrets)
3. ใน Cloudflare Dashboard ไปที่ **Workers & Pages → Create application → Pages → Connect to Git** แล้วเลือก Repository นี้
4. ตั้ง Build command เป็นค่าว่าง และ Build output directory เป็น `public` (หรือปล่อยให้ `pages_build_output_dir` ใน `wrangler.toml` กำหนด)
5. GitHub Repository จะยังตั้งเป็น Public ได้ แต่ต้องใช้ Cloudflare Pages เป็นโฮสต์เพื่อให้โฟลเดอร์ `functions/` ทำงานได้ GitHub Pages อย่างเดียวรัน API/ฐานข้อมูลฝั่งเซิร์ฟเวอร์ไม่ได้

เอกสาร Cloudflare: https://developers.cloudflare.com/pages/configuration/git-integration/ และ https://developers.cloudflare.com/pages/functions/routing/

### 2) สร้างฐานข้อมูลและพื้นที่รูปภาพ

ติดตั้ง Wrangler ในโฟลเดอร์โครงการ:

```bash
npm install
npx wrangler login
npx wrangler d1 create dsn-lost-found
npx wrangler r2 bucket create dsn-lost-found-images
```

คำสั่ง D1 จะแสดง `database_id` ให้นำไปแทน `REPLACE_WITH_YOUR_D1_DATABASE_ID` ใน `wrangler.toml` จากนั้นรัน:

```bash
npx wrangler d1 execute dsn-lost-found --remote --file=./schema.sql
```

ใน Cloudflare Pages Project ให้ตรวจว่ามี Bindings ดังนี้ (ใช้ชื่อให้ตรงตัวพิมพ์):

- D1 database binding: `DB` → `dsn-lost-found`
- R2 bucket binding: `IMAGES` → `dsn-lost-found-images`

ถ้าแก้ bindings ใน Dashboard ให้ Redeploy หลังตั้งค่า

### 3) ตั้ง Secrets (ห้ามใส่ใน index.html หรือ GitHub)

สร้างค่าลับบนเครื่องของผู้ดูแล:

```bash
openssl rand -hex 32
openssl rand -hex 32
openssl rand -base64 32
```

ใช้ค่าทั้งสามแยกกันตามลำดับ:

1. `STUDENT_ID_ENCRYPTION_KEY` — ค่า hex 64 ตัว ใช้เข้ารหัสเลขประจำตัว
2. `STUDENT_ID_HASH_KEY` — ค่า hex 64 ตัว ใช้ทำ HMAC สำหรับจับคู่ทะเบียน/จำกัดคำขอ
3. `ADMIN_ACCESS_CODE` — รหัสผู้ดูแลแบบสุ่ม ยาวอย่างน้อย 24 ตัว

ตั้งค่าทีละรายการ:

```bash
npx wrangler pages secret put STUDENT_ID_ENCRYPTION_KEY --project-name=dsn-lost-found
npx wrangler pages secret put STUDENT_ID_HASH_KEY --project-name=dsn-lost-found
npx wrangler pages secret put ADMIN_ACCESS_CODE --project-name=dsn-lost-found
```

แต่ละครั้ง Wrangler จะให้กรอกค่า secret ในเทอร์มินัล ห้ามส่งค่าเหล่านี้ให้ผู้อื่นหรือบันทึกลง GitHub หากทดสอบบนเครื่อง ให้ใส่ค่าใน `.dev.vars` (ไฟล์นี้ถูก ignore โดย Git) เท่านั้น สำรองกุญแจทั้งสองแบบเข้ารหัสไว้ในที่ปลอดภัย หาก `STUDENT_ID_ENCRYPTION_KEY` สูญหายจะไม่สามารถถอดรหัสเลขประจำตัวเดิมได้ และหาก `STUDENT_ID_HASH_KEY` เปลี่ยน ทะเบียนเดิมจะจับคู่ไม่ได้

### 4) Deploy และนำเข้าทะเบียนนักเรียน

1. Push โค้ดขึ้น branch หลักที่เชื่อมกับ Pages หรือใช้ Git integration ให้ Deploy
2. เปิดเว็บไซต์ที่โดเมน `*.pages.dev` ของ Cloudflare Pages ไม่ใช่ URL GitHub Pages เดิม
3. ที่หน้ากรอกข้อมูลนักเรียน กดลิงก์ **สำหรับผู้ดูแลระบบ** ด้านล่าง
4. ผู้ดูแลกรอกรหัส `ADMIN_ACCESS_CODE`
5. เปิดแท็บ **ทะเบียนนักเรียน** แล้วนำเข้า CSV ตามหัวตาราง:

```csv
student_id,full_name,classroom
00123,เด็กชายตัวอย่าง ใจดี,ม.3/8
```

ตัวอย่างแถวด้านบนเป็นข้อมูลสมมติเท่านั้น ห้ามใช้แทนข้อมูลจริง และห้าม Commit ไฟล์ทะเบียนจริงเข้า Repository สาธารณะ

6. หลังนำเข้าทะเบียน นักเรียนกรอกชื่อเต็ม ห้อง และเลขประจำตัวให้ตรงกับทะเบียน ระบบจึงจะให้ใช้งานได้

### 5) ทดลองในเครื่อง

หลังตั้งค่า D1/R2 bindings และ `.dev.vars` แล้ว:

```bash
npx wrangler pages dev
```

เปิด `http://localhost:8788` ห้ามดับเบิลคลิก `index.html` โดยตรง เพราะ API และ secure cookies จะไม่ทำงานในโหมด `file://`

## หมายเหตุการเผยแพร่

- ถ้าต้องการเก็บ repository เป็น Public ทำได้ แต่ห้ามใส่ `student-roster.csv`, `.dev.vars`, key, admin code หรือข้อมูลนักเรียนจริงลงใน repository
- ถ้าใช้ GitHub Pages อย่างเดียว ระบบนี้จะไม่ทำงานครบ เพราะ GitHub Pages เป็น static hosting และไม่มี Cloudflare Functions/D1/R2
- Cloudflare Free มีโควตาการใช้งานและเงื่อนไขที่ผู้ให้บริการอาจปรับได้ จึงห้ามรับประกันว่าใช้ฟรีถาวรโดยไม่มีเงื่อนไข
- ยังไม่ได้ Deploy ไปยังบัญชี Cloudflare ของโรงเรียน เพราะต้องใช้สิทธิ์บัญชีและค่าทรัพยากรของเจ้าของระบบ
