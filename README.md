# เวรของฉัน

หน้าเว็บที่อ่านใบตารางเวร (PDF หรือรูปถ่าย) แล้วแปลงเวรของคุณเป็นไฟล์ปฏิทิน `.ics` พร้อมการเตือน

- อ่านในเบราว์เซอร์ทั้งหมด ใบเวรไม่ถูกส่งออกจากเครื่อง
- ทดสอบ: `node --test test/shifts.test.mjs test/gcal.test.mjs`
- ปุ่ม Google Calendar จะขึ้นเมื่อใส่ Client ID ใน `config.js` (ส่งเฉพาะเวรที่ตรวจแล้ว เมื่อผู้ใช้กดเอง)
- เปิดในเครื่อง: `python -m http.server 8765`

ใช้ [OpenThai2.2-OCR-Text](https://huggingface.co/iapp/OpenThai2.2-OCR-Text-20261127) (Apache-2.0), onnxruntime-web (MIT) และ pdf.js (Apache-2.0)

**อย่าใส่ใบเวรจริงหรือรายชื่อลงใน repo นี้** เพราะเป็นสาธารณะ
