# QA hisobot — 5-raund (qayta test, 2026-10-16)

HEAD: `45c8258` (A, B1–B5, C bloklari commit qilingan). Test jonli API (http://localhost:8080) bo'yicha o'tkazildi.

## MUHIM: ishlayotgan konteyner eski build
Jonli API `42c8243` (B4) va undan oldingi `26e5e42` (B2), `6045fe8` (B3) o'zgarishlarini o'z ichiga OLMAGAN. Dalil:
- `GET /stats/me/overview` → 404 (kodda bor, B4);
- kechikkan topshiriqqa 100 ball qo'yilsa, `latePenaltyPercent=20` bo'lsa ham 100 saqlanadi (kodda N8 bor);
- TIMED topshiriq topshirilgach qayta topshirilsa matn almashadi (N6);
- test topshirilganda QUESTIONNAIRE topshiriqqa avto-baho yozilmaydi (N7).
Kerak: `docker compose up -d --build api web`, so'ng B2–B5 va C bloki qayta tekshiriladi. Quyidagi "tasdiqlandi" ro'yxati faqat A va B1 uchun.

## TUZATILGAN (jonli tasdiqlandi)
- Dars: begona o'qituvchi yarata/tahrirlay/o'chira olmaydi (403); begona PRIVATE kurs/dars 404.
- Test: savol qo'shish/tahrir/o'chirish/reorder/topshirishlar ro'yxati/PATCH/DELETE — begona o'qituvchiga 403/404; talaba biriktirilmagan testni ko'rmaydi.
- Materiallar: begonaga ro'yxat 404, yuklash 403.
- Seed kurslar LIBRARY; talaba faqat o'z guruhiga biriktirilgan kurs/darslarni ko'radi.
- Qulflangan dars: talabaga `GET /lessons/:id` 404, ro'yxatlarda `theoryUz` null.
- Test urinishlari chegarasi (maxAttempts) ishlaydi; begona guruh a'zosi testni ololmaydi.
- Talaba guruhga qo'shishda o'qituvchi faqat o'zi yaratgan talabani qo'sha oladi (403 matni aniq).

## OCHIQ (yangi / qolgan)
1. **GET /courses/:id/modules** — begona o'qituvchi va talabaga PRIVATE kurs modullarini 200 bilan qaytaradi (lessons/materials 404 bo'lgani holda). Kurs ko'rinishi tekshiruvi qo'shilsin.
2. **Qulflangan darsga yozuv**: `POST /lessons/:id/progress` va `/heartbeat` LOCKED dars uchun 200; `/lessons/progress/me`da completedAt paydo bo'ladi. `assertStudentCanAccessLesson` ikkalasida ham chaqirilsin.
3. **closesAt e'tiborga olinmaydi**: status=OPEN, closesAt o'tgan bo'lsa ham talaba darsni oladi (200).
4. **Release validatsiyasi yo'q**: opensAt > closesAt qabul qilinadi; guruhga biriktirilmagan (begona kursning) darsga release yaratish mumkin.
5. **PATCH /groups/:id/quizzes/:quizId** qisman so'rov qolgan maydonlarni null qiladi (`{maxAttempts:3}` yuborilganda `timeLimitMinutes:10` → null). Controller `bindQuizSettingsSchema` bilan parse qilib, faqat yuborilgan kalitlarni yangilasin.
6. **Heartbeat tezlik limiti yo'q**: ketma-ket 2 so'rov = 30s + 60s qo'shildi. Student+dars bo'yicha eng kam interval (masalan ≥20s) yoki server vaqtiga asoslangan hisob kerak.
7. **TIMED qayta topshirish**: topshirilgan (SUBMITTED), baholanmagan TIMED topshiriq qayta topshirilsa matn almashadi, attempt=1 qoladi (eski build bo'lishi mumkin — qayta tekshirilsin).
8. QUESTIONNAIRE: quiz topshirilgach topshiriq yozuvi yaratilmaydi (eski build bo'lishi mumkin; api logda "Failed to apply QUESTIONNAIRE auto-score" bor-yo'qligini tekshiring).
9. Mayda: begona kursga PATCH 403, GET esa 404 — bir xil bo'lsin (404).

## Test muhiti
Barcha QA foydalanuvchi/guruh/kurs/test/topshiriqlar o'chirildi; seed kurslar (4), "Test guruh" va haqiqiy akkauntlar saqlangan.
