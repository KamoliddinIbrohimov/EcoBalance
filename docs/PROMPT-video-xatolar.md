# PROMPT — video darslik yozishda topilgan xatolar (7-raund)

Kontekst: monorepo `Eco-Balance` (NestJS API + Prisma, Next.js web, `@eco/shared`). Video darslik yozish uchun brauzerda har bir bo'lim qo'lda sinab chiqildi. Quyidagi 4 ta xato tufayli 5 ta bo'lim videosi OLINMADI. Iltimos, xatolarni tuzating, test qo'shing va qaysi commit'da tuzatilganini yozib qoldiring — shundan keyin shu bo'limlar videosi qayta olinadi.

Muhit: web http://localhost:8080, API `/api/v1`, build `b327e47`. Demo ma'lumotlar: guruh "9-A sinf", o'qituvchi aziza@demo.uz (TEACHER), o'quvchi jasur@demo.uz.

---

## B1 (yuqori) — Birinchi kirishdagi parol almashtirish "Refresh token reuse detected" xatosi bilan tugaydi

**Ta'sir:** 1-video (Kirish va parolni almashtirish) olinmadi. Admin yangi yaratgan har bir foydalanuvchi (mustChangePassword) shu yo'ldan o'tadi.

**Qadamlar:**
1. Admin/o'qituvchi yangi o'quvchi yaratadi (`POST /users`, vaqtincha parol).
2. O'quvchi `/login` orqali kiradi → avtomatik `/change-password` sahifasiga o'tadi.
3. "Joriy parol / Yangi parol / Takrorlang" to'ldirilib "Parolni almashtirish" bosiladi.

**Natija:** formada qizil xato `Refresh token reuse detected`, sahifa yuqorida foydalanuvchi nomi "Fuqaro"ga tushib qoladi (sessiya bekor qilingan). Parol aslida serverda almashgan — yangi parol bilan qayta kirilsa ishlaydi, ya'ni foydalanuvchi qo'lda `/login`ga qaytishi kerak. 3 marta qaytarildi (3/3).

**Kutilgan:** parol almashgach foydalanuvchi sessiyasi saqlanib, `/home`ga yo'naltiriladi (yoki aniq "parol almashdi, qayta kiring" xabari chiqadi) — xato emas.

**Taxmin (tekshirib ko'ring):** `change-password` oqimi server tomonda refresh-token oilasini aylantiradi/bekor qiladi, brauzer esa shu payt eski refresh cookie bilan `/auth/refresh` chaqiradi (parallel so'rov yoki interceptor retry) → reuse-detection butun oilani bekor qiladi. Tekshiring: (a) `change-password` javobida yangi token juftligi qaytarilib, klient shuni qo'llayaptimi; (b) web `apiClient` refresh interceptor'i bir vaqtda bir nechta refresh yubormayaptimi (single-flight); (c) change-password'dan keyin `/auth/me` / sessiya yangilash so'rovlari eski cookie bilan ketmayaptimi.

**Qabul mezoni:** e2e test — yangi foydalanuvchi → login → parol almashtirish → `/home` ochiladi, `reuse detected` yo'q, refresh oilasi bekor qilinmagan.

---

## B2 (yuqori) — Guruhga o'quvchi/kurs biriktirish dropdown'lari bo'sh (perPage 200 > API limiti 100)

**Ta'sir:** 5-video (Guruh yaratish va o'quvchi biriktirish) va 7-video (Kursni guruhga biriktirish, dars ochilish rejasi) olinmadi.

**Sabab:** web `perPage: 200` yuboradi, API esa `perPage` ≤ 100 ruxsat beradi → so'rov 400 qaytaradi, UI xatoni ko'rsatmay "bo'sh ro'yxat" ko'rsatadi.

