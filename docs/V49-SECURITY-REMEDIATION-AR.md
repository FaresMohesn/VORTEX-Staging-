# VORTEX V49 — تقرير الإصلاحات الأمنية والمعمارية

**النطاق:** Staging فقط. لا نشر Production ولا دمج PR.

## إصلاحات جديدة
- تشغيل أدوات Windows عبر مسارات نظامية موثوقة بدل الاعتماد على PATH أو مجلد العمل، مع فشل مغلق إذا غاب PowerShell النظامي.
- تقييد قراءة أجسام الطلبات في vortex-client وvortex-admin بأسلوب streaming وبحدود 16 KiB و32 KiB.
- فصل حدود المعدل في vortex-client إلى بصمة جهاز وبصمة IP، وإضافة مهلة للتحقق من جلسة Auth.
- جعل بصمة طلب الدعم العامة مستقلة عن User-Agent.
- تحسين rollback للتحديثات، وتنظيف الملفات اليتيمة، والتحقق من حجم ملف الإصدار المخزن.
- Migrations 002 و003 و004 و005 و006 طُبقت على Staging فقط: rollback ذري، حدود معدل الجهاز/IP، سحب الصلاحيات الهيكلية، فهارس المفاتيح الخارجية، وحد 10 ردود دعم/دقيقة لكل تذكرة. وتم التحقق من سحب TRUNCATE وREFERENCES وTRIGGER عن anon وauthenticated.

## نتائج المراجعة الحية
- طبقة V21–V24 الاجتماعية غير مطبقة على قاعدة Staging؛ جدول إعدادات الخصوصية وعمود presence.status غير موجودين.
- Leaked Password Protection معطّلة في Supabase Auth.
- تم نشر Edge Functions إلى Staging فقط: vortex-client V2 وvortex-admin V35 وvortex-updates V12 وvortex-support V7. وتم التحقق أن المصدر الحي لكل دالة يطابق ملف الفرع المنشور.
- مخزن vortex-releases خاص وفارغ ولا توجد إصدارات فعلية؛ لذلك سلسلة التحديث غير مثبتة عمليًا.
- قاعدة توقيعات الفيروسات الحقيقية غير موجودة، ومصدر MalwareBazaar لم ينجح في الاتصال سابقًا.

## الاختبارات
- validate_source.py: PASS، 34 ملف C# تم فحص توازن المحددات والملفات المحمية.
- validate_admin.py: PASS، 13/13.
- node --check admin/app.js: PASS.
- TypeScript syntax transpile: PASS.
- Migrations 002–006: تم التحقق من وجود RPC rollback وحدود معدل IP والفهارس وإزالة الصلاحيات الهيكلية عن anon وauthenticated.

لم يتم Compile لـC# أو تشغيل البرنامج على Windows. لم يتم تطبيق Migration الاجتماعية V21–V24 بعد، ولم يتم تغيير Production. PR #1 ما زال Draft وغير مدموج، وحالة الدمج تحتاج تحديثًا لأن الفرع متأخر/متعارض مع main.

## ما يزال مطلوبًا
1. تطبيق واختبار Migration V21–V24 الاجتماعية على Staging.
2. تفعيل Leaked Password Protection من إعدادات Auth.
3. نشر Edge Functions المعدلة إلى Staging بعد تطبيق migrations المرتبطة واختبارها.
4. بناء وتوقيع قاعدة FARESDB2 من مصدر موثوق مع بقاء مفتاح التوقيع الخاص Offline.
5. رفع إصدار Windows موقّع إلى مخزن التحديثات واختبار التحديث والرجوع.
6. بناء وتشغيل VORTEX على Windows وإجراء اختبارات end-to-end.

لا يُعد التقرير شهادة بأن البرنامج خالٍ من الثغرات أو أن قاعدة الفيروسات أصبحت فعالة.