# ผลตรวจสอบชุด V5

ตรวจสอบแบบ static ในสภาพแวดล้อมนี้:

- JavaScript ฝั่งหน้าเว็บผ่าน `node --check`
- Cloudflare Pages Function ผ่าน `node --check`
- HTML parse ได้และไม่มี id ซ้ำ
- หน้าเว็บไม่มีการใช้ LocalStorage/SessionStorage สำหรับข้อมูลนักเรียนหรือโพสต์
- ไม่มีรหัส Admin ตัวอย่าง `1234` ฝังในไฟล์เว็บ
- Student API ไม่ส่ง student number กลับ; มีเฉพาะ Admin endpoint ที่ถอดรหัสเลขประจำตัว
- ไฟล์ schema SQL ผ่าน SQLite parser

ยังไม่ได้เชื่อม Cloudflare account, สร้าง D1/R2 จริง, import ทะเบียนจริง หรือ Deploy จึงยังไม่สามารถยืนยันการทดสอบ end-to-end บนระบบจริงได้ ต้องทำขั้นตอนใน README และ checklist ก่อนเปิดใช้งาน