**Fayllar:**
- `apps/web/src/features/groups/components/group-members-dialog.tsx` (~52-qator: `/users` so'rovi, `role: 'STUDENT'`, `perPage: 200`) — "Talabalar" oynasida "— tanlang —" ro'yxati bo'sh.
- `apps/web/src/features/groups/components/group-content-dialog.tsx` (~54 va ~64-qatorlar, `perPage: 200`) — "Mazmuni" oynasida kurs/test ro'yxati bo'sh.
- (`group-form-dialog.tsx` — `perPage: 100`, joyida.)

**Tuzatish:** (1) `perPage` ni ≤100 qiling yoki qidiruvli/sahifalangan combobox qiling (o'quvchilar 100 tadan ko'p bo'lishi mumkin — faqat limitni 100 ga tushirish yetarli emas, `search` + "yana yuklash" kerak); (2) `useQuery` xatosini UI'da ko'rsating (toast yoki bo'sh holat o'rniga "Yuklab bo'lmadi"); (3) boshqa joylarda ham `perPage: 200`/`limit: 200` qidiring (`grep -rn "perPage: *[0-9]\{3,\}" apps/web/src`) va umumiy konstanta `MAX_PER_PAGE` kiriting.

**Qabul mezoni:** 9-A sinf "Talabalar" oynasida faol o'quvchilar ro'yxati to'ldirilgan; biriktirish ishlaydi; "Mazmuni"da kurs va testni tanlab biriktirish mumkin.

---

## B3 (o'rta) — Dars yaratish oynasida modul tanlash yo'q (darsni modulga UI orqali joylab bo'lmaydi)

**Ta'sir:** 6-video (Kurs/modul/dars joylash) olinmadi.

**Holat:** o'qituvchi kursga modul qo'sha oladi, lekin "Dars qo'shish" oynasida "Modul" maydoni yo'q → dars modulsiz qoladi; o'quvchi tomonda darslar modul bo'yicha guruhlanishi kerak. Moduli bor darsni faqat API orqali (`moduleId`) yaratish mumkin.

**Qo'shimcha (kichik):** UI orqali yaratilgan dars `orderIndex = 1` oldi; keyin API orqali shu indeks bilan dars yaratilganda `409` — UI "Tartib raqami" ni avtomatik keyingi bo'sh qiymat bilan to'ldirsa va 409 xabarini tushunarli ko'rsatsa yaxshi bo'ladi.

**Tuzatish:** lesson form dialog'ga ixtiyoriy "Modul" select qo'shing (kurs modullaridan), tahrirlashda ham o'zgartirish mumkin bo'lsin.

**Qabul mezoni:** UI orqali modul tanlab dars yaratilsa, o'quvchi kurs sahifasida u shu modul sarlavhasi ostida chiqadi.

---

## B4 (yuqori) — O'qituvchi o'zi yaratgan test muharririni ocholmaydi: `GET /quizzes/:id` har doim 404

**Ta'sir:** 9-video (Test yaratish: savollar va variantlar) olinmadi; shuningdek QUESTIONNAIRE turidagi topshiriq (8-video) uchun test tayyorlab bo'lmaydi.

**Qadamlar:** o'qituvchi (aziza@demo.uz) → "Ekologik testlar" → "Testlarni boshqarish" → "Yangi test" (yaratildi, ro'yxatda ko'rinadi, `0 savol`) → test sarlavhasini bosing.

**Natija:** "Test tahrirlagich" oynasi cheksiz spinner'da qoladi. Tarmoqda `GET /api/v1/quizzes/<id>` → `404 {"title":"Test topilmadi"}`. Test o'qituvchining o'zi yaratgani (`ownerId = actor.id` bilan saqlangan, ro'yxatda ko'rinadi). Savol qo'shish, nashr qilish — hammasi bu oynadan, shuning uchun o'qituvchi test to'ldira olmaydi.

**Sabab (kodda tasdiqlandi):** `apps/api/src/modules/quizzes/quizzes.service.ts`
- `QUIZ_SUMMARY_SELECT` (~40-qator) da `ownerId` yo'q.
- `getAdminDetail` (~250-qator) `loadQuizWithLesson(id)` dan olingan `quiz.ownerId` ni `actor.id` bilan solishtiradi: `quiz.ownerId !== actor.id` → `undefined !== '...'` → har doim `NotFoundException`. Faqat SUPER_ADMIN o'tadi.

**Tuzatish:** `loadQuizWithLesson` select'iga `ownerId: true` qo'shing (yoki `getAdminDetail` da alohida `findUnique({ select: { ownerId } })`). Ro'yxat (`list`) TEACHER uchun o'z + LIBRARY testlarini ko'rsatadi; LIBRARY testning javob kalitini ko'rsatmaslik niyati (N2) saqlansin — lekin o'z testi ochilishi shart. Boshqa joylarda (`update`, `remove`, savol operatsiyalari) alohida `select: { ownerId }` ishlatilgan — ular to'g'ri.

**Qabul mezoni:** unit/e2e test: TEACHER o'z testini `GET /quizzes/:id` bilan oladi (200, `questions: []`); boshqa o'qituvchining testini ololmaydi (404); SUPER_ADMIN hammasini oladi. UI'da muharrir ochiladi, savol qo'shiladi, "Nashr etish" ishlaydi.

---

## Kuzatuvlar (xato emas, lekin ko'rib chiqing)

- TIMED topshiriqda o'quvchi "Boshlash" bosishi bilanoq ro'yxatda holat "Topshirilgan", tugma "Yangilash" bo'lib qoladi (javob yuborilmagan bo'lsa ham). Agar bu niyat bo'lsa ("urinish boshlandi"), holatni "Jarayonda" deb ko'rsatish tushunarliroq.
- O'quvchi bosh sahifasidagi "Topshiriqlar 0/0 — hali topshirilmagan" kartasi guruhga 2 ta topshiriq berilgan bo'lsa ham 0/0 ko'rsatadi (jami topshiriqlar sonini emas, baholanganlarni sanayotgan ko'rinadi). Matn/hisoblashni aniqlashtiring.
- Faqat dev rejimida: Next.js "1 Issue" belgisi "Chiqish" tugmasini yopib qo'yadi (video yozishga xalaqit beradi, production'ga ta'sir qilmaydi).

