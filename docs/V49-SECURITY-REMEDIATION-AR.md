# VORTEX V49 — تقرير الإصلاحات الأمنية والمعمارية

**النطاق:** مشروع VORTEX-Staging فقط. لم يتم تغيير Production أو دمج PR.
**التاريخ:** 31 ديسمبر 2026.

## الإصلاحات على Staging
- تطبيق Migrations 002–008: rollback ذري للإصدارات، حدود معدل الجهاز/IP، إزالة TRUNCATE/REFERENCES/TRIGGER عن anon وauthenticated، فهارس المفاتيح الخارجية، حد 10 ردود دعم/دقيقة، إغلاق قراءة الحضور وسجل اللعب الخام للأصدقاء، تقييد انتقالات طلبات الصداقة، وتحسين سياسات RLS.
- التحقق أن الصلاحيات الهيكلية أصبحت false للأدوار anon وauthenticated على الجداول الحساسة.
- إزالة تحذيرات RLS initplan وmultiple permissive policies وunindexed foreign keys من Security Advisor.

## Edge Functions المنشورة على Staging
- vortex-client V2: body streaming بحد 16 KiB، حدود منفصلة للجهاز/IP، ومهلة Auth.
- vortex-admin V35: body streaming بحد 32 KiB، بصمة دعم IP، حد 10 ردود/دقيقة، rollback ذري وتنظيف آمن للملفات اليتيمة.
- vortex-updates V12: حدود الحجم والمعدل والتحقق من حجم تدفق التنزيل.
- vortex-support V7: إصلاح HTML وContent-Type والتذييل المكرر.\n- vortex-admin-preview V2: إيقاف endpoint تجريبي قديم غير مستخدم؛ يعيد 410 ولا يصل إلى قاعدة البيانات أو service_role.
- تم التحقق أن المصدر الحي لكل دالة يطابق الملف الموجود في فرع Staging.

## إصلاحات برنامج Windows المصدرية
- حل أسماء أدوات Windows إلى مسارات النظام الكاملة بدل PATH ومجلد العمل.
- فشل مغلق عند غياب PowerShell النظامي.
- تشغيل سكربتات فحص التعريفات المملوكة للتطبيق inline بدل الملفات المؤقتة القابلة للاستبدال.
- تحديث بصمة src/Update.cs المحمية وإضافة بوابة تحقق تمنع الرجوع إلى PATH.

## الاختبارات
- validate_source.py: PASS — 34 ملف C# اجتاز فحص توازن المحددات والملفات المحمية.
- validate_admin.py: PASS — 13/13.
- node --check admin/app.js: PASS.
- TypeScript syntax transpile: PASS.
- ZIP integrity: PASS.
- بقي تحذير Auth واحد: Leaked Password Protection معطّلة، وتحتاج تفعيلًا من Supabase Dashboard.
- عناصر RLS enabled with no policy تخص جداول داخلية/حساسة، وهي deny-by-default.

## ما يزال غير مكتمل
1. طبقة V21–V24 الاجتماعية الكاملة لم تُطبّق بعد؛ جداول إعدادات الخصوصية والرسائل والدعوات والبلاغات والإشعارات غير موجودة وعمود presence.status غير موجود. أُغلقت القراءة الخام مؤقتًا لحماية الخصوصية.
2. قاعدة توقيعات الفيروسات الحقيقية غير موجودة/غير مفعّلة. محاولة MalwareBazaar السابقة فشلت في DNS. يلزم Feed صالح ومفتاح API، مع إبقاء مفتاح توقيع VORTEX الخاص Offline.
3. مخزن vortex-releases خاص لكنه فارغ؛ لا يوجد إصدار EXE لاختبار التنزيل والتثبيت والرجوع.
4. تعذر اختبار HTTP بسبب فشل DNS لعنوان Supabase من بيئة التنفيذ.
5. لم يتم Compile لـC# أو تشغيل VORTEX.exe على Windows؛ لا تتوفر بيئة Windows/.NET Framework compiler.
6. Leaked Password Protection تحتاج تفعيلًا يدويًا من إعدادات Auth.

## GitHub وProduction
- التغييرات على v45-support-update-integration.
- PR #1 ما زال Draft وغير مدموج، وGitHub أظهر mergeable=false؛ يحتاج مزامنة/حل تعارضات مع main.
- لا نشر إلى Production ولا تعديل لقاعدة Production.

لا يصح إعلان VORTEX جاهزًا أو خاليًا من الثغرات قبل إغلاق البنود المفتوحة واختبارات Windows وHTTP الفعلية.