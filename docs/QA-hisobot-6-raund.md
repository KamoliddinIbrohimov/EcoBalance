# QA hisobot — 6-raund (2026-10-16)

HEAD: `45a92e2`. Jonli API va UI (talaba, o'qituvchi, admin) bo'yicha qayta test.

## Natija: 5-raunddagi barcha asosiy nuqsonlar tuzatilgan
- `GET /courses/:id/modules` begona o'qituvchi/talabaga 404 (egasi va guruh talabasi 200).
- Qulflangan darsga progress/heartbeat 404, `progress/me`da paydo bo'lmaydi.
- `closesAt` o'tgan dars talabaga 404.
- Release validatsiyasi: `opensAt > closesAt` 400; begona kurs darsiga release 400.
- `PATCH /groups/:id/quizzes/:quizId` qisman so'rov boshqa maydonlarni saqlaydi (`timeLimitMinutes` 10 qoldi).
- Heartbeat tezlik limiti ishlaydi (30 → 0 → 0).
- QUESTIONNAIRE: quiz topshirilgach avto-baho (100 / 0) topshiriq ro'yxatida GRADED.
- Kechikish jarimasi: 100 ball, jarima 20% → 80.
- B4 endpointlari: `/stats/me/overview`, `/stats/students/:id/overview|timeline`, `/stats/groups/:id/students` — 200, begona o'qituvchi/talaba 403.
- UI: talaba bosh sahifasi statistikasi, `/learning` kurs va darslar, `/assignments` (tur + holat + jarimali ball), `/monitoring/tests` (urinish 1/3, 10 daq), `/stats/me`; o'qituvchi guruh statistika jadvali; admin `/stats` guruhlar bo'yicha; "Yangi daraja" tugmasi o'qituvchidan olib tashlangan; loginda ro'yxatdan o'tish havolasi yo'q.

## Qolgan (kichik)
1. TIMED: baholanmagan topshiriqni talaba qayta topshirsa matn almashadi (attempt=1). Baholangandan keyin 400. TIMED uchun SUBMITTED holatda ham bloklash tavsiya etiladi.
2. Rate-limit qilingan heartbeat ham `StudyEvent` (activeSeconds=0) yozadi — timeline shovqini; yozmaslik kerak.
3. Statistikada "O'qish vaqti" daqiqada yaxlitlanadi (30 s → "0 daq"); soniya/ "<1 daq" ko'rsatilsin.
4. Begona kursga PATCH 403, GET 404 — bir xil (404) bo'lsin.
5. Kurs sahifasida talabaga modullar bo'yicha guruhlash ko'rinmaydi (darslar tekis ro'yxat), "Dars #0" tartib raqami 0 dan boshlanadi.
6. `/lms`, `/student`, `/teacher/groups` yo'llari "ishlab chiqilmoqda" sahifasini ko'rsatadi (mavjud bo'lmagan yo'llar — 404 yoki redirect yaxshiroq).
7. Admin Foydalanuvchilar sahifasi: "rol va tashkilot biriktirish" matni va "Barcha tashkilotlar" filtri eski.
8. O'qituvchi talabani faqat o'zi yaratgan bo'lsa guruhga qo'sha oladi (dizayn bo'yicha) — UI'da bu qoida izohlansin.

## Muhit
Barcha QA yozuvlari o'chirildi; 4 seed kurs, "Test guruh" va haqiqiy akkauntlar saqlangan.