---

## Xatolar tuzatilgach qayta olinadigan videolar

| Video | Kutilayotgan tuzatish |
|---|---|
| 01 Kirish va parol almashtirish | B1 |
| 05 Guruh yaratish va o'quvchi biriktirish | B2 |
| 06 Kurs, modul, dars joylash | B3 |
| 07 Kursni guruhga biriktirish va dars ochilish rejasi | B2 |
| 09 Test yaratish (savollar, nashr) | B4 |
| 08-video qo'shimcha qismi: QUESTIONNAIRE topshiriq | B4 |

Tuzatishdan keyin shu fayl oxiriga commit hash va qisqa izoh yozib qo'ying; keyin men tegishli videolarni qayta yozaman.

---

## Yangilanish (qayta tekshiruv, commit `7ea4c6d`)

B1, B2, B3, B4 — UI'da qayta tekshirildi, **tuzatilgan**: parol almashgach sessiya saqlanadi va `/home` ochiladi; "Talabalar"/"Mazmuni" ro'yxatlari to'la; "Dars qo'shish"da "Modul" tanlash bor; o'qituvchi o'z testining muharririni ochadi, savol qo'shadi va nashr etadi. Mos videolar qayta yozildi.

## B5 (o'rta/UX) — QUESTIONNAIRE topshiriqda o'quvchi testga o'ta olmaydi

**Qadamlar:** o'qituvchi QUESTIONNAIRE turida topshiriq yaratadi (test biriktirilgan) → o'quvchi "Topshiriqlar" → "Topshirish".

**Natija:** TASK kabi oddiy "Javob matni / Fayl" oynasi ochiladi; testga havola yo'q. Test faqat "Ekologik testlar" bo'limida va faqat testni guruhga ("Guruhlar → Mazmuni → Testlar") alohida biriktirgandan keyin ko'rinadi. Biriktirilmagan bo'lsa o'quvchi hech qachon testni topa olmaydi, topshiriq esa "Topshirilmagan" bo'lib qolaveradi. Test yechilgach baho avtomatik tushadi (to'g'ri ishlaydi).

**Taklif:** (a) QUESTIONNAIRE topshiriqda "Topshirish" o'rniga "Testni boshlash" tugmasi (to'g'ridan-to'g'ri `/monitoring/tests/<quizId>`); (b) topshiriq yaratilganda test guruhga avtomatik biriktirilsin yoki forma shuni eslatsin.

**Qabul mezoni:** o'quvchi QUESTIONNAIRE topshiriqdan bevosita testni boshlay oladi; yechgach topshiriq "Baholandi" bo'ladi.
